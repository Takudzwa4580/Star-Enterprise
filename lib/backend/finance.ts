import { doc, type DocumentReference, type Transaction, type Timestamp } from 'firebase/firestore';
import type { Money } from './contracts';
import {
  calendarDate, documentId, err, int, ownerCommand, read, scope, scoped, str, time, type Context, type Data,
} from './core';
import { exchange, rateMicros } from './money';

const names = { USD_CASH: 'USD Cash', USD_ONLINE: 'USD Online' } as const;
export type Account = keyof typeof names;
type Classification =
  | 'OPENING_BALANCE'
  | 'POS_SALE'
  | 'INVENTORY_PURCHASE'
  | 'OPERATING_EXPENSE'
  | 'CREDITOR_REPAYMENT'
  | 'INTERNAL_TRANSFER';
export type Rate = { zigPerUsd: string; version: string; configuredAt: Timestamp };
export type Fx = { usdMinor: number; rate: Rate | null };

export function account(value: unknown): Account {
  if (value !== 'USD_CASH' && value !== 'USD_ONLINE') err('invalid-argument', 'Select USD Cash or USD Online');
  return value;
}
const accountRef = (ctx: Context, id: Account) => doc(ctx.db, 'financialAccounts', id);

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

export async function readRate(ctx: Context, tx: Transaction): Promise<Rate> {
  const rate = await read(tx, doc(ctx.db, 'exchangeRates', 'current'));
  if (!rate || !scoped(rate) || typeof rate.version !== 'string' || !rate.version || !rate.createdAt)
    err('failed-precondition', 'Configure a valid ZiG rate first');
  rateMicros(rate.zigPerUsd);
  return { zigPerUsd: rate.zigPerUsd, version: rate.version, configuredAt: rate.createdAt };
}
export async function convert(ctx: Context, tx: Transaction, amount: Money): Promise<Fx> {
  int(amount.minor, 1);
  if (amount.currency === 'USD') return { usdMinor: amount.minor, rate: null };
  if (amount.currency !== 'ZiG') err('invalid-argument', 'Unsupported currency');
  const rate = await readRate(ctx, tx);
  return { usdMinor: int(exchange(amount.minor, rate.zigPerUsd, 'USD'), 1), rate };
}

export async function balance(ctx: Context, tx: Transaction, id: Account, opening = false) {
  const data = await read(tx, accountRef(ctx, id));
  if (!data || !scoped(data) || data.accountId !== id || data.baseCurrency !== 'USD')
    err('failed-precondition', 'Initialize accounts first');
  if (opening ? data.opened !== false || data.balanceMinor !== 0 : data.opened !== true)
    err('failed-precondition', opening ? 'Opening already posted' : 'Configure opening balance first');
  return int(data.balanceMinor);
}

/** Writes one ledger entry and the matching balance. Call after every read. */
export function post(
  ctx: Context,
  tx: Transaction,
  entry: {
    id: Account;
    before: number;
    direction: 'CREDIT' | 'DEBIT';
    type: Classification;
    amount: Money;
    fx: Fx;
    actorUid: string;
    referenceId: string;
    at?: Timestamp;
  },
) {
  const { id, before, direction, type, amount, fx, actorUid, referenceId, at } = entry;
  const after = BigInt(before) + (direction === 'CREDIT' ? 1n : -1n) * BigInt(fx.usdMinor);
  if (after < 0n) err('failed-precondition', 'Insufficient account funds');
  const balanceMinor = int(Number(after));
  const transactionId = [type, referenceId, id].join('_');
  tx.update(accountRef(ctx, id), {
    balanceMinor,
    updatedAt: time(),
    ...(type === 'OPENING_BALANCE' ? { opened: true, openingMinor: balanceMinor } : {}),
  });
  tx.set(doc(ctx.db, 'financialTransactions', transactionId), {
    ...scope,
    ...fx,
    transactionId,
    accountId: id,
    direction,
    type,
    amount,
    actorUid,
    referenceId,
    idempotencyRef: referenceId,
    status: 'POSTED',
    balanceBeforeMinor: before,
    balanceAfterMinor: balanceMinor,
    ...(type === 'INVENTORY_PURCHASE' ? { purchaseId: referenceId } : {}),
    createdAt: at ?? time(),
  });
  return transactionId;
}
export async function debit(
  ctx: Context,
  tx: Transaction,
  id: Account,
  type: 'OPERATING_EXPENSE' | 'CREDITOR_REPAYMENT' | 'INVENTORY_PURCHASE',
  amount: Money,
  fx: Fx,
  actorUid: string,
  referenceId: string,
) {
  const before = await balance(ctx, tx, id);
  return post(ctx, tx, { id, before, direction: 'DEBIT', type, amount, fx, actorUid, referenceId });
}

