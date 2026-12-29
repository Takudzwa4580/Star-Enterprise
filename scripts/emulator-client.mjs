import assert from 'node:assert/strict'
import {after} from 'node:test'
import {build} from 'esbuild'
import * as admin from 'firebase-admin/app'
import {getAuth as adminAuth} from 'firebase-admin/auth'
import {getFirestore as adminFirestore} from 'firebase-admin/firestore'
import {initializeApp, deleteApp} from 'firebase/app'
import {getAuth, connectAuthEmulator, createUserWithEmailAndPassword, signInWithEmailAndPassword} from 'firebase/auth'
import {getFirestore, connectFirestoreEmulator, doc, getDocFromServer, setLogLevel, updateDoc} from 'firebase/firestore'

const projectId = 'demo-star-enterprise'
assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:8080')
assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, '127.0.0.1:9099')
setLogLevel('silent') // Refused writes are expected here.

// Run the same commands the app ships, through real clients and the real rules.
const outfile = new URL('../node_modules/.cache/star-backend-' + process.pid + '.mjs', import.meta.url)
await build({
  entryPoints: [new URL('../lib/backend/index.ts', import.meta.url).pathname],
  outfile: outfile.pathname, bundle: true, format: 'esm', packages: 'external', logLevel: 'error',
})
const {call} = await import(outfile.href)

const server = admin.initializeApp({projectId})
export const db = adminFirestore(server)
export const identities = adminAuth(server)
const apps = []
export async function close() {
  await Promise.all(apps.map(app => deleteApp(app)))
  await db.terminate()
  await admin.deleteApp(server)
}
after(close)

export async function client(uid) {
  const app = initializeApp({projectId, apiKey: 'local-only'}, uid)
  apps.push(app)
  const auth = getAuth(app)
  const store = getFirestore(app)
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', {disableWarnings:true})
  connectFirestoreEmulator(store, '127.0.0.1', 8080)
  if (uid !== 'guest') {
    await signInWithEmailAndPassword(auth, uid+'@example.test', 'Demo-only-937!')
  }
  const createLogin = async (email) => {
    const separate = initializeApp({projectId, apiKey: 'local-only'}, crypto.randomUUID())
    apps.push(separate)
    const target = getAuth(separate)
    connectAuthEmulator(target, 'http://127.0.0.1:9099', {disableWarnings:true})
    return (await createUserWithEmailAndPassword(target, email, crypto.randomUUID())).user.uid
  }
  const context = {auth, db: store, createLogin}
  return {
    auth, store,
    call: (name,data) => call(context,name,data),
    read: async path => (await getDocFromServer(doc(store, path))).data(),
    write: path => updateDoc(doc(store, path), {quantityMilli:1}),
  }
}

export const rows = async (name, field, value) =>
  (await db.collection(name).where(field,'==',value).get()).docs.map(d => ({...d.data(),id:d.id}))
export const denied = promise => assert.rejects(promise, {code:'permission-denied'})
