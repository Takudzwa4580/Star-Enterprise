// Attacks the rules directly, as someone with the browser tools open would.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {randomUUID, randomBytes} from 'node:crypto'
import {signOut} from 'firebase/auth'
import {collection, deleteDoc, doc, getDocsFromServer, increment, serverTimestamp, setDoc, updateDoc, writeBatch} from 'firebase/firestore'
import {client, db, denied, identities} from './emulator-client.mjs'

const owner = await client('owner'), worker = await client('worker1'), peer = await client('worker2'), guest = await client('guest')
const scope = {businessId:'star', branchId:'main'}
const now = serverTimestamp()
const stockOf = async id => (await db.doc('products/'+id).get()).get('quantityMilli')

// A correct cash sale of one Rice at 3.50, built by hand. `edit` tampers with it.
function forge(c = worker, edit = () => {}, uid = 'worker1') {
  const id = randomBytes(12).toString('hex')
  const f = {
    id,
    sale: {
      ...scope, saleId:id, receiptNumber:'SE-'+id.slice(0,12).toUpperCase(), total:{currency:'USD',minor:350},
      paymentMethod:'USD Cash', payment:{tenderedMinor:500,changeMinor:150}, actorUid:uid, cashierName:'Demo '+uid,
      status:'COMPLETED', posted:false, usdMinor:350, rate:null, rateVersion:null,
      lines:[{productId:'rice',name:'Rice',unit:'each',quantityMilli:1000,price:{currency:'USD',minor:350},subtotalMinor:350}],
      items:{rice:0}, fingerprint:'f'.repeat(64), createdAt:now,
    },
    products: {rice:{quantityMilli:increment(-1000),lastSaleId:id,updatedAt:now}},
  }
  edit(f)
  // Keep the running total consistent, so each attack is refused for its own reason.
  let usd = 0
  if (f.sale) f.sale.running ??= f.sale.lines.map(l => ({USD:usd += l.subtotalMinor,ZiG:0}))
  const batch = writeBatch(c.store)
  if (f.sale) batch.set(doc(c.store,'sales',f.id),f.sale)
  for (const [key,value] of Object.entries(f.products)) batch.update(doc(c.store,'products',key),value)
  return batch.commit()
}

test('reads: workers never see costs, balances, creditors, staff or other cashiers', async () => {
  await denied(guest.read('products/rice'))
  assert.equal((await owner.read('users/owner')).role,'owner')
  assert.equal((await worker.read('users/worker1')).role,'worker')
  assert.equal((await worker.read('products/rice')).sku,'R1')
  for (const path of ['financialAccounts/USD_CASH','productFinancials/rice','saleFinancials/private','creditors/private','users/owner',
    'stockPurchases/private','expenses/private','auditLogs/private','approvalDetails/pending-stock','stockMovements/opening-rice']) {
    assert.ok(await owner.read(path),path)
    for (const c of [worker,guest]) await denied(c.read(path))
  }
  for (const name of ['sales','approvalRequests']) {
    assert.equal((await peer.read(name+'/worker2')).actorUid,'worker2')
    await denied(worker.read(name+'/worker2'))
    await denied(getDocsFromServer(collection(worker.store,name)))
  }
  for (const name of ['dailySummaries','users','productFinancials','financialTransactions','unknown'])
    await denied(getDocsFromServer(collection(worker.store,name)))
})

test('a correct handmade sale is accepted, so the refusals below are for the tampering', async () => {
  const before = await stockOf('rice')
  await forge()
  assert.equal(await stockOf('rice'),before-1000)
})

