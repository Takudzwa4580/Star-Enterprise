// Runs in the owner's app. Turns each cashier receipt into confidential accounting once.
import { collection, doc, getDocs, increment, limit, orderBy, query, where, type DocumentReference } from 'firebase/firestore';
import { authorize, businessDay, digest, int, read, scope, scoped, time, transact, type Context } from './core';
import { balance, post } from './finance';
import { exchange, roundedRatio } from './money';
import { carryingUsd } from './products';

type Line = { productId: string; name: string; unit: string; quantityMilli: number; subtotalMinor: number; price: { currency: 'USD' | 'ZiG'; minor: number } };

async function postSale(ctx: Context, sale: DocumentReference) {
  const auditId = await digest(['sale', sale.id]);
  await transact(ctx, async (tx) => {
    const { uid } = await authorize(ctx, tx, true);
    const s = (await tx.get(sale)).data();
    if (!s || !scoped(s) || s.posted !== false) return;
    const accountId = s.paymentMethod === 'USD Cash' ? 'USD_CASH' : 'USD_ONLINE';
    const before = await balance(ctx, tx, accountId);
    const lines = s.lines as Line[];
    const pools = await Promise.all(lines.map((l) => read(tx, doc(ctx.db, 'productFinancials', l.productId))));
    let cogsUsdMinor = 0;
    // Add the receipt up again. The rules cannot see a line whose stock was never taken.
    const sum = (code: string) => lines.reduce((n, l) => n + (l.price.currency === code ? l.subtotalMinor : 0), 0);
    const zig = sum('ZiG');
    let needsReview = s.usdMinor !== sum('USD') + (zig ? exchange(zig, s.rate.zigPerUsd, 'USD') : 0);
    const work = lines.map((line, i) => {
      const f = pools[i];
      const available = f ? int(f.quantityMilli) : 0;
      // Only a tampered receipt can exceed the pool. Record it and flag it rather than hide it.
      const known = !!f && (f.valuationUsdMinor !== undefined || f.currency === 'USD');
      if (!known || line.quantityMilli > available) needsReview = true;
      const taken = Math.min(line.quantityMilli, available);
      const native = f ? int(f.valuationMinor) : 0;
      const usd = known ? carryingUsd(f!) : 0;
      const share = (value: number) =>
        available ? int(Number(roundedRatio(BigInt(value) * BigInt(taken), BigInt(available)))) : 0;
      const cost = { currency: line.price.currency, minor: share(native) };
      const costUsdMinor = share(usd);
      cogsUsdMinor = int(cogsUsdMinor + costUsdMinor);
      return {
        line,
        f,
        available,
        remaining: available - taken,
        movement: doc(ctx.db, 'stockMovements', `${sale.id}_${i}`),
        cost: {
          productId: line.productId,
          cost,
          costUsdMinor,
          valuationBeforeMinor: native,
          valuationAfterMinor: native - cost.minor,
          valuationBeforeUsdMinor: usd,
          valuationAfterUsdMinor: usd - costUsdMinor,
          averageCostMicros: f?.averageCostMicros ?? '0',
        },
      };
    });
    const revenueUsdMinor = int(s.usdMinor, 1);
    const transactionId = post(ctx, tx, {
      id: accountId,
      before,
      direction: 'CREDIT',
      type: 'POS_SALE',
      amount: s.total,
      fx: { usdMinor: revenueUsdMinor, rate: s.rate },
      actorUid: s.actorUid,
      referenceId: sale.id,
      at: s.createdAt,
    });
    const base = { ...scope, saleId: sale.id, actorUid: s.actorUid, createdAt: s.createdAt };
    for (const { line, f, available, remaining, movement, cost } of work) {
      if (f)
        tx.update(doc(ctx.db, 'productFinancials', line.productId), {
          quantityMilli: remaining,
          valuationMinor: cost.valuationAfterMinor,
          valuationUsdMinor: cost.valuationAfterUsdMinor,
          value: { currency: f.currency, minor: cost.valuationAfterMinor },
          updatedAt: time(),
        });
      tx.set(movement, {
        ...base,
        id: movement.id,
        productId: line.productId,
        type: 'SALE',
        referenceId: sale.id,
        quantityBeforeMilli: available,
        quantityDeltaMilli: remaining - available,
        quantityAfterMilli: remaining,
      });
    }
    tx.set(doc(ctx.db, 'saleFinancials', sale.id), {
      ...base,
      accountId,
      transactionId,
      idempotencyRef: auditId,
      movementIds: work.map((w) => w.movement.id),
      costs: work.map((w) => w.cost),
      rate: s.rate,
      revenueUsdMinor,
      cogsUsdMinor,
      grossProfitUsdMinor: revenueUsdMinor - cogsUsdMinor,
      needsReview,
    });
    // One small document a day keeps reports far inside the free daily read allowance.
    const date = businessDay(s.createdAt.toMillis());
    tx.set(
      doc(ctx.db, 'dailySummaries', date),
      {
        ...scope,
        date,
        salesCount: increment(1),
        revenueUsdMinor: increment(revenueUsdMinor),
        cogsUsdMinor: increment(cogsUsdMinor),
        needsReview: increment(needsReview ? 1 : 0),
        products: Object.fromEntries(
          lines.map((l) => [
            l.productId,
            {
              name: l.name,
              unit: l.unit,
              quantityMilli: increment(l.quantityMilli),
              usd: increment(l.price.currency === 'USD' ? l.subtotalMinor : 0),
              zig: increment(l.price.currency === 'ZiG' ? l.subtotalMinor : 0),
            },
          ]),
        ),
        cashiers: {
          [s.actorUid]: { name: s.cashierName, sales: increment(1), revenueUsdMinor: increment(revenueUsdMinor) },
        },
      },
      { merge: true },
    );
    tx.set(doc(ctx.db, 'auditLogs', auditId), { ...base, action: 'sale.posted', postedByUid: uid, postedAt: time() });
    tx.update(sale, { posted: true });
  });
}

async function drain(ctx: Context) {
  await transact(ctx, (tx) => authorize(ctx, tx, true));
  // Without open accounts there is nowhere to credit. Receipts wait safely until setup.
  const accounts = await getDocs(
    query(collection(ctx.db, 'financialAccounts'), where('businessId', '==', scope.businessId), where('branchId', '==', scope.branchId)),
  );
  const ready = accounts.docs.filter((d) => d.get('opened') === true).length === 2;
  for (let posted = 0; ; ) {
    const batch = await getDocs(
      query(
        collection(ctx.db, 'sales'),
        where('businessId', '==', scope.businessId),
        where('branchId', '==', scope.branchId),
        where('posted', '==', false),
        orderBy('createdAt'),
        limit(50),
      ),
    );
    if (!ready || batch.empty) return { posted, waiting: batch.size };
    for (const row of batch.docs) {
      await postSale(ctx, row.ref);
      posted++;
    }
  }
}

type Result = { posted: number; waiting: number };
// One run at a time per app, in order, so costs follow the order of the sales.
// A caller during a run shares the next one, which sees everything written before the call.
const queues = new WeakMap<object, { running: Promise<unknown>; next?: Promise<Result> }>();
export function postSales(ctx: Context): Promise<Result> {
  const queue = queues.get(ctx.db) ?? { running: Promise.resolve() };
  queues.set(ctx.db, queue);
  queue.next ??= queue.running.then(() => {
    const run = drain(ctx);
    queue.next = undefined;
    queue.running = run.catch(() => undefined);
    return run;
  });
  return queue.next;
}
