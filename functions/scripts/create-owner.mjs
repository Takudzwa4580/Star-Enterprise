// Creates the one Business Owner in a live project. Run once by a trusted operator:
//   GOOGLE_APPLICATION_CREDENTIALS=key.json node functions/scripts/create-owner.mjs <project> <email> "<name>"
// No password is chosen or printed: the owner sets one through the reset email.
import { randomBytes } from 'node:crypto';
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';

const [projectId, rawEmail, name] = process.argv.slice(2);
const email = rawEmail?.trim().toLowerCase();
if (!projectId || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email ?? '') || !name?.trim())
  throw new Error('Usage: create-owner.mjs <project> <email> "<name>"');
initializeApp({ projectId });
const auth = getAuth(),
  db = getFirestore(),
  scope = { businessId: 'star', branchId: 'main' };
const owners = db.collection('users').where('role', '==', 'owner').limit(1);
if (!(await owners.get()).empty) throw new Error('An owner already exists. Nothing changed.');
// Fails if the email is already registered. An existing login is never adopted.
const { uid } = await auth.createUser({ email, displayName: name.trim(), password: randomBytes(32).toString('base64url') });
try {
  await db.runTransaction(async (tx) => {
    if (!(await tx.get(owners)).empty) throw new Error('An owner already exists.');
    const createdAt = FieldValue.serverTimestamp();
    tx.create(db.doc('users/' + uid), { ...scope, uid, email, name: name.trim(), phone: '', role: 'owner', active: true, createdAt });
    tx.create(db.collection('auditLogs').doc(), { ...scope, actorUid: 'operator', uid, action: 'owner.bootstrap', createdAt });
  });
} catch (error) {
  await auth.deleteUser(uid);
  throw error;
}
await db.terminate();
console.log('Owner created: ' + email + '. Use "Forgot password?" on the sign-in page to set the password.');
