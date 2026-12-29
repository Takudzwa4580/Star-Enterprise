import { FieldValue, type Transaction } from 'firebase-admin/firestore';
import { onCall } from 'firebase-functions/v2/https';
import { db } from './firebase';
import { authorize, documentId, err, hash, int, object, scope, scoped, str } from './trusted';
import type { Money } from './contracts';

const names = { USD_CASH: 'USD Cash', USD_ONLINE: 'USD Online' } as const;
type Account = keyof typeof names;
type Data = Record<string, unknown>;
type Classification =
  | 'OPENING_BALANCE'
  | 'POS_SALE'
  | 'INVENTORY_PURCHASE'
  | 'OPERATING_EXPENSE'
  | 'CREDITOR_REPAYMENT'
  | 'INTERNAL_TRANSFER';
const time = () => FieldValue.serverTimestamp();
export function account(value: unknown): Account {
  if (value !== 'USD_CASH' && value !== 'USD_ONLINE')
    err('invalid-argument', 'Select USD Cash or USD Online');
  return value;
}
const accountRef = (id: Account) => db.collection('financialAccounts').doc(id);
const rateRef = db.doc('exchangeRates/current');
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

export function settlementInput(data: Data, status: unknown) {
  if (status === 'paid') {
    if (data.creditorId !== undefined || data.creditorName !== undefined || data.dueDate !== undefined)
      err('invalid-argument', 'Unexpected credit terms');
    return { paymentStatus: status, accountId: account(data.accountId) } as const;
  }
  if (status !== 'unpaid' || data.accountId !== undefined) err('invalid-argument', 'Invalid credit purchase');
  const dueDate = data.dueDate == null ? null : calendarDate(data.dueDate, 'Invalid due date');
  if (dueDate && typeof data.purchaseDate === 'string' && dueDate < data.purchaseDate)
    err('invalid-argument', 'Due date precedes purchase');
  return {
    paymentStatus: status,
    creditorId: documentId(data.creditorId),
    creditorName: str(data.creditorName),
    dueDate,
  } as const;
}

function rateMicros(value: unknown) {
  if (typeof value !== 'string' || !/^\d{1,9}(\.\d{1,6})?$/.test(value))
    err('invalid-argument', 'Enter a positive ZiG per USD rate with up to six decimal places');
  const [whole, fraction = ''] = value.split('.');
  const rate = BigInt(whole + fraction.padEnd(6, '0'));
  if (rate <= 0n) err('invalid-argument', 'Rate must be positive');
  return rate;
}
export async function convert(tx: Transaction, amount: Money, version?: string) {
  int(amount.minor, 1);
  if (amount.currency === 'USD') {
    if (version) err('invalid-argument', 'USD needs no rate');
    return { usdMinor: amount.minor, rate: null };
  }
  if (amount.currency !== 'ZiG') err('invalid-argument', 'Unsupported currency');
  const rate = await readRate(tx, version);
  return { usdMinor: int(exchange(amount.minor, rate, 'USD'), 1), rate };
}

export async function readRate(tx: Transaction, version?: string) {
  const rate = (await tx.get(version ? db.collection('exchangeRates').doc(version) : rateRef)).data();
  if (
    !rate ||
    !scoped(rate) ||
    typeof rate.version !== 'string' ||
    !rate.version ||
    !rate.createdAt ||
    (version && rate.version !== version)
  )
    err('failed-precondition', 'Configure a valid ZiG rate first');
  rateMicros(rate.zigPerUsd);
  return { zigPerUsd: rate.zigPerUsd as string, version: rate.version, configuredAt: rate.createdAt };
}

export function exchange(minor: number, rate: { zigPerUsd: string }, to: 'USD' | 'ZiG') {
  const scaled = rateMicros(rate.zigPerUsd);
  const [multiplier, divisor] = to === 'USD' ? [1000000n, scaled] : [scaled, 1000000n];
  return int(Number((BigInt(int(minor)) * multiplier + divisor / 2n) / divisor));
}

async function balance(tx: Transaction, id: Account, opening = false) {
  const data = (await tx.get(accountRef(id))).data();
  if (!data || !scoped(data) || data.accountId !== id || data.baseCurrency !== 'USD')
    err('failed-precondition', 'Initialize accounts first');
  if (opening ? data.opened !== false || data.balanceMinor !== 0 : data.opened !== true)
    err('failed-precondition', opening ? 'Opening already posted' : 'Configure opening balance first');
  return int(data.balanceMinor);
}

