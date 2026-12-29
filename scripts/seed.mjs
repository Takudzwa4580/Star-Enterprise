import {createHash} from 'node:crypto'
import {initializeApp} from 'firebase-admin/app'
import {getAuth} from 'firebase-admin/auth'
import {getFirestore, FieldValue} from 'firebase-admin/firestore'

const projectId='demo-star-enterprise'
if (process.env.FIREBASE_AUTH_EMULATOR_HOST!=='127.0.0.1:9099'
  || process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8080'
  || (process.env.GCLOUD_PROJECT && process.env.GCLOUD_PROJECT!==projectId)) {
  throw new Error('Local demo emulators required')
}
initializeApp({projectId})
const auth=getAuth(), db=getFirestore(), batch=db.batch()
function write(path, fields) {
  batch.set(db.doc(path),{businessId:'star',branchId:'main',createdAt:FieldValue.serverTimestamp(),...fields})
}
for(const uid of ['owner','owner2','worker1','worker2']){
  const email=uid+'@example.test', name='Demo '+uid
  const data={email,displayName:name,password:'Demo-only-937!',disabled:false}
  try { await auth.createUser({uid,...data}) }
  catch(error){
    if(error.code!=='auth/uid-already-exists') throw error
    await auth.updateUser(uid,data)
  }
  write('users/'+uid,{uid,name,email,phone:'',active:true,role:uid.startsWith('owner')?'owner':'worker'})
}
write('businesses/star',{name:'Star Enterprise demo'})
write('branches/main',{name:'Main Branch'})
for (const pair of [['sku','r1'],['barcode','001']]) {
  const key = createHash('sha256').update(JSON.stringify(pair)).digest('hex')
  write('productKeys/'+key,{productId:'rice'})
}
write('products/rice',{id:'rice',unit:'each',minimumStockMilli:0,name:'Rice',sku:'R1',barcode:'001',category:'Grocery',sellingPrice:{currency:'USD',minor:350},quantityMilli:5000,active:true})
write('productFinancials/rice',{productId:'rice',currency:'USD',quantityMilli:5000,averageCostMicros:'2000000',valuationMinor:1000,value:{currency:'USD',minor:1000}})
write('stockMovements/opening-rice',{movementId:'opening-rice',productId:'rice',type:'OPENING',quantityBeforeMilli:0,quantityDeltaMilli:5000,quantityAfterMilli:5000,actorUid:'owner'})
write('stockPurchases/opening-rice',{purchaseId:'opening-rice',productId:'rice',quantityMilli:5000,unitCost:{currency:'USD',minor:200},totalCost:{currency:'USD',minor:1000},purchaseDate:'2026-12-29',paymentStatus:'OPENING',submittedByUid:'owner'})
for(const key of ['saleFinancials','creditors','expenses','auditLogs','stockPurchases']){
  write(key+'/private',{fixture:true,createdAt:new Date(0)}) // Outside every report period
}
for(const actorUid of ['worker1','worker2']){
  write('sales/'+actorUid,{actorUid,fixture:true,createdAt:new Date(0)})
  write('approvalRequests/'+actorUid,{actorUid,submittedByUid:actorUid,fixture:true})
  write('notifications/'+actorUid,{recipientUid:actorUid,kind:'FIXTURE',readAt:null})
}
function pending(id,type,submittedByUid,payload,buyingMinor) {
  write('approvalRequests/'+id,{id,type,status:'PENDING',submittedByUid,payload,submittedAt:FieldValue.serverTimestamp()})
  write('approvalDetails/'+id,{buyingMinor,...(type==='ADD_STOCK'?{accountId:'USD_CASH'}:{})})
}
pending('pending-product','NEW_PRODUCT','worker1',{
  name:'Tea',sku:'TEA-1',category:'Grocery',unit:'each',currency:'USD',sellingMinor:250,quantityMilli:0,
},150)
pending('pending-stock','ADD_STOCK','worker2',{
  productId:'rice',quantityMilli:1000,currency:'USD',paymentStatus:'paid',purchaseDate:'2026-12-29',
},200)
await batch.commit()
await db.terminate()
