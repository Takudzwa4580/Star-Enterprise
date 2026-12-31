import { collection, doc, getDocs, orderBy, query, where, Timestamp, type Transaction } from 'firebase/firestore';
import { account, convert, debit } from './finance';
import {
  authorize, businessDay, calendarDate, currency, documentId, err, fields, int, optional, ownerCommand, read, scope, scoped, str, time, transact,
  type Context, type Data,
} from './core';
import { roundedRatio } from './money';
import { postSales } from './posting';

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
  ctx: Context,
  tx: Transaction,
  input: ReturnType<typeof expenseInput>,
  uid: string,
  submitter = uid,
  approvalRequestId?: string,
) {
  const amount = { currency: input.currency, minor: input.amountMinor };
  const fx = await convert(ctx, tx, amount);
  const expense = doc(collection(ctx.db, 'expenses'));
  const transactionId = await debit(ctx, tx, input.accountId, 'OPERATING_EXPENSE', amount, fx, uid, expense.id);
  tx.set(expense, {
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
    createdAt: time(),
  });
  return expense.id;
}
export const recordExpense = (ctx: Context, input: unknown) =>
  ownerCommand(ctx, 'expense', input, async (tx, data, uid) => ({
    expenseId: await postExpense(ctx, tx, expenseInput(data), uid),
  }));

async function addCreditor(ctx: Context, tx: Transaction, data: Data, uid: string, key: string) {
  fields(data, ['action', 'creditorName', 'phone', 'description', 'currency', 'amountMinor', 'dueDate']);
  const amount = { currency: currency(data.currency), minor: int(data.amountMinor, 1) };
  const terms = {
    creditorName: str(data.creditorName),
    phone: optional(data.phone, 32),
    description: str(data.description, 200),
    dueDate: data.dueDate == null || data.dueDate === '' ? null : calendarDate(data.dueDate, 'Invalid due date'),
  };
  const fx = await convert(ctx, tx, amount);
  // An opening or other debt. No cash moved, so no account or expense entry is posted.
  tx.set(doc(ctx.db, 'creditors', key), {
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
    createdAt: time(),
  });
  return { obligationId: key };
}
async function repayCreditor(ctx: Context, tx: Transaction, data: Data, uid: string, key: string) {
  fields(data, ['action', 'obligationId', 'amountMinor', 'accountId', 'notes']);
  const obligationId = documentId(data.obligationId);
  const accountId = account(data.accountId);
  const minor = int(data.amountMinor, 1);
  const notes = optional(data.notes);
  const ref = doc(ctx.db, 'creditors', obligationId);
  const debt = await read(tx, ref);
  if (!debt || !scoped(debt) || debt.obligationId !== obligationId || debt.status !== 'OPEN')
    err('failed-precondition', 'No open balance for this creditor');
  const original = int(debt.amount?.minor, 1);
  const recognizedUsd = int(debt.usdMinor, 1);
  const outstanding = int(debt.outstanding?.minor, 1);
  if (debt.outstanding.currency !== debt.amount.currency || outstanding > original)
    err('failed-precondition', 'Conflicting creditor balance');
  if (minor > outstanding) err('failed-precondition', 'Repayment exceeds the outstanding balance');
  const amount = { currency: currency(debt.amount.currency), minor };
  const fx = await convert(ctx, tx, amount);
  // Release the recognized USD value in proportion, giving the last payment the residual.
  const carrying = (left: number) => int(Number(roundedRatio(BigInt(recognizedUsd) * BigInt(left), BigInt(original))));
  const releasedUsdMinor = carrying(outstanding) - carrying(outstanding - minor);
  const transactionId = await debit(ctx, tx, accountId, 'CREDITOR_REPAYMENT', amount, fx, uid, key);
  const left = { currency: amount.currency, minor: outstanding - minor };
  const status = left.minor ? 'OPEN' : 'SETTLED';
  tx.update(ref, { outstanding: left, status, updatedAt: time() });
  tx.set(doc(ctx.db, 'creditorRepayments', key), {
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
    createdAt: time(),
  });
  return { repaymentId: key, outstandingMinor: left.minor, status };
}
export const manageCreditor = (ctx: Context, input: unknown) =>
  ownerCommand(ctx, 'creditor', input, async (tx, data, uid, key) => {
    if (data.action === 'add') return addCreditor(ctx, tx, data, uid, key);
    if (data.action === 'repay') return repayCreditor(ctx, tx, data, uid, key);
    err('invalid-argument', 'Unknown creditor operation');
  });

