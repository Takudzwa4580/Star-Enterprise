import assert from 'node:assert/strict'
import {after, test} from 'node:test'
import {randomUUID} from 'node:crypto'
import {createRequire} from 'node:module'
import {initializeApp, deleteApp} from 'firebase/app'
import {getAuth, connectAuthEmulator, signInWithEmailAndPassword} from 'firebase/auth'
import {getFunctions, connectFunctionsEmulator, httpsCallable} from 'firebase/functions'
import {getFirestore, connectFirestoreEmulator, doc, getDocFromServer, updateDoc} from 'firebase/firestore'

const projectId = 'demo-star-enterprise'
assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:8080')
assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, '127.0.0.1:9099')
const backend = createRequire(new URL('../functions/package.json', import.meta.url))
const admin = backend('firebase-admin/app')
const server = admin.initializeApp({projectId})
const db = backend('firebase-admin/firestore').getFirestore(server)
const apps = []
after(async () => {
  await Promise.all(apps.map(app => deleteApp(app)))
  await db.terminate()
  await admin.deleteApp(server)
})

async function client(uid) {
  const app = initializeApp({projectId, apiKey: 'local-only'}, uid)
  apps.push(app)
  const auth = getAuth(app)
  const api = getFunctions(app)
  const store = getFirestore(app)
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', {disableWarnings:true})
  connectFunctionsEmulator(api, '127.0.0.1', 5001)
  connectFirestoreEmulator(store, '127.0.0.1', 8080)
  if (uid !== 'guest') {
    await signInWithEmailAndPassword(auth, uid+'@example.test', 'Demo-only-937!')
  }
  const call = httpsCallable(api, 'manageProduct')
  return {
    run: async data => (await call({requestId:randomUUID(), ...data})).data,
    read: async path => (await getDocFromServer(doc(store, path))).data(),
    write: path => updateDoc(doc(store, path), {quantityMilli:1}),
  }
}

const owner = await client('owner')
const worker = await client('worker1')
const guest = await client('guest')
const create = overrides => ({
  action:'create', payload:{
    name:'Flour', sku:randomUUID(), barcode:randomUUID(), category:'Grocery', unit:'kg',
    currency:'USD', buyingMinor:100, sellingMinor:200, quantityMilli:2000, ...overrides,
  },
})
const stock = productId => ({
  action:'stock', productId, quantityMilli:1000, currency:'USD', buyingMinor:201,
  paymentStatus:'paid', purchaseDate:'2026-12-29',
})
const rows = async (name, field, value) =>
  (await db.collection(name).where(field,'==',value).get()).docs.map(d => ({...d.data(),id:d.id}))
const history = (name, id) => rows(name,'productId',id)
const denied = promise => assert.rejects(promise, {code:'permission-denied'})
const rejects = (data, code) => assert.rejects(owner.run(data), {code:'functions/'+code})

test('opening inventory creates one linked movement, without payment, debt or expense', async () => {
  const request = {...create({quantityMilli:1500,buyingMinor:101}),requestId:randomUUID()}
  const result = await owner.run(request)
  assert.deepEqual(await owner.run(request),result)
  const {productId:id} = result
  const p = await worker.read('products/'+id)
  assert.equal(p.quantityMilli,1500)
  assert.equal(p.sku,request.payload.sku)
  assert.deepEqual(p.sellingPrice,{currency:'USD',minor:200})
  for (const key of ['buyingMinor','averageCostMicros','valuationMinor']) assert.ok(!(key in p))
  const f = await owner.read('productFinancials/'+id)
  assert.equal(f.averageCostMicros,'1010000')
  assert.equal(f.valuationMinor,152)
  const purchases = await history('stockPurchases',id)
  assert.equal(purchases.length,1)
  const [po] = purchases
  assert.equal(po.paymentStatus,'opening')
  assert.equal(po.totalMinor,152)
  const moves = await history('stockMovements',id)
  assert.equal(moves.length,1)
  assert.equal(moves[0].type,'OPENING')
  assert.equal(moves[0].referenceId,po.id)
  for (const name of ['financialTransactions','creditors','expenses']) {
    assert.deepEqual(await rows(name,'purchaseId',po.id),[])
  }
  for (const path of ['productFinancials/'+id,'stockPurchases/'+po.id,'stockMovements/'+moves[0].id]) {
    await denied(worker.read(path))
  }
})

test('price edits preserve inventory, reject invalid money and archive prevents restocking',async () => {
  const {productId} = await owner.run(create({quantityMilli:0}))
  assert.deepEqual(await history('stockPurchases',productId),[])
  const before = await owner.read('productFinancials/'+productId)
  const edit = {action:'edit',productId,payload:{name:'Bread flour',category:'Baking',
    sellingPrice:{currency:'USD',minor:225,buyingMinor:999}}}
  await owner.run(edit)
  const p = await worker.read('products/'+productId)
  assert.equal(p.name,'Bread flour')
  assert.equal(p.category,'Baking')
  assert.deepEqual(p.sellingPrice,{currency:'USD',minor:225})
  await rejects({...edit,payload:{sellingPrice:{currency:'USD',minor:-1}}},'invalid-argument')
  await owner.run({action:'archive',productId})
  assert.equal((await owner.read('products/'+productId)).active,false)
  await rejects(stock(productId),'failed-precondition')
  assert.deepEqual(await owner.read('productFinancials/'+productId),before)
})

