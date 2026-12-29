import assert from 'node:assert/strict'
import {test} from 'node:test'
import {randomUUID} from 'node:crypto'
import {collection, doc, getDocsFromServer, query, setDoc, updateDoc, where} from 'firebase/firestore'
import {client, db, denied, rows} from './emulator-client.mjs'

const owner = await client('owner')
const worker = await client('worker1')
const peer = await client('worker2')
const guest = await client('guest')
const product = (changes = {}) => ({
  requestId:randomUUID(), type:'NEW_PRODUCT', payload:{
    name:'Beans', category:'Grocery', sku:randomUUID(), unit:'kg', currency:'USD',
    buyingMinor:120, sellingMinor:220, quantityMilli:2000, ...changes,
  },
})
const stock = (changes = {}) => ({
  requestId:randomUUID(), type:'ADD_STOCK', payload:{
    productId:'rice', currency:'USD', quantityMilli:1000, buyingMinor:301,
    paymentStatus:'paid',accountId:'USD_CASH', purchaseDate:'2026-12-29', ...changes,
  },
})
const submit = (data,c=worker) => c.call('submitProductRequest',data)
const review = (requestId,fields={},c=owner) => c.call('reviewApproval',{requestId,action:'approve',...fields})
const mark = (c,notificationId) => c.call('markNotificationRead',{notificationId})
const fails = (promise,code='permission-denied') => assert.rejects(promise,{code:'functions/'+code})
const messages = id => rows('notifications','requestId',id)
const request = id => worker.read('approvalRequests/'+id)
const official = async () => Promise.all([
  'products','productKeys','stockPurchases','stockMovements','productFinancials',
  'financialAccounts','financialTransactions','creditors','expenses',
].map(async name => (await db.collection(name).get()).docs.map(d=>[d.id,d.data()])))
const list = (c,name,...filters) => getDocsFromServer(query(collection(c.store,name),
  where('businessId','==','star'),where('branchId','==','main'),...filters))

test('product submission is attributed, private, pending and replay-safe',async () => {
  const before = await official()
  const command = product()
  const result = await submit(command)
  assert.equal(result.status,'PENDING')
  assert.deepEqual(await submit(command),result)
  await fails(submit({...command,payload:{...command.payload,buyingMinor:1}}),'already-exists')
  const r = await request(result.id)
  assert.equal(r.submittedByUid,'worker1')
  assert.ok(r.createdAt.isEqual(r.submittedAt))
  assert.equal(r.payload.buyingMinor,undefined)
  assert.equal((await owner.read('approvalDetails/'+result.id)).buyingMinor,120)
  await denied(worker.read('approvalDetails/'+result.id))
  assert.deepEqual(await rows('products','sku',command.payload.sku),[])
  assert.deepEqual(await official(),before)
  assert.equal((await messages(result.id)).length,1)
})

test('owner approval creates one opening and keeps review notes private on replay',async () => {
  const command = product()
  const {id} = await submit(command)
  const notes = 'Checked receipt'
  const result = await review(id,{notes})
  assert.equal(result.status,'APPROVED')
  assert.deepEqual(await review(id,{notes}),result)
  assert.equal((await submit(command)).status,'APPROVED')
  await fails(review(id,{action:'reject',reason:'Changed'}),'failed-precondition')
  const r = await request(id)
  assert.equal(r.reviewedByUid,'owner')
  assert.ok(r.reviewedAt.toMillis())
  assert.equal(r.notes,undefined)
  assert.equal(JSON.stringify(await messages(id)).includes(notes),false)
  assert.equal((await owner.read('approvalDetails/'+id)).notes,notes)
  const products = await rows('products','sku',command.payload.sku)
  assert.equal(products.length,1)
  assert.equal(products[0].id,result.productId)
  assert.equal(products[0].quantityMilli,2000)
  const purchases = await rows('stockPurchases','approvalRequestId',id)
  assert.equal(purchases.length,1)
  assert.equal(purchases[0].submittedByUid,'worker1')
  assert.equal(purchases[0].approvedByUid,'owner')
  assert.equal(purchases[0].paymentStatus,'opening')
  assert.equal((await rows('stockMovements','approvalRequestId',id)).length,1)
  assert.equal((await messages(id)).length,2)
})

