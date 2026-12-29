import { FieldValue, Timestamp, type Transaction } from 'firebase-admin/firestore';
import { onCall, type CallableRequest } from 'firebase-functions/v2/https';
import { account, calendarDate, convert, debit } from './finance';
import { db } from './firebase';
import { roundedRatio } from './products';
import { authorize, documentId, err, fields, hash, int, scope, scoped, str } from './trusted';

type Data = Record<string, unknown>;
const at = () => FieldValue.serverTimestamp();
const optional = (value: unknown, max = 500) =>
  value === undefined || value === null || value === '' ? '' : str(value, max);
function currency(value: unknown): 'USD' | 'ZiG' {
  if (value !== 'USD' && value !== 'ZiG') err('invalid-argument', 'Select USD or ZiG.');
  return value;
}

// Zimbabwe keeps UTC+2 all year, so business days need no timezone database.
const OFFSET = 2 * 3600_000;
const DAY = 24 * 3600_000;
export const businessDay = (millis: number) => new Date(millis + OFFSET).toISOString().slice(0, 10);
const dayStart = (date: string) => Date.parse(date) - OFFSET;

// Every owner command is replay-safe: the audit entry commits with its effects.
function ownerCommand(name: string, run: (tx: Transaction, data: Data, uid: string, key: string) => Promise<Data>) {
  return onCall(async (req: CallableRequest<unknown>) => {
    const uid = req.auth?.uid;
    if (!uid) err('permission-denied', 'Sign in required.');
    const { requestId, ...data } = fields(req.data);
    const key = hash([name, scope, uid, str(requestId)]);
    const fingerprint = hash(data);
    const audit = db.collection('auditLogs').doc(key);
    return db.runTransaction(async (tx) => {
      await authorize(uid, tx, true);
      const prior = (await tx.get(audit)).data();
      if (prior) {
        if (!scoped(prior) || prior.actorUid !== uid) err('permission-denied', 'Invalid operation scope');
        if (prior.fingerprint !== fingerprint) err('already-exists', 'Request identifier reused');
        return prior.result as Data;
      }
      const result = await run(tx, data, uid, key);
      const action = typeof data.action === 'string' ? name + '.' + data.action : name;
      tx.create(audit, { ...scope, actorUid: uid, action, fingerprint, result, createdAt: at() });
      return result;
    });
  });
}

export function expenseInput(value: unknown) {
  const data = fields(value, ['description', 'amountMinor', 'currency', 'accountId', 'expenseDate', 'notes']);
  const expenseDate = calendarDate(data.expenseDate, 'Invalid expense date');
  if (expenseDate > businessDay(Date.now())) err('invalid-argument', 'Expense date is in the future');
  return {
    description: str(data.description, 200),
    amountMinor: int(data.amountMinor, 1),
    currency: currency(data.currency),
    accountId: account(data.accountId),
    expenseDate,
    notes: optional(data.notes),
  };
}

export async function postExpense(
  tx: Transaction,
  input: ReturnType<typeof expenseInput>,
  uid: string,
  submitter = uid,
  approvalRequestId?: string,
) {
  const amount = { currency: input.currency, minor: input.amountMinor };
  const fx = await convert(tx, amount);
  const expense = db.collection('expenses').doc();
  const transactionId = await debit(tx, input.accountId, 'OPERATING_EXPENSE', amount, fx, uid, expense.id);
  tx.create(expense, {
    ...scope,
    ...fx,
    id: expense.id,
    description: input.description,
    notes: input.notes,
    amount,
    accountId: input.accountId,
    expenseDate: input.expenseDate,
    transactionId,
    submittedByUid: submitter,
    approvedByUid: uid,
    ...(approvalRequestId ? { approvalRequestId } : {}),
    status: 'POSTED',
    createdAt: at(),
  });
  return expense.id;
}

export const recordExpense = ownerCommand('expense', async (tx, data, uid) => ({
  expenseId: await postExpense(tx, expenseInput(data), uid),
}));

async function addCreditor(tx: Transaction, data: Data, uid: string, key: string) {
  fields(data, ['action', 'creditorName', 'phone', 'description', 'currency', 'amountMinor', 'dueDate']);
  const amount = { currency: currency(data.currency), minor: int(data.amountMinor, 1) };
  const terms = {
    creditorName: str(data.creditorName),
    phone: optional(data.phone, 32),
    description: str(data.description, 200),
    dueDate: data.dueDate == null || data.dueDate === '' ? null : calendarDate(data.dueDate, 'Invalid due date'),
  };
  const fx = await convert(tx, amount);
  // An opening or other debt. No cash moved, so no account or expense entry is posted.
  tx.create(db.collection('creditors').doc(key), {
    ...scope,
    ...terms,
    ...fx,
    creditorId: key,
    obligationId: key,
    amount,
    outstanding: amount,
    type: 'OTHER_PAYABLE',
    status: 'OPEN',
    actorUid: uid,
    createdAt: at(),
  });
  return { obligationId: key };
}

