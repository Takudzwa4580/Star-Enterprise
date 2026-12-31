// Owner corrections. All add new history and leave the original records unchanged.
import { collection, doc, type DocumentData } from 'firebase/firestore';
import { fields, documentId, err, int, optional, ownerCommand, read, scope, scoped, str, time, type Context } from './core';
import { account, balance, convert, debit, post } from './finance';
import { exchange, MAX_LINES, roundedRatio } from './money';
import { postSales } from './posting';
import { carryingUsd } from './products';

/** Rounded share of a value: value × part ÷ whole. */
const share = (value: number, part: number, whole: number) =>
  whole ? int(Number(roundedRatio(BigInt(value) * BigInt(part), BigInt(whole)))) : 0;

/** Sets a product to its physical count. Missing stock becomes a loss, extra stock a gain. */
export const countStock = (ctx: Context, input: unknown) =>
  ownerCommand(ctx, 'count', input, async (tx, data, uid, key) => {
    fields(data, ['productId', 'countedMilli', 'reason']);
    const productId = documentId(data.productId);
    const counted = int(data.countedMilli);
    const reason = str(data.reason, 200);
    const productRef = doc(ctx.db, 'products', productId);
    const poolRef = doc(ctx.db, 'productFinancials', productId);
    const p = await read(tx, productRef);
    const f = await read(tx, poolRef);
    if (!p || !scoped(p) || !f || !scoped(f)) err('failed-precondition', 'Product unavailable');
    // A sale still waiting to be entered has left the shelf but not the cost records.
    if (p.lastSaleId) {
      const last = await read(tx, doc(ctx.db, 'sales', p.lastSaleId));
      if (last && last.posted !== true)
        err('failed-precondition', 'A recent sale is not in the accounts yet. Check both opening balances are set, then try again.');
    }
    const shelf = int(p.quantityMilli);
    const recorded = int(f.quantityMilli);
    if (counted === shelf && counted === recorded) err('failed-precondition', 'The count already matches.');
    const native = int(f.valuationMinor);
    const usd = carryingUsd(f);
    const change = counted - recorded;
    const size = Math.abs(change);
    let valueMinor = share(native, size, recorded);
    let valueUsdMinor = share(usd, size, recorded);
    if (!recorded && size) {
      // Nothing left to take a share of, so value found stock at its last average cost.
      valueMinor = int(Number(roundedRatio(BigInt(f.averageCostMicros) * BigInt(size), 10_000_000n)));
      valueUsdMinor = f.currency === 'USD' ? valueMinor : valueMinor ? (await convert(ctx, tx, { currency: 'ZiG', minor: valueMinor })).usdMinor : 0;
    }
    const sign = change < 0 ? -1 : 1;
    const valuationMinor = int(native + sign * valueMinor);
    const movement = doc(ctx.db, 'stockMovements', key);
    tx.update(productRef, { quantityMilli: counted, updatedAt: time() });
    tx.update(poolRef, {
      quantityMilli: counted,
      valuationMinor,
      valuationUsdMinor: int(usd + sign * valueUsdMinor),
      value: { currency: f.currency, minor: valuationMinor },
      updatedAt: time(),
    });
    tx.set(movement, {
      ...scope,
      id: movement.id,
      productId,
      type: 'COUNT',
      referenceId: key,
      quantityBeforeMilli: recorded,
      quantityDeltaMilli: change,
      quantityAfterMilli: counted,
      actorUid: uid,
      createdAt: time(),
    });
    tx.set(doc(ctx.db, 'stockAdjustments', key), {
      ...scope,
      id: key,
      productId,
      name: p.name,
      unit: p.unit,
      reason,
      shelfBeforeMilli: shelf,
      recordedBeforeMilli: recorded,
      countedMilli: counted,
      value: { currency: f.currency, minor: sign * valueMinor || 0 },
      valueUsdMinor: sign * valueUsdMinor || 0,
      actorUid: uid,
      createdAt: time(),
    });
    return { productId, quantityMilli: counted, valueUsdMinor: sign * valueUsdMinor || 0 };
  });

