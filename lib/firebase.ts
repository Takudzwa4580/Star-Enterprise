'use client'

import { getApp, getApps, initializeApp } from 'firebase/app'
import { connectAuthEmulator, getAuth, inMemoryPersistence, setPersistence } from 'firebase/auth'
import { connectFirestoreEmulator, getFirestore } from 'firebase/firestore'
import { connectFunctionsEmulator, getFunctions } from 'firebase/functions'

const local = process.env.NEXT_PUBLIC_USE_EMULATORS === 'true'
const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID
if (local && projectId !== 'demo-star-enterprise') throw new Error('Expected demo project')
const fresh = !getApps().length
const app = fresh ? initializeApp({
  projectId: projectId || 'demo-unconfigured',
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY || 'unconfigured',
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
}) : getApp()
export const auth = getAuth(app)
export const db = getFirestore(app)
export const functions = getFunctions(app)
if (fresh && typeof window !== 'undefined') {
  if (local || !projectId) {
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', {disableWarnings:true})
    connectFirestoreEmulator(db, '127.0.0.1', 8080)
    connectFunctionsEmulator(functions, '127.0.0.1', 5001)
  }
  void setPersistence(auth, inMemoryPersistence)
}
