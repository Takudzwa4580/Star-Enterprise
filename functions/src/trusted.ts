import { createHash } from 'node:crypto';
import { db } from './firebase';
import { type Transaction } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';

export const scope = { businessId: 'star', branchId: 'main' } as const;
type Obj = Record<string, unknown>;

export function err(
  code: 'permission-denied' | 'invalid-argument' | 'already-exists' | 'failed-precondition',
  message: string,
): never {
  throw new HttpsError(code, message);
}

export function object(value: unknown): Obj {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    err('invalid-argument', 'Expected an object');
  return value as Obj;
}

export function fields(value: unknown, allowed?: string[]): Obj {
  const data = object(value);
  if (allowed && Object.keys(data).some((key) => !allowed.includes(key)))
    err('invalid-argument', 'Unexpected field');
  return data;
}

export function int(v: unknown, min = 0): number {
  if (!Number.isSafeInteger(v) || Number(v) < min) err('invalid-argument', 'Invalid amount or quantity');
  return Number(v);
}

export function str(v: unknown, max = 120): string {
  if (typeof v !== 'string' || !v.trim() || v.length > max || /\p{Cc}/u.test(v))
    err('invalid-argument', 'Invalid text');
  return v.trim();
}

export function documentId(value: unknown) {
  const id = str(value, 128);
  if (id !== value || id.includes('/') || id === '.' || id === '..' || /^__.*__$/.test(id)) {
    err('invalid-argument', 'Invalid document ID');
  }
  return id;
}

export function hash(x: unknown) {
  return createHash('sha256').update(JSON.stringify(x)).digest('hex');
}

export function scoped(x: Obj | undefined) {
  return x?.businessId === scope.businessId && x.branchId === scope.branchId;
}

export async function authorize(uid: string, tx?: Transaction, owner = false) {
  const ref = db.collection('users').doc(uid);
  const x = (await (tx ? tx.get(ref) : ref.get())).data();
  if (
    !x ||
    x.uid !== uid ||
    !scoped(x) ||
    x.active !== true ||
    (x.role !== 'owner' && (owner || x.role !== 'worker'))
  ) {
    err('permission-denied', 'Active membership required');
  }
  return x;
}