function post(
  tx: Transaction,
  id: Account,
  before: number,
  direction: 'CREDIT' | 'DEBIT',
  type: Classification,
  amount: Money,
  fx: Awaited<ReturnType<typeof convert>>,
  actorUid: string,
  referenceId: string,
) {
  const after = BigInt(before) + (direction === 'CREDIT' ? 1n : -1n) * BigInt(fx.usdMinor);
  if (after < 0n) err('failed-precondition', 'Insufficient account funds');
  const balanceMinor = int(Number(after));
  const transactionId = hash([type, referenceId, id]);
  const opening = type === 'OPENING_BALANCE';
  tx.update(accountRef(id), {
    balanceMinor,
    updatedAt: time(),
    ...(opening ? { opened: true, openingMinor: balanceMinor } : {}),
  });
  tx.create(db.collection('financialTransactions').doc(transactionId), {
    ...scope,
    transactionId,
    accountId: id,
    direction,
    type,
    amount,
    ...fx,
    actorUid,
    referenceId,
    idempotencyRef: referenceId,
    status: 'POSTED',
    balanceBeforeMinor: before,
    balanceAfterMinor: balanceMinor,
    ...(type === 'INVENTORY_PURCHASE' ? { purchaseId: referenceId } : {}),
    createdAt: time(),
  });
  return transactionId;
}

// This is the final read in the sale transaction. No balance is exposed to the cashier.
export async function creditSale(
  tx: Transaction,
  id: Account,
  amount: Money,
  fx: Awaited<ReturnType<typeof convert>>,
  uid: string,
  saleId: string,
) {
  const before = await balance(tx, id);
  return post(tx, id, before, 'CREDIT', 'POS_SALE', amount, fx, uid, saleId);
}

// Final read in an expense or repayment transaction.
export async function debit(
  tx: Transaction,
  id: Account,
  type: 'OPERATING_EXPENSE' | 'CREDITOR_REPAYMENT',
  amount: Money,
  fx: Awaited<ReturnType<typeof convert>>,
  uid: string,
  referenceId: string,
) {
  const before = await balance(tx, id);
  return post(tx, id, before, 'DEBIT', type, amount, fx, uid, referenceId);
}

export async function settle(
  tx: Transaction,
  purchaseId: string,
  amount: Money,
  terms: ReturnType<typeof settlementInput>,
  actorUid: string,
  version?: string,
) {
  const fx = await convert(tx, amount, version);
  if (terms.paymentStatus === 'paid') {
    const before = await balance(tx, terms.accountId);
    const transactionId = post(
      tx,
      terms.accountId,
      before,
      'DEBIT',
      'INVENTORY_PURCHASE',
      amount,
      fx,
      actorUid,
      purchaseId,
    );
    return { ...fx, transactionId, accountId: terms.accountId, settlementStatus: 'POSTED' };
  }
  const obligationId = hash(['purchase', purchaseId]);
  tx.create(db.collection('creditors').doc(obligationId), {
    ...scope,
    ...terms,
    ...fx,
    amount,
    outstanding: amount,
    obligationId,
    purchaseId,
    type: 'INVENTORY_PAYABLE',
    status: 'OPEN',
    actorUid,
    createdAt: time(),
  });
  return { ...fx, obligationId, settlementStatus: 'CREDIT' };
}

async function resolve(tx: Transaction, data: Data, uid: string) {
  const purchaseId = documentId(data.purchaseId);
  const ref = db.collection('stockPurchases').doc(purchaseId);
  const purchase = (await tx.get(ref)).data();
  if (
    !purchase ||
    !scoped(purchase) ||
    purchase.id !== purchaseId ||
    purchase.settlementStatus ||
    !['paid', 'unpaid'].includes(purchase.paymentStatus)
  )
    err('failed-precondition', 'Purchase is not unresolved');
  const paid = purchase.paymentStatus === 'paid';
  const blocked = await tx.get(
    db.collection(paid ? 'financialTransactions' : 'creditors').where('purchaseId', '==', purchaseId),
  );
  const other = await tx.get(
    db.collection(paid ? 'creditors' : 'financialTransactions').where('purchaseId', '==', purchaseId),
  );
  const old = blocked.docs[0]?.data();
  if (
    !other.empty ||
    blocked.size !== 1 ||
    !old ||
    old.type !== (paid ? 'INVENTORY_PURCHASE' : 'INVENTORY_PAYABLE') ||
    !scoped(old) ||
    old.status !== (paid ? 'BLOCKED_UNCONFIGURED_ACCOUNT' : 'BLOCKED_UNIDENTIFIED_CREDITOR') ||
    old.amount?.minor !== purchase.totalMinor ||
    old.amount?.currency !== purchase.currency
  )
    err('failed-precondition', 'Missing or conflicting blocked evidence');
  const terms = settlementInput({ ...data, purchaseDate: purchase.purchaseDate }, purchase.paymentStatus);
  const version = data.rateVersion === undefined ? undefined : documentId(data.rateVersion);
  if (purchase.currency === 'ZiG' && !version) err('invalid-argument', 'Select a historical rate version');
  const result = await settle(
    tx,
    purchaseId,
    { currency: purchase.currency, minor: purchase.totalMinor },
    terms,
    uid,
    version,
  );
  tx.update(ref, { ...result, blockedRecordId: blocked.docs[0].id, resolvedByUid: uid, resolvedAt: time() });
  return { purchaseId, ...result };
}