test('paid then credit stock preserves costs, rounds weighted averages and posts once',async () => {
  const {productId} = await owner.run(create())
  const request = {...stock(productId),requestId:randomUUID(),totalMinor:1}
  const [paid,replay] = await Promise.all([owner.run(request),owner.run(request)])
  assert.deepEqual(replay,paid)
  await rejects({...request,quantityMilli:500},'already-exists')
  const financial = () => owner.read('productFinancials/'+productId)
  assert.equal((await financial()).averageCostMicros,'1336667')
  assert.equal((await financial()).valuationMinor,401)
  const credit = await owner.run({...stock(productId),paymentStatus:'unpaid',buyingMinor:199})
  const f = await financial()
  assert.equal(f.averageCostMicros,'1500000')
  assert.equal(f.valuationMinor,600)
  assert.deepEqual(f.value,{currency:'USD',minor:600})
  assert.equal(f.quantityMilli,4000)
  assert.equal((await worker.read('products/'+productId)).quantityMilli,4000)
  assert.equal((await history('stockPurchases',productId)).length,3)
  assert.equal((await history('stockMovements',productId)).length,3)
  for (const [result,status,minor,name,other,type,blocked,before] of [
    [paid,'paid',201,'financialTransactions','creditors','INVENTORY_PURCHASE','BLOCKED_UNCONFIGURED_ACCOUNT',2000],
    [credit,'unpaid',199,'creditors','financialTransactions','INVENTORY_PAYABLE','BLOCKED_UNIDENTIFIED_CREDITOR',3000],
  ]) {
    const id = result.purchaseId
    const po = await owner.read('stockPurchases/'+id)
    assert.equal(po.paymentStatus,status)
    assert.equal(po.totalMinor,minor)
    assert.equal(po.buyingMinor,minor)
    assert.equal(po.purchaseDate,request.purchaseDate)
    const moves = await rows('stockMovements','referenceId',id)
    assert.equal(moves.length,1)
    assert.equal(moves[0].quantityBeforeMilli,before)
    assert.equal(moves[0].quantityAfterMilli,before+1000)
    const entries = await rows(name,'purchaseId',id)
    assert.equal(entries.length,1)
    assert.equal(entries[0].type,type)
    assert.equal(entries[0].status,blocked)
    assert.deepEqual(entries[0].amount,{currency:'USD',minor})
    await denied(worker.read(name+'/'+entries[0].id))
    for (const collection of [other,'expenses']) assert.deepEqual(await rows(collection,'purchaseId',id),[])
  }
})

test('duplicate SKU and barcode are rejected independently including the seed',async () => {
  const request = create()
  await owner.run(request)
  for (const fields of [{sku:' '+request.payload.sku.toUpperCase()+' '},
    {barcode:request.payload.barcode},{sku:'r1'},{barcode:'001'}]) {
    await rejects(create(fields),'already-exists')
  }
})

test('invalid purchases leave stock, valuation and history unchanged',async () => {
  const {productId} = await owner.run(create())
  const before = await owner.read('productFinancials/'+productId)
  for (const fields of [{quantityMilli:0},{quantityMilli:1.2},{buyingMinor:-1},
    {purchaseDate:'2026-02-30'},{paymentStatus:'unknown'},{quantityMilli:2000,buyingMinor:Number.MAX_SAFE_INTEGER}]) {
    await rejects({...stock(productId),...fields},'invalid-argument')
  }
  await rejects({...stock(productId),currency:'ZiG'},'failed-precondition')
  assert.deepEqual(await owner.read('productFinancials/'+productId),before)
  assert.equal((await owner.read('products/'+productId)).quantityMilli,2000)
  assert.equal((await history('stockPurchases',productId)).length,1)
  assert.equal((await history('stockMovements',productId)).length,1)
})

test('guest, worker, suspended owner and foreign branch cannot mutate products',async () => {
  const {productId} = await owner.run(create())
  const path = 'products/'+productId
  for (const c of [guest,worker,owner]) await denied(c.write(path))
  await denied(guest.read(path))
  for (const c of [guest,worker]) {
    for (const op of [create(),stock(productId),{action:'archive',productId},
      {action:'edit',productId,payload:{name:'Spoof'}}]) {
      await assert.rejects(c.run({...op,role:'owner'}),{code:'functions/permission-denied'})
    }
  }
  const profile = db.doc('users/owner')
  try {
    await profile.update({active:false})
    await denied(owner.read(path))
    await rejects(stock(productId),'permission-denied')
  } finally {
    await profile.update({active:true})
  }
  await db.doc(path).update({branchId:'foreign'})
  await rejects({action:'archive',productId},'failed-precondition')
  await rejects(stock(productId),'failed-precondition')
})
