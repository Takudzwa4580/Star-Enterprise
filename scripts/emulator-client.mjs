import assert from 'node:assert/strict'
import {after} from 'node:test'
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
export const db = backend('firebase-admin/firestore').getFirestore(server)
const apps = []
after(async () => {
  await Promise.all(apps.map(app => deleteApp(app)))
  await db.terminate()
  await admin.deleteApp(server)
})

export async function client(uid) {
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
  return {
    store,
    call: async (name,data) => (await httpsCallable(api,name)(data)).data,
    read: async path => (await getDocFromServer(doc(store, path))).data(),
    write: path => updateDoc(doc(store, path), {quantityMilli:1}),
  }
}

export const rows = async (name, field, value) =>
  (await db.collection(name).where(field,'==',value).get()).docs.map(d => ({...d.data(),id:d.id}))
export const denied = promise => assert.rejects(promise, {code:'permission-denied'})