export const manageFinance = onCall(async (req) => {
  const uid = req.auth?.uid;
  if (!uid) err('permission-denied', 'Sign in required');
  const data = object(req.data);
  const key = hash(['finance', uid, str(data.requestId)]);
  const audit = db.collection('auditLogs').doc(key);
  const fingerprint = hash(data);
  return db.runTransaction(async (tx) => {
    await authorize(uid, tx, true);
    const prior = (await tx.get(audit)).data();
    if (prior) {
      if (!scoped(prior) || prior.actorUid !== uid) err('permission-denied', 'Invalid operation scope');
      if (prior.fingerprint !== fingerprint) err('already-exists', 'Request identifier reused');
      return prior.result;
    }
    const action = data.action;
    function record(result: Data) {
      tx.create(audit, {
        ...scope,
        actorUid: uid,
        action: 'finance.' + action,
        fingerprint,
        result,
        createdAt: time(),
      });
      return result;
    }
    const allowed: Record<string, string[]> = {
      initialize: [],
      open: ['accountId', 'usdMinor'],
      transfer: ['accountId', 'destinationId', 'usdMinor'],
      setRate: ['zigPerUsd'],
      resolve: ['purchaseId', 'accountId', 'creditorId', 'creditorName', 'dueDate', 'rateVersion'],
    };
    if (
      typeof action !== 'string' ||
      !Object.hasOwn(allowed, action) ||
      Object.keys(data).some((k) => !['action', 'requestId', ...allowed[action]].includes(k))
    )
      err('invalid-argument', 'Invalid financial command');
    if (action === 'initialize') {
      const ids = Object.keys(names) as Account[];
      const snapshots = await tx.getAll(...ids.map(accountRef));
      snapshots.forEach((snap, i) => {
        const id = ids[i];
        if (!snap.exists)
          tx.create(snap.ref, {
            ...scope,
            accountId: id,
            name: names[id],
            baseCurrency: 'USD',
            openingMinor: 0,
            balanceMinor: 0,
            opened: false,
            createdAt: time(),
            updatedAt: time(),
          });
        else if (!scoped(snap.data()) || snap.get('accountId') !== id)
          err('failed-precondition', 'Conflicting account');
      });
      return record({ accounts: ids });
    }
    if (action === 'setRate') {
      rateMicros(data.zigPerUsd);
      const current = (await tx.get(rateRef)).data();
      if (current && !scoped(current)) err('failed-precondition', 'Conflicting exchange rate scope');
      const rate = { ...scope, zigPerUsd: data.zigPerUsd, version: key, actorUid: uid, createdAt: time() };
      tx.create(db.collection('exchangeRates').doc(key), rate);
      tx.set(rateRef, rate);
      return record({ version: key });
    }
    if (action === 'resolve') return record(await resolve(tx, data, uid));
    if (action !== 'open' && action !== 'transfer') err('invalid-argument', 'Unknown financial operation');
    const id = account(data.accountId);
    const minor = int(data.usdMinor, action === 'open' ? 0 : 1);
    const amount = { currency: 'USD', minor },
      fx = { usdMinor: minor, rate: null };
    const before = await balance(tx, id, action === 'open');
    if (action === 'open') {
      return record({
        transactionId: post(tx, id, before, 'CREDIT', 'OPENING_BALANCE', amount, fx, uid, key),
      });
    }
    const destination = account(data.destinationId);
    if (destination === id) err('invalid-argument', 'Select a different destination');
    const other = await balance(tx, destination);
    post(tx, id, before, 'DEBIT', 'INTERNAL_TRANSFER', amount, fx, uid, key);
    post(tx, destination, other, 'CREDIT', 'INTERNAL_TRANSFER', amount, fx, uid, key);
    return record({ transferId: key });
  });
});
