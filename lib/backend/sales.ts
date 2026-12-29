import { doc } from 'firebase/firestore';
import { account, readRate, type Rate } from './finance';
import { authorize, currency, digest, documentId, err, fields, int, read, scope, scoped, signedIn, str, time, transact, type Context } from './core';
import { exchange, MAX_LINES, MAX_SALE, totalMinor } from './money';

function parse(value: unknown) {
  const data = fields(value);
  const accountId = account(data.accountId);
  const cash = accountId === 'USD_CASH';
  fields(data, [
    'requestId', 'items', 'accountId', 'currency', 'rateVersion',
    ...(cash ? ['tenderedMinor'] : ['confirmed', 'confirmedMinor', 'reference']),
  ]);
  if (!Array.isArray(data.items) || !data.items.length || data.items.length > MAX_LINES)
    err('invalid-argument', `One sale can hold up to ${MAX_LINES} different products.`);
  const seen = new Set<string>();
  const items = data.items.map((raw) => {
    const line = fields(raw, ['productId', 'quantityMilli', 'expectedPrice']);
    const productId = documentId(line.productId);
    if (seen.has(productId)) err('invalid-argument', 'Combine duplicate products first.');
    seen.add(productId);
    const price = fields(line.expectedPrice, ['currency', 'minor']);
    return {
      productId,
      quantityMilli: int(line.quantityMilli, 1),
      expectedPrice: { currency: currency(price.currency), minor: int(price.minor, 1) },
    };
  });
  if (!cash && data.confirmed !== true) err('invalid-argument', 'Confirm payment received.');
  return {
    requestId: str(data.requestId),
    items,
    accountId,
    currency: currency(data.currency),
    rateVersion: data.rateVersion === undefined ? null : documentId(data.rateVersion),
    payment: cash
      ? { tenderedMinor: int(data.tenderedMinor, 1) }
      : {
          confirmed: true,
          confirmedMinor: int(data.confirmedMinor, 1),
          reference: data.reference === undefined ? null : str(data.reference),
        },
  };
}

export const getCheckoutRate = (ctx: Context) =>
  transact(ctx, async (tx) => {
    await authorize(ctx, tx);
    const { zigPerUsd, version } = await readRate(ctx, tx);
    return { zigPerUsd, version };
  });

/**
 * The cashier writes only the receipt and the lower stock. The rules check both.
 * Costs, balances and the ledger are confidential, so the owner's app posts them later.
 */
export async function completeSale(ctx: Context, input: unknown) {
  const uid = signedIn(ctx);
  const command = parse(input);
  const saleId = (await digest(['completeSale', uid, command.requestId])).slice(0, 24);
  const fingerprint = await digest(command);
  const sale = doc(ctx.db, 'sales', saleId);
  return transact(ctx, async (tx) => {
    const member = await authorize(ctx, tx);
    const prior = (await tx.get(sale)).data();
    if (prior) {
      if (prior.fingerprint !== fingerprint) err('already-exists', 'Checkout key reused with different inputs.');
      const { receiptNumber, total, paymentMethod, payment } = prior;
      return { saleId, receiptNumber, total, paymentMethod, payment };
    }
    const lines = await Promise.all(
      command.items.map(async ({ productId, quantityMilli, expectedPrice }) => {
        const p = await read(tx, doc(ctx.db, 'products', productId));
        if (!p || !scoped(p) || p.active !== true || p.id !== productId)
          err('failed-precondition', 'Product unavailable. Refresh the catalogue.');
        const price = { currency: currency(p.sellingPrice?.currency), minor: int(p.sellingPrice?.minor, 1) };
        if (price.currency !== expectedPrice.currency || price.minor !== expectedPrice.minor)
          err('failed-precondition', 'Selling price changed. Refresh and confirm the new price.');
        const before = int(p.quantityMilli);
        if (quantityMilli > before) err('failed-precondition', 'Insufficient stock. Refresh the cart.');
        return {
          remaining: before - quantityMilli,
          line: {
            productId,
            name: str(p.name),
            unit: str(p.unit),
            quantityMilli,
            price,
            subtotalMinor: int(totalMinor(price.minor, quantityMilli), 1),
          },
        };
      }),
    );
    // Round lines in their own currency, then convert the combined foreign subtotal once.
    const sums = { USD: 0, ZiG: 0 };
    // The total after each line. The rules check each step, because they cannot add up a list.
    const running = lines.map(({ line }) => {
      sums[line.price.currency] = int(sums[line.price.currency] + line.subtotalMinor);
      return { ...sums };
    });
    const rate: Rate | null = sums.ZiG || command.currency === 'ZiG' ? await readRate(ctx, tx) : null;
    if ((rate?.version ?? null) !== command.rateVersion)
      err('failed-precondition', 'Exchange rate changed. Refresh and confirm the rate.');
    const usdMinor = int(sums.USD + (sums.ZiG ? exchange(sums.ZiG, rate!.zigPerUsd, 'USD') : 0), 1);
    const minor = command.currency === 'USD' ? usdMinor : int(sums.ZiG + exchange(sums.USD, rate!.zigPerUsd, 'ZiG'), 1);
    if (usdMinor > MAX_SALE || minor > MAX_SALE) err('invalid-argument', 'This sale is too large. Check the prices.');
    if (command.currency === 'ZiG' && exchange(minor, rate!.zigPerUsd, 'USD') !== usdMinor)
      err('failed-precondition', 'Payment cannot reconcile at this rate. Use USD.');
    const { payment } = command;
    if (payment.tenderedMinor !== undefined && payment.tenderedMinor < minor) err('invalid-argument', 'Insufficient cash.');
    if (payment.confirmedMinor !== undefined && payment.confirmedMinor !== minor)
      err('invalid-argument', 'Confirmed amount differs from the sale total.');
    const result = {
      saleId,
      receiptNumber: 'SE-' + saleId.slice(0, 12).toUpperCase(),
      total: { currency: command.currency, minor },
      paymentMethod: command.accountId === 'USD_CASH' ? 'USD Cash' : 'USD Online',
      payment:
        payment.tenderedMinor !== undefined
          ? { tenderedMinor: payment.tenderedMinor, changeMinor: payment.tenderedMinor - minor }
          : payment,
    };
    tx.set(sale, {
      ...scope,
      ...result,
      actorUid: uid,
      cashierName: str(member.name),
      status: 'COMPLETED',
      posted: false,
      usdMinor,
      rate,
      rateVersion: rate?.version ?? null,
      lines: lines.map((l) => l.line),
      // Each product's position in `lines`, so the rules can find its line.
      items: Object.fromEntries(lines.map((l, i) => [l.line.productId, i])),
      running,
      fingerprint,
      createdAt: time(),
    });
    for (const { line, remaining } of lines)
      tx.update(doc(ctx.db, 'products', line.productId), { quantityMilli: remaining, lastSaleId: saleId, updatedAt: time() });
    return result;
  });
}