export async function settle(
  ctx: Context,
  tx: Transaction,
  purchaseId: string,
  amount: Money,
  terms: ReturnType<typeof settlementInput>,
  actorUid: string,
) {
  const fx = await convert(ctx, tx, amount);
  if (terms.paymentStatus === 'paid') {
    const { accountId } = terms;
    const transactionId = await debit(ctx, tx, accountId, 'INVENTORY_PURCHASE', amount, fx, actorUid, purchaseId);
    return { ...fx, transactionId, accountId, settlementStatus: 'POSTED' };
  }
  const obligationId = 'purchase_' + purchaseId;
  const { creditorId, creditorName, dueDate, paymentStatus } = terms;
  tx.set(doc(ctx.db, 'creditors', obligationId), {
    ...scope,
    ...fx,
    creditorId,
    creditorName,
    dueDate,
    paymentStatus,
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

const allowed: Record<string, string[]> = {
  initialize: [],
  open: ['accountId', 'usdMinor'],
  transfer: ['accountId', 'destinationId', 'usdMinor'],
  setRate: ['zigPerUsd'],
};
export const manageFinance = (ctx: Context, input: unknown) =>
  ownerCommand(ctx, 'finance', input, async (tx, data, uid, key) => {
    const action = data.action;
    if (typeof action !== 'string' || !Object.hasOwn(allowed, action)) err('invalid-argument', 'Invalid financial command');
    fields(data, ['action', ...allowed[action]]);
    if (action === 'initialize') {
      const ids = Object.keys(names) as Account[];
      const refs: DocumentReference[] = ids.map((id) => accountRef(ctx, id));
      const found = await Promise.all(refs.map((ref) => tx.get(ref)));
      found.forEach((snap, i) => {
        if (snap.exists()) return;
        tx.set(refs[i], {
          ...scope,
          accountId: ids[i],
          name: names[ids[i]],
          baseCurrency: 'USD',
          openingMinor: 0,
          balanceMinor: 0,
          opened: false,
          createdAt: time(),
          updatedAt: time(),
        });
      });
      return { accounts: ids };
    }
    if (action === 'setRate') {
      const micros = Number(rateMicros(data.zigPerUsd));
      const rate = { ...scope, zigPerUsd: data.zigPerUsd, rateMicros: micros, version: key, actorUid: uid, createdAt: time() };
      tx.set(doc(ctx.db, 'exchangeRates', key), rate);
      tx.set(doc(ctx.db, 'exchangeRates', 'current'), rate);
      return { version: key };
    }
    const id = account(data.accountId);
    const minor = int(data.usdMinor, action === 'open' ? 0 : 1);
    const common = { amount: { currency: 'USD', minor }, fx: { usdMinor: minor, rate: null }, actorUid: uid, referenceId: key };
    const before = await balance(ctx, tx, id, action === 'open');
    if (action === 'open')
      return { transactionId: post(ctx, tx, { ...common, id, before, direction: 'CREDIT', type: 'OPENING_BALANCE' }) };
    const destination = account(data.destinationId);
    if (destination === id) err('invalid-argument', 'Select a different destination');
    const other = await balance(ctx, tx, destination);
    post(ctx, tx, { ...common, id, before, direction: 'DEBIT', type: 'INTERNAL_TRANSFER' });
    post(ctx, tx, { ...common, id: destination, before: other, direction: 'CREDIT', type: 'INTERNAL_TRANSFER' });
    return { transferId: key };
  });
function fields(data: Data, keys: string[]) {
  if (Object.keys(data).some((k) => !keys.includes(k))) err('invalid-argument', 'Invalid financial command');
}
