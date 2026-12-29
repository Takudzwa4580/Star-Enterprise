'use client'

import { deleteApp, getApp, getApps, initializeApp, type FirebaseOptions } from 'firebase/app'
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth, inMemoryPersistence, setPersistence, updateProfile, type Auth } from 'firebase/auth'
import { connectFirestoreEmulator, getFirestore } from 'firebase/firestore'
import { AppError, call, type CommandName } from './backend'

const configured = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID
const local = process.env.NEXT_PUBLIC_USE_EMULATORS === 'true' || !configured
if (process.env.NEXT_PUBLIC_USE_EMULATORS === 'true' && configured !== 'demo-star-enterprise') throw new Error('Expected demo project')
const options: FirebaseOptions = {
  projectId: configured || 'demo-unconfigured',
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY || 'unconfigured',
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
}
const fresh = !getApps().length
const app = fresh ? initializeApp(options) : getApp()
export const auth = getAuth(app)
export const db = getFirestore(app)
function connect(target: Auth) {
  if (local) connectAuthEmulator(target, 'http://127.0.0.1:9099', { disableWarnings: true })
}
if (fresh && typeof window !== 'undefined') {
  connect(auth)
  if (local) connectFirestoreEmulator(db, '127.0.0.1', 8080)
  void setPersistence(auth, inMemoryPersistence)
}

// Registering a user signs them in, so use a separate app to keep the owner's session.
async function createLogin(email: string, name: string) {
  const separate = initializeApp(options, 'worker-' + crypto.randomUUID())
  try {
    const target = getAuth(separate)
    connect(target)
    await setPersistence(target, inMemoryPersistence)
    // Nobody learns this password. The worker chooses one from the reset email.
    const password = crypto.randomUUID() + crypto.randomUUID()
    const { user } = await createUserWithEmailAndPassword(target, email, password)
    await updateProfile(user, { displayName: name }).catch(() => undefined)
    return user.uid
  } catch (failure) {
    const code = (failure as { code?: string }).code
    if (code === 'auth/email-already-in-use') throw new AppError('already-exists', 'This email already has a login.')
    if (code === 'auth/invalid-email') throw new AppError('invalid-argument', 'Enter a valid email address.')
    throw failure
  } finally {
    await deleteApp(separate)
  }
}

const context = { auth, db, createLogin }
/** Runs a business command as the signed-in user. */
export const command = <T = unknown>(name: CommandName) => (data: unknown = {}) => call(context, name, data) as Promise<T>