test('pending stock changes nothing and simultaneous approvals post exactly once',async () => {
  const before = await official()
  const {id} = await submit(stock())
  assert.deepEqual(await official(),before)
  const [a,b] = await Promise.all([review(id),review(id)])
  assert.deepEqual(a,b)
  assert.equal(a.status,'APPROVED')
  assert.deepEqual(await review(id),a)
  const p = await worker.read('products/rice')
  assert.equal(p.quantityMilli,6000)
  assert.equal(p.averageCostMicros,undefined)
  const f = await owner.read('productFinancials/rice')
  assert.equal(f.quantityMilli,6000)
  assert.equal(f.averageCostMicros,'2168333')
  assert.equal(f.valuationMinor,1301)
  assert.deepEqual(f.value,{currency:'USD',minor:1301})
  const purchases = await rows('stockPurchases','approvalRequestId',id)
  assert.equal(purchases.length,1)
  const [po] = purchases
  assert.equal(po.submittedByUid,'worker1')
  assert.equal(po.approvedByUid,'owner')
  assert.equal(po.totalMinor,301)
  const moves = await rows('stockMovements','referenceId',po.id)
  assert.equal(moves.length,1)
  assert.equal(moves[0].quantityBeforeMilli,5000)
  assert.equal(moves[0].quantityAfterMilli,6000)
  const entries = await rows('financialTransactions','purchaseId',po.id)
  assert.equal(entries.length,1)
  assert.equal(entries[0].amount.minor,301)
  assert.equal((await messages(id)).length,2)
  for (const path of ['stockPurchases/'+po.id,'stockMovements/'+moves[0].id,
    'financialTransactions/'+entries[0].id,'productFinancials/rice']) await denied(worker.read(path))
})

test('rejection requires a reason, preserves balances and sends one outcome',async () => {
  const {id} = await submit(stock())
  const before = await official()
  for (const reason of [undefined,'  ',123,'x'.repeat(501)]) {
    await fails(review(id,{action:'reject',reason}),'invalid-argument')
  }
  const decision = {action:'reject',reason:'Incorrect quantity',notes:'Private'}
  await review(id,decision)
  await review(id,decision)
  await fails(review(id),'failed-precondition')
  const r = await request(id)
  assert.equal(r.status,'REJECTED')
  assert.equal(r.rejectionReason,decision.reason)
  assert.equal(r.notes,undefined)
  assert.equal(JSON.stringify(await messages(id)).includes(decision.notes),false)
  assert.deepEqual(await official(),before)
  assert.deepEqual((await messages(id)).map(n=>n.type).sort(),['REQUEST_REJECTED','REQUEST_SUBMITTED'])
})

test('only active owners review and only submitters or owners read scoped requests',async () => {
  const {id} = await submit(product())
  const path = 'approvalRequests/'+id
  for (const c of [worker,peer,guest]) await fails(review(id,{},c))
  await fails(submit(product(),owner))
  await fails(submit(product(),guest))
  for (const c of [peer,guest]) await denied(c.read(path))
  assert.equal((await owner.read(path)).status,'PENDING')
  await denied(list(peer,'approvalRequests'))
  await denied(list(peer,'approvalRequests',where('submittedByUid','==','worker1')))
  assert.ok((await list(worker,'approvalRequests',where('submittedByUid','==','worker1'))).docs.some(d=>d.id===id))
  for (const c of [worker,owner]) {
    await denied(updateDoc(doc(c.store,path),{status:'APPROVED'}))
    await denied(setDoc(doc(c.store,'approvalRequests/fake'),{submittedByUid:'worker1'}))
    await denied(c.write('products/rice'))
    await denied(c.write('approvalDetails/'+id))
  }
})

for (const command of [product(),stock()]) {
  test(command.type+' notifies active owner and actual submitter with recipient-only read state',async () => {
    const {id} = await submit(command,peer)
    const [incoming] = await messages(id)
    assert.equal(incoming.recipientUid,'owner')
    assert.equal(incoming.requestType,command.type)
    assert.equal(incoming.type,'REQUEST_SUBMITTED')
    await denied(peer.read('notifications/'+incoming.id))
    await mark(owner,incoming.id)
    const approved = command.type === 'NEW_PRODUCT'
    await review(id,approved ? {} : {action:'reject',reason:'Duplicate'})
    const all = await messages(id)
    assert.equal(all.length,2)
    const outcome = all.find(n=>n.recipientUid==='worker2')
    assert.equal(outcome.type,approved ? 'REQUEST_APPROVED' : 'REQUEST_REJECTED')
    const path = 'notifications/'+outcome.id
    assert.equal((await peer.read(path)).readAt,null)
    for (const c of [owner,worker,guest]) {
      await denied(c.read(path))
      await fails(mark(c,outcome.id))
    }
    await denied(list(owner,'notifications'))
    assert.ok((await list(peer,'notifications',where('recipientUid','==','worker2'))).docs.some(d=>d.id===outcome.id))
    await denied(updateDoc(doc(peer.store,path),{readAt:new Date()}))
    await mark(peer,outcome.id)
    const first = await peer.read(path)
    await mark(peer,outcome.id)
    assert.ok(first.readAt.isEqual((await peer.read(path)).readAt))
  })
}

