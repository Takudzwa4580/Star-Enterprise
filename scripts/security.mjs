import {createRequire} from 'node:module'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {initializeApp,deleteApp} from 'firebase/app'
import {connectAuthEmulator,getAuth,signInWithEmailAndPassword,signOut} from 'firebase/auth'
import {connectFunctionsEmulator,getFunctions,httpsCallable} from 'firebase/functions'
import {connectFirestoreEmulator,getFirestore,doc,getDocFromServer,setDoc,updateDoc,getDocsFromServer,collection} from 'firebase/firestore'

const projectId='demo-star-enterprise'
const apps=[]
async function client(uid) {
  const app=initializeApp({projectId,apiKey:'local-only'},uid)
  apps.push(app)
  const db=getFirestore(app), auth=getAuth(app), api=getFunctions(app)
  connectFirestoreEmulator(db,'127.0.0.1',8080)
  connectAuthEmulator(auth,'http://127.0.0.1:9099',{disableWarnings:true})
  connectFunctionsEmulator(api,'127.0.0.1',5001)
  if(uid!=='guest') {
    const result=await signInWithEmailAndPassword(auth,uid+'@example.test','Demo-only-937!')
    assert.equal(result.user.uid,uid)
  }
  return {db,auth,read:async path=>(await getDocFromServer(doc(db,path))).data(),
    manage:httpsCallable(api,'manageWorker'),check:httpsCallable(api,'checkAccess')}
}
const denied=p=>assert.rejects(p,{code:'permission-denied'})
const blocked=p=>assert.rejects(p,{code:/^functions\/(permission-denied|unauthenticated)$/})
try {
 const guest=await client('guest'), owner=await client('owner'), w=await client('worker1'), other=await client('worker2')
 await denied(guest.read('products/rice'))
 await blocked(guest.check())
 assert.equal((await owner.read('users/owner')).role,'owner')
 assert.equal((await w.read('users/worker1')).role,'worker')
 assert.equal((await w.check()).data.uid,'worker1')
 assert.equal((await w.read('products/rice')).sku,'R1')
 for(const key of ['financialAccounts/USD_CASH','productFinancials/rice','saleFinancials/private','creditors/private','users/owner','stockPurchases/private','expenses/private','auditLogs/private']){
   assert.ok(await owner.read(key))
   await denied(w.read(key))
 }
 for(const key of ['sales','approvalRequests']){
   assert.equal((await other.read(key+'/worker2')).actorUid,'worker2')
   await denied(w.read(key+'/worker2'))
   await denied(getDocsFromServer(collection(w.db,key)))
 }
 for(const c of [guest,w,owner])await denied(updateDoc(doc(c.db,'products/rice'),{quantityMilli:10}))
 await denied(setDoc(doc(w.db,'users/fake'),{role:'owner'}))
 await denied(updateDoc(doc(w.db,'users/worker1'),{role:'owner'}))
 console.log('PASS Auth, Rules, scoped data, confidential reads and direct writes')
 const requestId=randomUUID()
 const create={action:'create',name:'Test Worker',email:requestId+'@example.test',phone:'',requestId}
 await blocked(w.manage(create))
 const {uid}=(await owner.manage(create)).data
 assert.ok(uid)
 assert.equal((await owner.manage(create)).data.uid,uid)
 const profile=await owner.read('users/'+uid)
 assert.equal(profile.role,'worker')
 assert.equal(profile.email,create.email)
 assert.equal(profile.active,true)
 process.env.FIREBASE_AUTH_EMULATOR_HOST='127.0.0.1:9099'
 const backend=createRequire(new URL('../functions/package.json',import.meta.url))
 const admin=backend('firebase-admin/app')
 const server=admin.initializeApp({projectId})
 const identity=await backend('firebase-admin/auth').getAuth(server).getUser(uid)
 assert.equal(identity.email,create.email)
 await admin.deleteApp(server)
 await owner.manage({action:'update',uid,name:'Edited Worker',phone:'',requestId:randomUUID()})
 assert.equal((await owner.read('users/'+uid)).name,'Edited Worker')
 console.log('PASS owner provisioning, Auth identity, edit and replay')
 const status=active=>owner.manage({action:'status',uid:'worker1',active,requestId:randomUUID()})
 await status(false)
 try {
   await blocked(w.check())
   await denied(w.read('products/rice'))
   await blocked(w.manage(create))
 } finally {await status(true)}
 await signOut(owner.auth)
 await denied(owner.read('users/worker1'))
 await blocked(owner.check())
 console.log('PASS suspension, reactivation and logout')
} finally {await Promise.all(apps.map(a=>deleteApp(a)))}