async function repayCreditor(tx: Transaction, data: Data, uid: string, key: string) {
  fields(data, ['action', 'obligationId', 'amountMinor', 'accountId', 'notes']);
  const obligationId = documentId(data.obligationId);
  const accountId = account(data.accountId);
  const minor = int(data.amountMinor, 1);
  const notes = optional(data.notes);
  const ref = db.collection('creditors').doc(obligationId);
  const debt = (await tx.get(ref)).data();
  if (!debt || !scoped(debt) || debt.obligationId !== obligationId || debt.status !== 'OPEN')
    err('failed-precondition', 'No open balance for this creditor');
  const original = int(debt.amount?.minor, 1);
  const recognizedUsd = int(debt.usdMinor, 1);
  const outstanding = int(debt.outstanding?.minor, 1);
  if (debt.outstanding.currency !== debt.amount.currency || outstanding > original)
    err('failed-precondition', 'Conflicting creditor balance');
  if (minor > outstanding) err('failed-precondition', 'Repayment exceeds the outstanding balance');
  const amount = { currency: currency(debt.amount.currency), minor };
  const fx = await convert(tx, amount);
  // Release the recognized USD value in proportion, giving the last payment the residual.
  const carrying = (left: number) =>
    int(Number(roundedRatio(BigInt(recognizedUsd) * BigInt(left), BigInt(original))));
  const releasedUsdMinor = carrying(outstanding) - carrying(outstanding - minor);
  const transactionId = await debit(tx, accountId, 'CREDITOR_REPAYMENT', amount, fx, uid, key);
  const left = { currency: amount.currency, minor: outstanding - minor };
  const status = left.minor ? 'OPEN' : 'SETTLED';
  tx.update(ref, { outstanding: left, status, updatedAt: at() });
  tx.create(db.collection('creditorRepayments').doc(key), {
    ...scope,
    ...fx,
    id: key,
    obligationId,
    creditorName: debt.creditorName,
    amount,
    accountId,
    notes,
    transactionId,
    releasedUsdMinor,
    // Positive when a rate change made the debt cheaper to settle.
    exchangeGainUsdMinor: releasedUsdMinor - fx.usdMinor,
    outstandingAfterMinor: left.minor,
    actorUid: uid,
    createdAt: at(),
  });
  return { repaymentId: key, outstandingMinor: left.minor, status };
}

export const manageCreditor = ownerCommand('creditor', async (tx, data, uid, key) => {
  if (data.action === 'add') return addCreditor(tx, data, uid, key);
  if (data.action === 'repay') return repayCreditor(tx, data, uid, key);
  err('invalid-argument', 'Unknown creditor operation');
});

export const updateSettings = ownerCommand('settings', async (tx, data, uid) => {
  fields(data, ['businessName', 'address', 'phone', 'receiptFooter']);
  const settings = {
    businessName: str(data.businessName),
    address: optional(data.address, 200),
    phone: optional(data.phone, 32),
    receiptFooter: optional(data.receiptFooter, 200),
  };
  tx.set(db.doc('settings/business'), { ...scope, ...settings, updatedByUid: uid, updatedAt: at() });
  return settings;
});

