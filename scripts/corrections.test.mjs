import assert from 'node:assert/strict'
import {test} from 'node:test'
import {randomUUID} from 'node:crypto'
import {deleteDoc, doc, serverTimestamp, setDoc, updateDoc} from 'firebase/firestore'
import {client, db, denied, rows} from './emulator-client.mjs'

const owner = await client('owner'), worker = await client('worker1'), guest = await client('guest')
const today = new Date(Date.now()+2*3600_000).toISOString().slice(0,10)
const fails = (p,code='failed-precondition') => assert.rejects(p,{code})
const send = (name,data,c=owner) => c.call(name,{requestId:randomUUID(),...data})
const report = () => owner.call('getReport',{from:today,to:today})
const balance = async (id='USD_CASH') => (await owner.read('financialAccounts/'+id)).balanceMinor
const stock = async id => {
  const [p,f] = await Promise.all([owner.read('products/'+id),owner.read('productFinancials/'+id)])
  return {shelf:p.quantityMilli,pool:f.quantityMilli,value:f.valuationMinor,usd:f.valuationUsdMinor,average:f.averageCostMicros}
}
async function product(changes={}) {
  const payload = {name:'Oil',category:'Grocery',unit:'each',currency:'USD',buyingMinor:200,sellingMinor:350,quantityMilli:10000,...changes}
  const {productId} = await send('manageProduct',{action:'create',payload})
  return {productId,quantityMilli:1000,expectedPrice:{currency:payload.currency,minor:payload.sellingMinor}}
}
const sell = (items,changes={}) => send('completeSale',{items,accountId:'USD_CASH',currency:'USD',tenderedMinor:1000000,...changes},worker)
const count = (item,countedMilli,c) => send('countStock',{productId:item.productId,countedMilli,reason:'Monthly count'},c)
const refund = (saleId,items,changes={},c) => send('refundSale',{saleId,items,accountId:'USD_CASH',reason:'Customer return',...changes},c)
const pick = (item,quantityMilli=item.quantityMilli,restock=true) => ({productId:item.productId,quantityMilli,restock})

test('missing stock is a loss at cost, extra stock a gain, and both reach the report once',async () => {
  const item = await product()
  const before = await report()
  const data = {requestId:randomUUID(),productId:item.productId,countedMilli:7000,reason:'Damaged'}
  const [a,b] = await Promise.all([owner.call('countStock',data),owner.call('countStock',data)])
  assert.deepEqual(a,b)
  assert.equal(a.valueUsdMinor,-600)
  assert.deepEqual(await stock(item.productId),{shelf:7000,pool:7000,value:1400,usd:1400,average:'2000000'})
  const r = await report()
  assert.equal(r.stockLossMinor-before.stockLossMinor,600)
  assert.equal(r.netProfitMinor-before.netProfitMinor,-600)
  assert.equal(r.revenueMinor,before.revenueMinor)
  await count(item,8000)
  assert.equal((await report()).stockLossMinor-before.stockLossMinor,400)
  await fails(count(item,8000))
  const moves = (await rows('stockMovements','productId',item.productId)).filter(m=>m.type==='COUNT')
  assert.deepEqual(moves.map(m=>m.quantityDeltaMilli).sort((x,y)=>x-y),[-3000,1000])
})

test('counting to zero clears the value and found stock returns at its last cost',async () => {
  const item = await product({buyingMinor:333,quantityMilli:1500})
  await count(item,0)
  assert.deepEqual(await stock(item.productId),{shelf:0,pool:0,value:0,usd:0,average:'3330000'})
  await count(item,1000)
  const s = await stock(item.productId)
  assert.deepEqual([s.shelf,s.value,s.usd],[1000,333,333])
})

test('a count enters waiting sales first and repairs a mismatch left by a tampered receipt',async () => {
  const item = await product()
  await sell([item])
  await count(item,8500)
  assert.deepEqual(await stock(item.productId),{shelf:8500,pool:8500,value:1700,usd:1700,average:'2000000'})
  await db.doc('products/'+item.productId).update({quantityMilli:5000})
  await count(item,5000)
  const s = await stock(item.productId)
  assert.deepEqual([s.shelf,s.pool,s.value],[5000,5000,1000])
})

