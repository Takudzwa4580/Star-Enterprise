// Shared helpers for commands that run in the browser as Firestore transactions.
// These checks give clear messages. firestore.rules is what enforces security.
import type { Auth } from 'firebase/auth';
import {
  doc,
  runTransaction,
  serverTimestamp,
  type DocumentData,
  type DocumentReference,
  type Firestore,
  type Transaction,
} from 'firebase/firestore';

export type Data = Record<string, unknown>;
export interface Context {
  db: Firestore;
  auth: Auth;
  /** Creates a login without signing the current user out. Returns its UID. */
  createLogin: (email: string, name: string) => Promise<string>;
}
type Code = 'permission-denied' | 'invalid-argument' | 'already-exists' | 'failed-precondition' | 'unavailable';
export class AppError extends Error {
  constructor(
    public code: Code,
    message: string,
  ) {
    super(message);
    this.name = 'AppError';
  }
}
export function err(code: Code, message: string): never {
  throw new AppError(code, message);
}

export const scope = { businessId: 'star', branchId: 'main' } as const;
export const time = () => serverTimestamp();
export const scoped = (x: DocumentData | undefined) =>
  x?.businessId === scope.businessId && x.branchId === scope.branchId;

export function object(value: unknown): Data {
  if (!value || typeof value !== 'object' || Array.isArray(value)) err('invalid-argument', 'Expected an object');
  return value as Data;
}
export function fields(value: unknown, allowed?: string[]): Data {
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
export const optional = (value: unknown, max = 500) =>
  value === undefined || value === null || value === '' ? '' : str(value, max);
export function documentId(value: unknown) {
  const id = str(value, 128);
  if (id !== value || id.includes('/') || id === '.' || id === '..' || /^__.*__$/.test(id))
    err('invalid-argument', 'Invalid document ID');
  return id;
}
export function currency(value: unknown): 'USD' | 'ZiG' {
  if (value !== 'USD' && value !== 'ZiG') err('invalid-argument', 'Select USD or ZiG.');
  return value;
}
export function calendarDate(value: unknown, message: string) {
  const date = str(value, 10);
  if (
    !/^\d{4}-\d\d-\d\d$/.test(date) ||
    !Number.isFinite(Date.parse(date)) ||
    new Date(date).toISOString().slice(0, 10) !== date
  )
    err('invalid-argument', message);
  return date;
}
// Zimbabwe keeps UTC+2 all year, so business days need no timezone database.
export const businessDay = (millis: number) => new Date(millis + 2 * 3600_000).toISOString().slice(0, 10);

export async function digest(value: unknown) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(value)));
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('');
}

const denied = (failure: unknown) =>
  failure instanceof Error &&
  failure.name === 'FirebaseError' &&
  (failure as { code?: string }).code === 'permission-denied';

/** Reads a document, treating one outside this workspace as missing. */
export async function read(tx: Transaction, ref: DocumentReference): Promise<DocumentData | undefined> {
  try {
    return (await tx.get(ref)).data();
  } catch (failure) {
    if (denied(failure)) return undefined;
    throw failure;
  }
}

/**
 * Runs a transaction. When someone else changes a record first, the rules may refuse
 * the now outdated write instead of reporting a conflict, so read afresh and retry.
 */
export async function transact<T>(ctx: Context, run: (tx: Transaction) => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await runTransaction(ctx.db, run);
    } catch (failure) {
      if (attempt === 4 || !denied(failure)) throw failure;
      await new Promise((resolve) => setTimeout(resolve, attempt * 50 + Math.random() * 100));
    }
  }
}

export function signedIn(ctx: Context) {
  const uid = ctx.auth.currentUser?.uid;
  if (!uid) err('permission-denied', 'Sign in required.');
  return uid;
}
export async function authorize(ctx: Context, tx: Transaction, owner = false) {
  const uid = signedIn(ctx);
  const x = await read(tx, doc(ctx.db, 'users', uid));
  if (
    !x ||
    x.uid !== uid ||
    !scoped(x) ||
    x.active !== true ||
    (x.role !== 'owner' && (owner || x.role !== 'worker'))
  )
    err('permission-denied', 'Active membership required');
  return { ...x, uid } as DocumentData & { uid: string };
}

/** Owner commands are replay-safe: the audit entry commits together with the effects. */
export async function ownerCommand(
  ctx: Context,
  name: string,
  input: unknown,
  run: (tx: Transaction, data: Data, uid: string, key: string) => Promise<Data>,
) {
  const uid = signedIn(ctx);
  await transact(ctx, (tx) => authorize(ctx, tx, true));
  const { requestId, ...data } = fields(input);
  const key = await digest([name, uid, str(requestId)]);
  const fingerprint = await digest(data);
  const audit = doc(ctx.db, 'auditLogs', key);
  return transact(ctx, async (tx) => {
    await authorize(ctx, tx, true);
    const prior = (await tx.get(audit)).data();
    if (prior) {
      if (!scoped(prior) || prior.actorUid !== uid) err('permission-denied', 'Invalid operation scope');
      if (prior.fingerprint !== fingerprint) err('already-exists', 'Request identifier reused');
      return prior.result as Data;
    }
    const result = await run(tx, data, uid, key);
    const action = typeof data.action === 'string' ? name + '.' + data.action : name;
    tx.set(audit, { ...scope, actorUid: uid, action, fingerprint, result, createdAt: time() });
    return result;
  });
}