type Line = { productId: string; name: string; unit: string; quantityMilli: number; subtotalMinor: number; price: { currency: 'USD' | 'ZiG' } };
type Cost = { productId: string; cost: { currency: string; minor: number }; costUsdMinor: number };

/**
 * Returns money for all or part of a sale at that sale's own prices and rate.
 * The refund shares the sale's ID and can never be overwritten, so a sale is refunded once.
 */
export const refundSale = (ctx: Context, input: unknown) =>
  ownerCommand(ctx, 'refund', input, async (tx, data, uid) => {
    fields(data, ['saleId', 'items', 'accountId', 'reason']);
    const saleId = documentId(data.saleId);
    const accountId = account(data.accountId);
    const reason = str(data.reason, 200);
    if (!Array.isArray(data.items) || !data.items.length || data.items.length > MAX_LINES)
      err('invalid-argument', 'Choose at least one item to refund.');
    const chosen = new Map<string, { quantityMilli: number; restock: boolean }>();
    for (const raw of data.items) {
      const item = fields(raw, ['productId', 'quantityMilli', 'restock']);
      const productId = documentId(item.productId);
      if (chosen.has(productId) || typeof item.restock !== 'boolean') err('invalid-argument', 'Invalid refund items');
      chosen.set(productId, { quantityMilli: int(item.quantityMilli, 1), restock: item.restock });
    }
    const refundRef = doc(ctx.db, 'refunds', saleId);
    const sale = await read(tx, doc(ctx.db, 'sales', saleId));
    const costs = await read(tx, doc(ctx.db, 'saleFinancials', saleId));
    if (!sale || !scoped(sale) || sale.posted !== true || !costs || !scoped(costs))
      err('failed-precondition', 'This sale is not in the accounts yet.');
    if ((await tx.get(refundRef)).exists()) err('failed-precondition', 'This sale has already been refunded.');

    const lines = sale.lines as Line[];
    if ([...chosen.keys()].some((id) => !lines.some((l) => l.productId === id)))
      err('invalid-argument', 'That product is not on this receipt.');
    const items = lines.flatMap((line) => {
      const pick = chosen.get(line.productId);
      if (!pick) return [];
      if (pick.quantityMilli > line.quantityMilli) err('invalid-argument', 'You cannot refund more than was sold.');
      const cost = (costs.costs as Cost[]).find((c) => c.productId === line.productId);
      return {
        ...pick,
        productId: line.productId,
        name: line.name,
        unit: line.unit,
        currency: line.price.currency,
        subtotalMinor: share(line.subtotalMinor, pick.quantityMilli, line.quantityMilli),
        costMinor: share(cost?.cost.minor ?? 0, pick.quantityMilli, line.quantityMilli),
        costUsdMinor: share(cost?.costUsdMinor ?? 0, pick.quantityMilli, line.quantityMilli),
      };
    });
    const full = items.length === lines.length && items.every((i) => i.quantityMilli === lines.find((l) => l.productId === i.productId)!.quantityMilli);
    const sum = (code: string) => int(items.reduce((n, i) => n + (i.currency === code ? i.subtotalMinor : 0), 0));
    const [usd, zig] = [sum('USD'), sum('ZiG')];
    const rate = sale.rate?.zigPerUsd as string | undefined;
    // A full refund returns exactly what was paid. Rounding can never return more.
    const usdMinor = full ? int(sale.usdMinor, 1) : Math.min(sale.usdMinor, usd + (zig ? exchange(zig, rate!, 'USD') : 0));
    const minor = full
      ? int(sale.total.minor, 1)
      : Math.min(sale.total.minor, sale.total.currency === 'USD' ? usdMinor : zig + (usd ? exchange(usd, rate!, 'ZiG') : 0));
    if (usdMinor < 1 || minor < 1) err('invalid-argument', 'This refund is worth less than one cent.');

    const back = items.filter((i) => i.restock);
    const stock = await Promise.all(
      back.map(async (i) => {
        const p = await read(tx, doc(ctx.db, 'products', i.productId));
        const f = await read(tx, doc(ctx.db, 'productFinancials', i.productId));
        if (!p || !f) err('failed-precondition', 'Product unavailable');
        return { i, p: p as DocumentData, f: f as DocumentData };
      }),
    );
    const amount = { currency: sale.total.currency as string, minor };
    const transactionId = await debit(ctx, tx, accountId, 'SALE_REFUND', amount, { usdMinor, rate: sale.rate }, uid, saleId);
    let returnedCostUsdMinor = 0;
    for (const { i, p, f } of stock) {
      const before = int(f.quantityMilli);
      const after = int(before + i.quantityMilli);
      const valuationMinor = int(int(f.valuationMinor) + i.costMinor);
      returnedCostUsdMinor = int(returnedCostUsdMinor + i.costUsdMinor);
      tx.update(doc(ctx.db, 'products', i.productId), { quantityMilli: int(int(p.quantityMilli) + i.quantityMilli), updatedAt: time() });
      tx.update(doc(ctx.db, 'productFinancials', i.productId), {
        quantityMilli: after,
        averageCostMicros: roundedRatio(
          BigInt(f.averageCostMicros) * BigInt(before) + BigInt(i.costMinor) * 10_000_000n,
          BigInt(after),
        ).toString(),
        valuationMinor,
        valuationUsdMinor: int(carryingUsd(f) + i.costUsdMinor),
        value: { currency: f.currency, minor: valuationMinor },
        updatedAt: time(),
      });
      const movement = doc(collection(ctx.db, 'stockMovements'));
      tx.set(movement, {
        ...scope,
        id: movement.id,
        productId: i.productId,
        type: 'REFUND',
        referenceId: saleId,
        quantityBeforeMilli: before,
        quantityDeltaMilli: i.quantityMilli,
        quantityAfterMilli: after,
        actorUid: uid,
        createdAt: time(),
      });
    }
    tx.set(refundRef, {
      ...scope,
      saleId,
      receiptNumber: sale.receiptNumber,
      items,
      full,
      reason,
      accountId,
      amount,
      usdMinor,
      returnedCostUsdMinor,
      rate: sale.rate,
      transactionId,
      actorUid: uid,
      createdAt: time(),
    });
    return { saleId, amount };
  });