const line = change => f => Object.assign(f.sale.lines[0],change)
const attacks = {
  'lower price': f => { line({price:{currency:'USD',minor:1},subtotalMinor:1})(f); f.sale.usdMinor = f.sale.total.minor = 1; f.sale.payment = {tenderedMinor:1,changeMinor:0} },
  'lower line total': f => { line({subtotalMinor:100})(f); f.sale.usdMinor = f.sale.total.minor = 100; f.sale.payment = {tenderedMinor:100,changeMinor:0} },
  'lower sale total': f => { f.sale.usdMinor = f.sale.total.minor = 100; f.sale.payment = {tenderedMinor:100,changeMinor:0} },
  'lower running total': f => { f.sale.running = [{USD:100,ZiG:0}]; f.sale.usdMinor = f.sale.total.minor = 100; f.sale.payment = {tenderedMinor:100,changeMinor:0} },
  'USD value differs from the total': f => { f.sale.usdMinor = 1 },
  'more stock taken than sold': f => { f.products.rice.quantityMilli = increment(-2000) },
  'stock added': f => { f.products.rice.quantityMilli = increment(1000) },
  'negative quantity': f => { line({quantityMilli:-1000})(f); f.products.rice.quantityMilli = increment(1000) },
  'more than is left': f => { line({quantityMilli:900000,subtotalMinor:315000})(f); f.sale.usdMinor = f.sale.total.minor = 315000; f.sale.payment = {tenderedMinor:315000,changeMinor:0}; f.products.rice.quantityMilli = increment(-900000) },
  'stock decrease without a sale': f => { f.sale = null },
  'price changed with the sale': f => { f.products.rice.sellingPrice = {currency:'USD',minor:1} },
  'different product name': line({name:'Bread'}),
  'hidden field on a line': line({note:'x'}),
  'hidden field on the receipt': f => { f.sale.note = 'x' },
  'another cashier': f => { f.sale.actorUid = 'worker2' },
  'another cashier name': f => { f.sale.cashierName = 'Demo worker2' },
  'backdated': f => { f.sale.createdAt = new Date('2026-01-01') },
  'marked as posted': f => { f.sale.posted = true },
  'other branch': f => { f.sale.branchId = 'other' },
  'a total too large for the accounts': f => { f.sale.usdMinor = f.sale.total.minor = 100000000001; f.sale.payment = {tenderedMinor:100000000001,changeMinor:0} },
  'short cash': f => { f.sale.payment = {tenderedMinor:300,changeMinor:0} },
  'too much change': f => { f.sale.payment.changeMinor = 200 },
  'negative change': f => { f.sale.payment = {tenderedMinor:300,changeMinor:-50} },
  'unconfirmed online payment': f => { f.sale.paymentMethod = 'USD Online'; f.sale.payment = {confirmed:false,confirmedMinor:350,reference:null} },
  'invented rate': f => { f.sale.rate = {zigPerUsd:'1',version:'x',configuredAt:now}; f.sale.rateVersion = 'x' },
  'wrong receipt number': f => { f.sale.receiptNumber = 'SE-1' },
  'no lines': f => { f.sale.lines = []; f.sale.items = {}; f.products = {} },
  'extra unlisted line': f => { f.sale.lines.push({...f.sale.lines[0]}); f.sale.usdMinor = f.sale.total.minor = 700; f.sale.payment = {tenderedMinor:700,changeMinor:0} },
}
for (const [name,edit] of Object.entries(attacks))
  test('refused sale: '+name, async () => {
    const before = await stockOf('rice')
    await denied(forge(worker,edit))
    assert.equal(await stockOf('rice'),before)
  })

test('an old receipt cannot justify a second stock decrease, and receipts never change', async () => {
  let id
  await forge(worker,f => { id = f.id })
  await denied(updateDoc(doc(worker.store,'products/rice'),{quantityMilli:increment(-1000),lastSaleId:id,updatedAt:now}))
  for (const change of [{posted:true},{total:{currency:'USD',minor:1}}]) await denied(updateDoc(doc(worker.store,'sales',id),change))
  await denied(updateDoc(doc(owner.store,'sales',id),{total:{currency:'USD',minor:1}}))
  for (const c of [worker,owner]) await denied(deleteDoc(doc(c.store,'sales',id)))
  await denied(forge(guest))
  await denied(forge(peer)) // worker1's name on worker2's session
})

test('workers cannot write accounts, stock, staff, prices, rates or settings', async () => {
  for (const [path,data] of [
    ['users/worker1',{role:'owner'}],['users/worker1',{name:'Boss'}],['products/rice',{quantityMilli:999000,updatedAt:now}],
    ['products/rice',{sellingPrice:{currency:'USD',minor:1},updatedAt:now}],['financialAccounts/USD_CASH',{balanceMinor:0,updatedAt:now}],
    ['productFinancials/rice',{valuationMinor:0,updatedAt:now}],['approvalRequests/pending-product',{status:'APPROVED'}],
  ]) for (const c of [worker,guest]) await denied(updateDoc(doc(c.store,path),data))
  for (const path of ['users/fake','products/fake','settings/business','exchangeRates/current','exchangeRates/x','auditLogs/x','expenses/x',
    'financialTransactions/x','dailySummaries/2026-01-01','creditors/x','stockMovements/x','productKeys/x','unknown/x'])
    for (const c of [worker,guest]) await denied(setDoc(doc(c.store,path),{...scope,role:'owner',createdAt:now}))
})