export const updateSettings = (ctx: Context, input: unknown) =>
  ownerCommand(ctx, 'settings', input, async (tx, data, uid) => {
    fields(data, ['businessName', 'address', 'phone', 'receiptFooter']);
    const settings = {
      businessName: str(data.businessName),
      address: optional(data.address, 200),
      phone: optional(data.phone, 32),
      receiptFooter: optional(data.receiptFooter, 200),
    };
    tx.set(doc(ctx.db, 'settings', 'business'), { ...scope, ...settings, updatedByUid: uid, updatedAt: time() });
    return settings;
  });

const MAX_DAYS = 92;
const DAY = 24 * 3600_000;
type ProductRow = { name: string; unit: string; quantityMilli: number; usd: number; zig: number };
type CashierRow = { name: string; sales: number; revenueUsdMinor: number };
export async function getReport(ctx: Context, value: unknown) {
  await transact(ctx, (tx) => authorize(ctx, tx, true));
  const input = fields(value, ['from', 'to']);
  const from = calendarDate(input.from, 'Invalid start date');
  const to = calendarDate(input.to, 'Invalid end date');
  const days = (Date.parse(to) - Date.parse(from)) / DAY + 1;
  if (days < 1 || days > MAX_DAYS) err('invalid-argument', `Choose a period of 1 to ${MAX_DAYS} days`);
  const { waiting } = await postSales(ctx);

  const start = Timestamp.fromMillis(Date.parse(from) - 2 * 3600_000);
  const end = Timestamp.fromMillis(Date.parse(to) - 2 * 3600_000 + DAY);
  const rows = (name: string, field: string, low: unknown, high: unknown, exclusive = false) =>
    getDocs(
      query(
        collection(ctx.db, name),
        where('businessId', '==', scope.businessId),
        where('branchId', '==', scope.branchId),
        where(field, '>=', low),
        where(field, exclusive ? '<' : '<=', high),
        orderBy(field),
      ),
    );
  const [summaries, expenses, purchases, repayments, refunds, adjustments, counts] = await Promise.all([
    rows('dailySummaries', 'date', from, to),
    rows('expenses', 'expenseDate', from, to),
    rows('stockPurchases', 'createdAt', start, end, true),
    rows('creditorRepayments', 'createdAt', start, end, true),
    rows('refunds', 'createdAt', start, end, true),
    rows('stockAdjustments', 'createdAt', start, end, true),
    rows('tillCounts', 'createdAt', start, end, true),
  ]);

  const daily = Array.from({ length: days }, (_, i) => ({
    date: new Date(Date.parse(from) + i * DAY).toISOString().slice(0, 10),
    revenueMinor: 0,
    cogsMinor: 0,
    expensesMinor: 0,
    stockLossMinor: 0,
    tillDifferenceMinor: 0,
    netProfitMinor: 0,
  }));
  const byDate = new Map(daily.map((d) => [d.date, d]));
  const products = new Map<string, ProductRow & { productId: string }>();
  const cashiers = new Map<string, CashierRow & { uid: string }>();
  let salesCount = 0,
    needsReview = 0;
  for (const row of summaries.docs) {
    const s = row.data();
    const day = byDate.get(s.date)!;
    day.revenueMinor = int(s.revenueUsdMinor);
    day.cogsMinor = int(s.cogsUsdMinor);
    salesCount += int(s.salesCount);
    needsReview += int(s.needsReview);
    for (const [productId, p] of Object.entries(s.products as Record<string, ProductRow>)) {
      const sum = products.get(productId);
      if (!sum) products.set(productId, { productId, name: p.name, unit: p.unit, quantityMilli: p.quantityMilli, usd: p.usd, zig: p.zig });
      else {
        sum.quantityMilli += p.quantityMilli;
        sum.usd += p.usd;
        sum.zig += p.zig;
      }
    }
    for (const [uid, c] of Object.entries(s.cashiers as Record<string, CashierRow>)) {
      const sum = cashiers.get(uid);
      if (!sum) cashiers.set(uid, { uid, name: c.name, sales: c.sales, revenueUsdMinor: c.revenueUsdMinor });
      else {
        sum.sales += c.sales;
        sum.revenueUsdMinor += c.revenueUsdMinor;
      }
    }
  }
  for (const row of expenses.docs) byDate.get(row.get('expenseDate'))!.expensesMinor += int(row.get('usdMinor'), 1);
  const dayOf = (at: Timestamp) => byDate.get(businessDay(at.toMillis()))!;
  // Refunds reduce revenue on the day the money went back, never the day of the sale.
  let refundsMinor = 0;
  for (const row of refunds.docs) {
    const day = dayOf(row.get('createdAt'));
    day.revenueMinor -= int(row.get('usdMinor'), 1);
    day.cogsMinor -= int(row.get('returnedCostUsdMinor'));
    refundsMinor += int(row.get('usdMinor'), 1);
  }
  for (const row of adjustments.docs) dayOf(row.get('createdAt')).stockLossMinor -= Number(row.get('valueUsdMinor'));
  for (const row of counts.docs) dayOf(row.get('createdAt')).tillDifferenceMinor += Number(row.get('differenceMinor'));
  for (const d of daily) d.netProfitMinor = d.revenueMinor - d.cogsMinor - d.expensesMinor - d.stockLossMinor + d.tillDifferenceMinor;

  const bought = { paidMinor: 0, creditMinor: 0 };
  for (const row of purchases.docs) {
    const status = row.get('paymentStatus'); // Opening stock is not expenditure.
    if (status === 'paid') bought.paidMinor += int(row.get('usdMinor'), 1);
    if (status === 'unpaid') bought.creditMinor += int(row.get('usdMinor'), 1);
  }
  const total = (field: 'revenueMinor' | 'cogsMinor' | 'expensesMinor' | 'stockLossMinor' | 'tillDifferenceMinor' | 'netProfitMinor') =>
    daily.reduce((n, d) => n + d[field], 0);
  const repaid = (field: string) => repayments.docs.reduce((n, d) => n + Number(d.get(field)), 0);
  return {
    from,
    to,
    salesCount,
    revenueMinor: total('revenueMinor'),
    cogsMinor: total('cogsMinor'),
    grossProfitMinor: total('revenueMinor') - total('cogsMinor'),
    expensesMinor: total('expensesMinor'),
    stockLossMinor: total('stockLossMinor'),
    till: { count: counts.size, differenceMinor: total('tillDifferenceMinor') },
    netProfitMinor: total('netProfitMinor'),
    refunds: { count: refunds.size, minor: refundsMinor },
    purchases: bought,
    repaymentsMinor: repaid('usdMinor'),
    exchangeGainMinor: repaid('exchangeGainUsdMinor'),
    needsReview,
    waiting,
    daily,
    products: [...products.values()].sort((a, b) => b.quantityMilli - a.quantityMilli).slice(0, 50),
    cashiers: [...cashiers.values()].sort((a, b) => b.revenueUsdMinor - a.revenueUsdMinor),
  };
}
export type Report = Awaited<ReturnType<typeof getReport>>;
