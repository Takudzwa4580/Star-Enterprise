import { randomBytes, createHash } from 'node:crypto';
import { db } from './firebase';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, type Transaction } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import type { Scope, UserProfile } from './contracts';
export { manageProduct } from './products';
export { submitProductRequest, reviewApproval, markNotificationRead } from './approvals';

const auth = getAuth();
const users = db.collection('users');
const scope: Scope = { businessId: 'star', branchId: 'main' };

function deny(): never {
  throw new HttpsError('permission-denied', 'Active workspace membership required.');
}

function identity(uid?: string) {
  if (!uid) throw new HttpsError('unauthenticated', 'Sign in first.');
  return uid;
}

function inScope(data: FirebaseFirestore.DocumentData | undefined, uid: string) {
  return data && data.uid === uid && data.businessId === scope.businessId &&
    data.branchId === scope.branchId;
}

async function member(uid: string, tx?: Transaction) {
  const ref = users.doc(uid);
  const data = (await (tx ? tx.get(ref) : ref.get())).data();
  if (!data || !inScope(data, uid) || data.active !== true ||
      (data.role !== 'worker' && data.role !== 'owner')) deny();
  return data;
}

export const checkAccess = onCall(async request => {
  const uid = identity(request.auth?.uid);
  await member(uid);
  return { uid };
});

function invalid(): never {
  throw new HttpsError('invalid-argument', 'Invalid worker details.');
}

function text(value: unknown, limit: number) {
  if (typeof value !== 'string' || !value.trim() || value.length > limit || /\p{Cc}/u.test(value)) invalid();
  return value.trim();
}

function parse(data: Record<string, unknown>) {
  const { action } = data;
  const uid = action === 'create' ? '' : text(data.uid, 128);
  if (uid.includes('/') || uid === '.' || uid === '..') invalid();
  if (action === 'status' && typeof data.active === 'boolean') {
    return { action, uid, active: data.active } as const;
  }
  const name = text(data.name, 100);
  const phone = data.phone == null || data.phone === '' ? '' : text(data.phone, 32);
  if (action === 'update') return { action, uid, name, phone } as const;
  if (action !== 'create') invalid();
  const email = text(data.email, 254).toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) invalid();
  return { action, name, phone, email } as const;
}

function digest(value: unknown) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

// Never adopt a pre-existing identity by email. Only a server-reserved random
// UID can resume an interrupted creation. An Auth user alone has no privileges.
async function provision(uid: string, email: string, name: string) {
  try {
    await auth.createUser({ uid, email, displayName: name, password: randomBytes(32).toString('base64url') });
  } catch (error) {
    const code = (error as { code?: string }).code;
    if (code === 'auth/invalid-email') invalid();
    if (code !== 'auth/uid-already-exists' && code !== 'auth/email-already-exists') {
      throw new HttpsError('unavailable', 'Account creation unavailable. Retry the same request.');
    }
    const existing = await auth.getUser(uid).catch(() => null);
    if (existing?.email !== email) throw new HttpsError('already-exists', 'Email already registered.');
  }
}

// Firestore membership is authoritative, even for issued tokens. Mirror the
// current state to Auth and recheck for concurrent activation/suspension.
async function syncStatus(uid: string) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const profile = (await users.doc(uid).get()).data();
    if (!profile || !inScope(profile, uid) || profile.role !== 'worker') deny();
    await auth.updateUser(uid, { disabled: profile.active !== true });
    if ((await users.doc(uid).get()).get('active') === profile.active) return;
  }
  throw new HttpsError('aborted', 'Worker status changed. Retry the same request.');
}

export const manageWorker = onCall(async request => {
  const actorUid = identity(request.auth?.uid);
  if ((await member(actorUid)).role !== 'owner') deny();
  if (!request.data || typeof request.data !== 'object') invalid();
  const requestId = text(request.data.requestId, 128);
  const command = parse(request.data);
  const fingerprint = digest(command);
  const key = digest(['manageWorker', actorUid, requestId]);
  const audit = db.collection('auditLogs').doc(key);
  const pending = db.collection('workerProvisioning').doc(key);

  async function replay(tx: Transaction) {
    if ((await member(actorUid, tx)).role !== 'owner') deny();
    const prior = (await tx.get(audit)).data();
    if (prior && prior.fingerprint !== fingerprint) {
      throw new HttpsError('already-exists', 'Request identifier reused.');
    }
    return prior?.uid as string | undefined;
  }

  if (command.action === 'create') {
    const reservation = await db.runTransaction(async tx => {
      const done = await replay(tx);
      if (done) return { uid: done, done: true };
      const prior = (await tx.get(pending)).data();
      if (prior && prior.fingerprint !== fingerprint) {
        throw new HttpsError('already-exists', 'Request identifier reused.');
      }
      const uid: string = prior?.uid ?? users.doc().id;
      if (!prior) tx.create(pending, { ...scope, actorUid, uid, fingerprint, createdAt: FieldValue.serverTimestamp() });
      return { uid, done: false };
    });
    if (reservation.done) return { uid: reservation.uid };
    await provision(reservation.uid, command.email, command.name);
  }

  const uid = await db.runTransaction(async tx => {
    const done = await replay(tx);
    if (done) return done;
    const at = FieldValue.serverTimestamp();
    let target: string;
    if (command.action === 'create') {
      const reservation = (await tx.get(pending)).data();
      if (!reservation || reservation.fingerprint !== fingerprint) deny();
      target = reservation.uid;
      const profile: UserProfile = {
        ...scope, uid: target, role: 'worker', active: true,
        email: command.email, name: command.name, phone: command.phone,
      };
      tx.create(users.doc(target), { ...profile, createdAt: at, createdBy: actorUid });
      tx.delete(pending);
    } else {
      target = command.uid;
      const ref = users.doc(target);
      const worker = (await tx.get(ref)).data();
      if (!worker || !inScope(worker, target) || worker.role !== 'worker') deny();
      const fields = command.action === 'status'
        ? { active: command.active }
        : { name: command.name, phone: command.phone };
      tx.update(ref, { ...fields, updatedAt: at, updatedBy: actorUid });
    }
    tx.create(audit, {
      ...scope, actorUid, uid: target, fingerprint, action: 'worker.' + command.action, createdAt: at,
      ...(command.action === 'status' ? { active: command.active } : {}),
    });
    return target;
  });
  if (command.action === 'status') await syncStatus(uid);
  return { uid };
});
export { manageFinance } from './finance';
export { completeSale, getCheckoutRate } from './sales';
export { recordExpense, manageCreditor, updateSettings, getReport } from './operations';