/**
 * Sets USD Cash to the money really in the till. A shortage is a loss, extra money a gain.
 * Counting again corrects a mistake, because each count is compared with the balance the last one left.
 */
export async function countTill(ctx: Context, input: unknown) {
  // Cash from a waiting sale is in the till but not in the balance, so it would look like extra money.
  const { waiting } = await postSales(ctx);
  if (waiting) err('failed-precondition', 'Some sales are not in the accounts yet. Set both opening balances, then try again.');
  return ownerCommand(ctx, 'till', input, async (tx, data, uid, key) => {
    fields(data, ['usdMinor', 'zigMinor', 'notes']);
    const usdMinor = int(data.usdMinor);
    const zigMinor = int(data.zigMinor);
    const notes = optional(data.notes, 200);
    const expectedMinor = await balance(ctx, tx, 'USD_CASH');
    const zig = zigMinor ? await convert(ctx, tx, { currency: 'ZiG', minor: zigMinor }) : null;
    const countedMinor = int(usdMinor + (zig?.usdMinor ?? 0));
    const differenceMinor = countedMinor - expectedMinor;
    const size = Math.abs(differenceMinor);
    const transactionId = size
      ? post(ctx, tx, {
          id: 'USD_CASH',
          before: expectedMinor,
          direction: differenceMinor > 0 ? 'CREDIT' : 'DEBIT',
          type: 'TILL_DIFFERENCE',
          amount: { currency: 'USD', minor: size },
          fx: { usdMinor: size, rate: null },
          actorUid: uid,
          referenceId: key,
        })
      : null;
    tx.set(doc(ctx.db, 'tillCounts', key), {
      ...scope,
      id: key,
      accountId: 'USD_CASH',
      usdMinor,
      zigMinor,
      rate: zig?.rate ?? null,
      expectedMinor,
      countedMinor,
      differenceMinor,
      notes,
      transactionId,
      actorUid: uid,
      createdAt: time(),
    });
    return { expectedMinor, countedMinor, differenceMinor };
  });
}