test('suspension blocks cached identities and approval of a suspended submitter',async () => {
  const {id} = await submit(product())
  const profile = db.doc('users/worker1')
  try {
    await profile.update({active:false})
    await fails(submit(stock()))
    await fails(mark(worker,'worker1'))
    await fails(review(id),'failed-precondition')
    for (const path of ['products/rice','approvalRequests/'+id,'notifications/worker1']) await denied(worker.read(path))
  } finally { await profile.update({active:true}) }
  const reviewer = db.doc('users/owner')
  try {
    await reviewer.update({active:false})
    await fails(review(id))
    await denied(owner.read('approvalDetails/'+id))
  } finally { await reviewer.update({active:true}) }
  assert.equal((await request(id)).status,'PENDING')
})

test('invalid payloads, spoofed identities, invalid dates and paths fail closed',async () => {
  for (const data of [product({unit:['kg']}),product({buyingMinor:-1}),stock({quantityMilli:0}),
    stock({purchaseDate:'2026-02-30'}),stock({totalMinor:1}),stock({productId:'x/y/z'}),
    {...product(),submittedByUid:'worker2'},{...stock(),payload:null}]) {
    await fails(submit(data),'invalid-argument')
  }
  await fails(review('a/b/c'),'invalid-argument')
  await fails(review('pending-product',{reviewedByUid:'worker2'}),'invalid-argument')
})

test('duplicate SKU and stale stock approvals leave no partial records or outcomes',async () => {
  const {id} = await submit(product({sku:'R1'}))
  const stale = await submit(stock())
  const rice = db.doc('products/rice')
  try {
    await rice.update({active:false})
    const before = await official()
    await fails(review(id),'already-exists')
    await fails(review(stale.id),'failed-precondition')
    for (const key of [id,stale.id]) {
      assert.equal((await request(key)).status,'PENDING')
      assert.equal((await messages(key)).length,1)
    }
    assert.deepEqual(await official(),before)
  } finally { await rice.update({active:true}) }
})

test('same submission key belongs independently to each authenticated worker',async () => {
  const command = product()
  const [first,second] = await Promise.all([submit(command),submit(command,peer)])
  assert.notEqual(first.id,second.id)
  await denied(request(second.id))
  await denied(peer.read('approvalRequests/'+first.id))
  assert.equal((await owner.read('approvalRequests/'+second.id)).submittedByUid,'worker2')
})

test('conflicting concurrent decisions produce one terminal state and one outcome',async () => {
  const command = product()
  const {id} = await submit(command)
  const results = await Promise.allSettled([review(id),review(id,{action:'reject',reason:'Duplicate'})])
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1)
  assert.equal(results.find(r=>r.status==='rejected').reason.code,'functions/failed-precondition')
  const r = await request(id)
  assert.equal(r.status,results.find(r=>r.status==='fulfilled').value.status)
  assert.equal((await rows('products','sku',command.payload.sku)).length,r.status==='APPROVED' ? 1 : 0)
  assert.equal((await messages(id)).length,2)
})

test('foreign branch requests, notifications and products are inaccessible',async () => {
  const {id} = await submit(product())
  const [incoming] = await messages(id)
  const paths = ['approvalRequests/'+id,'notifications/'+incoming.id]
  for (const path of paths) {
    await db.doc(path).update({branchId:'foreign'})
    await denied(owner.read(path))
    await denied(worker.read(path))
  }
  await fails(review(id),'failed-precondition')
  await fails(mark(owner,incoming.id))
  await db.doc('products/foreign').set({businessId:'star',branchId:'other',active:true})
  await denied(worker.read('products/foreign'))
  await fails(submit(stock({productId:'foreign'})),'failed-precondition')
})

test('unpaid stock approval posts exactly one open payable and no payment',async () => {
  const credit=stock({paymentStatus:'unpaid',creditorId:'demo-mill',creditorName:'Demo Mill'})
  delete credit.payload.accountId
  const {id} = await submit(credit)
  await review(id)
  await review(id)
  const [purchase] = await rows('stockPurchases','approvalRequestId',id)
  const creditors = await rows('creditors','purchaseId',purchase.id)
  assert.equal(creditors.length,1)
  assert.equal(creditors[0].status,'OPEN')
  assert.deepEqual(creditors[0].amount,{currency:'USD',minor:301})
  assert.deepEqual(await rows('financialTransactions','purchaseId',purchase.id),[])
  await denied(worker.read('creditors/'+creditors[0].id))
})

test('owner recipient follows active UID and scope when the seeded owner is suspended',async () => {
  const primary = db.doc('users/owner')
  const alternate = db.doc('users/worker2')
  try {
    await primary.update({active:false})
    await fails(submit(product()),'failed-precondition')
    await alternate.update({role:'owner'})
    const {id} = await submit(product())
    const incoming = await messages(id)
    assert.equal(incoming.length,1)
    assert.equal(incoming[0].recipientUid,'worker2')
    assert.ok(await peer.read('notifications/'+incoming[0].id))
    await review(id,{},peer)
    assert.equal((await request(id)).reviewedByUid,'worker2')
  } finally {
    await alternate.update({role:'worker'})
    await primary.update({active:true})
  }
})