const MAX_DAYS = 92;
export const getReport = onCall(async (req) => {
  const uid = req.auth?.uid;
  if (!uid) err('permission-denied', 'Sign in required.');
  await authorize(uid, undefined, true);
  const input = fields(req.data, ['from', 'to']);
  const from = calendarDate(input.from, 'Invalid start date');
  const to = calendarDate(input.to, 'Invalid end date');
  const days = (Date.parse(to) - Date.parse(from)) / DAY + 1;
  if (days < 1 || days > MAX_DAYS) err('invalid-argument', `Choose a period of 1 to ${MAX_DAYS} days`);

  const start = Timestamp.fromMillis(dayStart(from));
  const end = Timestamp.fromMillis(dayStart(to) + DAY);
  const inScope = (name: string) =>
    db.collection(name).where('businessId', '==', scope.businessId).where('branchId', '==', scope.branchId);
  const posted = (name: string) => inScope(name).where('createdAt', '>=', start).where('createdAt', '<', end);
  // One read-only snapshot keeps every figure in the report mutually consistent.
  const [financials, sales, expenses, purchases, repayments] = await db.runTransaction(
    (tx) =>
      Promise.all([
        tx.get(posted('saleFinancials').select('createdAt', 'revenueUsdMinor', 'cogsUsdMinor')),
        tx.get(posted('sales').select('lines', 'actorUid', 'cashierName')),
        tx.get(
          inScope('expenses')
            .where('expenseDate', '>=', from)
            .where('expenseDate', '<=', to)
            .select('expenseDate', 'usdMinor'),
        ),
        tx.get(posted('stockPurchases').select('paymentStatus', 'settlementStatus', 'usdMinor')),
        tx.get(posted('creditorRepayments').select('usdMinor', 'exchangeGainUsdMinor')),
      ]),
    { readOnly: true },
  );

  const daily = new Map<string, { revenue: number; cogs: number; expenses: number }>();
  for (let i = 0; i < days; i++)
    daily.set(new Date(Date.parse(from) + i * DAY).toISOString().slice(0, 10), { revenue: 0, cogs: 0, expenses: 0 });
  const totals = { revenue: 0, cogs: 0, expenses: 0 };
  const revenueBySale = new Map<string, number>();
  for (const doc of financials.docs) {
    const revenue = int(doc.get('revenueUsdMinor')),
      cogs = int(doc.get('cogsUsdMinor'));
    const day = daily.get(businessDay(doc.get('createdAt').toMillis()))!;
    day.revenue += revenue;
    day.cogs += cogs;
    totals.revenue = int(totals.revenue + revenue);
    totals.cogs = int(totals.cogs + cogs);
    revenueBySale.set(doc.id, revenue);
  }
  for (const doc of expenses.docs) {
    const minor = int(doc.get('usdMinor'), 1);
    daily.get(doc.get('expenseDate'))!.expenses += minor;
    totals.expenses = int(totals.expenses + minor);
  }

  type Line = { productId: string; name: string; unit: string; quantityMilli: number; subtotalMinor: number; price: { currency: 'USD' | 'ZiG' } };
  const products = new Map<string, { productId: string; name: string; unit: string; quantityMilli: number; usd: number; zig: number }>();
  const cashiers = new Map<string, { uid: string; name: string; sales: number; revenueUsdMinor: number }>();
  for (const doc of sales.docs) {
    for (const line of doc.get('lines') as Line[]) {
      const row = products.get(line.productId) ??
        { productId: line.productId, name: line.name, unit: line.unit, quantityMilli: 0, usd: 0, zig: 0 };
      row.quantityMilli += line.quantityMilli;
      row[line.price.currency === 'USD' ? 'usd' : 'zig'] += line.subtotalMinor;
      products.set(line.productId, row);
    }
    const actor = doc.get('actorUid') as string;
    const row = cashiers.get(actor) ?? { uid: actor, name: doc.get('cashierName'), sales: 0, revenueUsdMinor: 0 };
    row.sales++;
    row.revenueUsdMinor += revenueBySale.get(doc.id) ?? 0;
    cashiers.set(actor, row);
  }

  const bought = { paid: 0, credit: 0, unresolved: 0 };
  for (const doc of purchases.docs) {
    const status = doc.get('paymentStatus');
    if (status !== 'paid' && status !== 'unpaid') continue; // Opening stock is not expenditure.
    if (!doc.get('settlementStatus')) bought.unresolved++;
    else bought[status === 'paid' ? 'paid' : 'credit'] += int(doc.get('usdMinor'), 1);
  }
  const sum = (field: string) => repayments.docs.reduce((n, doc) => n + Number(doc.get(field)), 0);
  const grossProfit = totals.revenue - totals.cogs;
  return {
    from,
    to,
    currency: 'USD',
    salesCount: financials.size,
    revenueMinor: totals.revenue,
    cogsMinor: totals.cogs,
    grossProfitMinor: grossProfit,
    expensesMinor: totals.expenses,
    netProfitMinor: grossProfit - totals.expenses,
    purchases: { paidMinor: bought.paid, creditMinor: bought.credit, unresolved: bought.unresolved },
    repaymentsMinor: sum('usdMinor'),
    exchangeGainMinor: sum('exchangeGainUsdMinor'),
    daily: [...daily].map(([date, d]) => ({
      date,
      revenueMinor: d.revenue,
      cogsMinor: d.cogs,
      expensesMinor: d.expenses,
      netProfitMinor: d.revenue - d.cogs - d.expenses,
    })),
    products: [...products.values()].sort((a, b) => b.quantityMilli - a.quantityMilli).slice(0, 50),
    cashiers: [...cashiers.values()].sort((a, b) => b.revenueUsdMinor - a.revenueUsdMinor),
  };
});