test('a full refund reverses the money, stock, cost and profit exactly',async () => {
  const item = await product()
  const start = {balance:await balance(),stock:await stock(item.productId),report:await report()}
  const {saleId} = await sell([{...item,quantityMilli:3000}])
  await owner.call('postSales')
  assert.equal(await balance(),start.balance+1050)
  const data = {requestId:randomUUID(),saleId,items:[pick(item,3000)],accountId:'USD_CASH',reason:'Wrong item'}
  const [a,b] = await Promise.all([owner.call('refundSale',data),owner.call('refundSale',data)])
  assert.deepEqual(a,b)
  assert.deepEqual(a.amount,{currency:'USD',minor:1050})
  assert.equal(await balance(),start.balance)
  assert.deepEqual(await stock(item.productId),start.stock)
  const r = await report()
  assert.equal(r.revenueMinor,start.report.revenueMinor)
  assert.equal(r.netProfitMinor,start.report.netProfitMinor)
  assert.deepEqual(r.refunds,{count:start.report.refunds.count+1,minor:start.report.refunds.minor+1050})
  await fails(refund(saleId,[pick(item,1000)]))
  const entries = await rows('financialTransactions','referenceId',saleId)
  assert.deepEqual(entries.map(e=>e.type).sort(),['POS_SALE','SALE_REFUND'])
})

test('damaged goods are refunded without returning to stock, so their cost stays',async () => {
  const item = await product(), other = await product({sellingMinor:101})
  const {saleId} = await sell([{...item,quantityMilli:2000},other])
  await owner.call('postSales')
  const before = await report(), left = await stock(item.productId)
  const {amount} = await refund(saleId,[pick(item,1000,false)])
  assert.equal(amount.minor,350)
  assert.deepEqual(await stock(item.productId),left)
  const r = await report()
  assert.equal(r.revenueMinor-before.revenueMinor,-350)
  assert.equal(r.cogsMinor,before.cogsMinor)
  assert.equal((await owner.read('refunds/'+saleId)).full,false)
})

test('a ZiG sale is refunded in the ZiG paid, at the rate of the sale',async () => {
  await send('manageFinance',{action:'setRate',zigPerUsd:'25'})
  const {version} = await owner.call('getCheckoutRate',{})
  const item = await product()
  const start = await balance()
  const {saleId,total} = await sell([{...item,quantityMilli:2000}],{currency:'ZiG',rateVersion:version})
  assert.deepEqual(total,{currency:'ZiG',minor:17500})
  await owner.call('postSales')
  await send('manageFinance',{action:'setRate',zigPerUsd:'50'})
  assert.deepEqual((await refund(saleId,[pick(item,1000)])).amount,{currency:'ZiG',minor:8750})
  assert.equal(await balance(),start+350)
})

test('invalid, excessive, unaffordable and unauthorized corrections change nothing',async () => {
  const item = await product(), stranger = await product()
  const {saleId} = await sell([item])
  await owner.call('postSales')
  const before = [await stock(item.productId),await balance()]
  for (const [items,code] of [[[], 'invalid-argument'],[[pick(item,1001)],'invalid-argument'],[[pick(item,0)],'invalid-argument'],
    [[pick(item),pick(item)],'invalid-argument'],[[pick(stranger)],'invalid-argument'],[[{...pick(item),price:1}],'invalid-argument']])
    await fails(refund(saleId,items),code)
  await fails(refund(saleId,[pick(item)],{reason:' '}),'invalid-argument')
  await fails(refund(saleId,[pick(item)],{accountId:'BANK'}),'invalid-argument')
  await fails(refund('missing',[pick(item)]))
  for (const value of [-1,1.5,'5',null]) await fails(count(item,value),'invalid-argument')
  for (const c of [worker,guest]) {
    await fails(count(item,1,c),'permission-denied')
    await fails(refund(saleId,[pick(item)],{},c),'permission-denied')
  }
  const account = db.doc('financialAccounts/USD_ONLINE'), money = (await account.get()).get('balanceMinor')
  await account.update({balanceMinor:0})
  try { await fails(refund(saleId,[pick(item)],{accountId:'USD_ONLINE'})) } finally { await account.update({balanceMinor:money}) }
  assert.deepEqual([await stock(item.productId),await balance()],before)
})

test('workers cannot see or write corrections and nobody can change them',async () => {
  const [r] = await rows('refunds','full',true), [a] = await rows('stockAdjustments','reason','Damaged')
  for (const path of ['refunds/'+r.id,'stockAdjustments/'+a.id]) {
    assert.ok(await owner.read(path))
    await denied(worker.read(path))
    for (const c of [worker,owner]) {
      await denied(updateDoc(doc(c.store,path),{reason:'x'}))
      await denied(deleteDoc(doc(c.store,path)))
    }
    await denied(setDoc(doc(worker.store,path.split('/')[0]+'/fake'),{businessId:'star',branchId:'main',createdAt:serverTimestamp()}))
  }
})

test('account balances still equal the ledger',async () => {
  for (const id of ['USD_CASH','USD_ONLINE']) {
    const entries = await rows('financialTransactions','accountId',id)
    assert.equal(entries.reduce((n,e)=>n+(e.direction==='CREDIT'?e.usdMinor:-e.usdMinor),0),await balance(id))
  }
})