test('requests cannot be forged, self-approved or leak their private part', async () => {
  const send = (edit = () => {}) => {
    const id = randomUUID()
    const f = {
      request: {...scope,id,type:'EXPENSE',payload:{description:'Bags',amountMinor:5,currency:'USD',expenseDate:'2026-12-01',notes:''},
        submittedByUid:'worker1',submittedAt:now,createdAt:now,status:'PENDING',fingerprint:'x'},
      details: {...scope,buyingMinor:null,accountId:'USD_CASH',creditor:null,createdAt:now},
      notice: {...scope,recipientUid:'owners',requestId:id,requestType:'EXPENSE',type:'REQUEST_SUBMITTED',readAt:null,createdAt:now},
    }
    edit(f)
    const batch = writeBatch(worker.store)
    if (f.request) batch.set(doc(worker.store,'approvalRequests',id),f.request)
    if (f.details) batch.set(doc(worker.store,'approvalDetails',id),f.details)
    if (f.notice) batch.set(doc(collection(worker.store,'notifications')),f.notice)
    return batch.commit().then(() => id)
  }
  const id = await send()
  await denied(worker.read('approvalDetails/'+id))
  for (const edit of [
    f => { f.request.status = 'APPROVED' }, f => { f.request.submittedByUid = 'worker2' }, f => { f.request.payload.accountId = 'USD_CASH' },
    f => { f.request = null }, f => { f.notice.recipientUid = 'worker2' }, f => { f.notice.type = 'REQUEST_APPROVED' }, f => { f.details.notes = 'x' },
  ]) await denied(send(edit))
  await denied(setDoc(doc(worker.store,'approvalDetails',id),{...scope,buyingMinor:1,accountId:null,creditor:null,createdAt:now}))
  await denied(updateDoc(doc(worker.store,'approvalRequests',id),{status:'APPROVED',reviewedByUid:'worker1',reviewedAt:now}))
})

test('even an owner cannot rewrite history, overdraw, delete or create another owner', async () => {
  for (const path of ['auditLogs/private','expenses/private','stockPurchases/private','saleFinancials/private','stockMovements/opening-rice'])
    await denied(updateDoc(doc(owner.store,path),{note:'x'}))
  for (const path of ['products/rice','users/worker1','auditLogs/private','financialAccounts/USD_CASH','creditors/private'])
    await denied(deleteDoc(doc(owner.store,path)))
  await denied(updateDoc(doc(owner.store,'financialAccounts/USD_CASH'),{balanceMinor:-1,updatedAt:now}))
  await denied(updateDoc(doc(owner.store,'products/rice'),{quantityMilli:-1,updatedAt:now}))
  await denied(updateDoc(doc(owner.store,'products/rice'),{branchId:'other',updatedAt:now}))
  await denied(updateDoc(doc(owner.store,'users/worker1'),{role:'owner',updatedBy:'owner'}))
  await denied(updateDoc(doc(owner.store,'users/owner2'),{active:false,updatedBy:'owner'}))
  await denied(setDoc(doc(owner.store,'users/new'),{...scope,uid:'new',role:'owner',active:true,name:'New',createdBy:'owner'}))
})

test('owner adds, edits and suspends a worker, and a repeat adds nobody', async () => {
  const requestId = randomUUID()
  const create = {action:'create',name:'Test Worker',email:requestId+'@example.test',phone:'',requestId}
  await denied(worker.call('manageWorker',create))
  const {uid} = await owner.call('manageWorker',create)
  assert.equal((await owner.call('manageWorker',create)).uid,uid)
  const profile = await owner.read('users/'+uid)
  assert.deepEqual([profile.role,profile.email,profile.active],['worker',create.email,true])
  assert.equal((await identities.getUser(uid)).email,create.email)
  await owner.call('manageWorker',{action:'update',uid,name:'Edited Worker',phone:'',requestId:randomUUID()})
  assert.equal((await owner.read('users/'+uid)).name,'Edited Worker')
  await denied(owner.call('manageWorker',{action:'status',uid:'owner2',active:false,requestId:randomUUID()}))
  const status = active => owner.call('manageWorker',{action:'status',uid:'worker1',active,requestId:randomUUID()})
  await status(false)
  try {
    await denied(worker.read('products/rice'))
    await denied(forge())
    await denied(worker.call('getCheckoutRate',{}))
  } finally { await status(true) }
  await forge()
})

test('a stranger who registers a login gets nothing', async () => {
  await identities.createUser({uid:'stranger',email:'stranger@example.test',password:'Demo-only-937!'})
  const stranger = await client('stranger')
  for (const path of ['products/rice','settings/business','exchangeRates/current','users/owner','sales/none']) await denied(stranger.read(path))
  for (const role of ['owner','worker'])
    await denied(setDoc(doc(stranger.store,'users/stranger'),{...scope,uid:'stranger',role,active:true,name:'S',createdBy:'stranger'}))
  await denied(forge(stranger,()=>{},'stranger'))
})

test('logout ends access', async () => {
  await signOut(owner.auth)
  await denied(owner.read('users/worker1'))
  await denied(owner.call('postSales'))
})
