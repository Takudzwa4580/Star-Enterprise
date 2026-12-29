import { FieldValue } from 'firebase-admin/firestore';
import { onCall } from 'firebase-functions/v2/https';
import { db } from './firebase';
import { account, creditSale, exchange, readRate } from './finance';
import { carryingUsd, roundedRatio, totalMinor } from './products';
import { authorize, documentId, err, hash, int, object, scope, scoped, str } from './trusted';

function fields(value: unknown, allowed: string[]) {
  const data = object(value);
  if (Object.keys(data).some((key) => !allowed.includes(key)))
    err('invalid-argument', 'Unexpected checkout field.');
  return data;
}
function currency(value: unknown): 'USD' | 'ZiG' {
  if (value !== 'USD' && value !== 'ZiG') err('invalid-argument', 'Select USD or ZiG.');
  return value;
}

function parse(value: unknown) {
  const data = object(value);
  const accountId = account(data.accountId);
  const cash = accountId === 'USD_CASH';
  fields(data, [
    'requestId',
    'items',
    'accountId',
    'currency',
    'rateVersion',
    ...(cash ? ['tenderedMinor'] : ['confirmed', 'confirmedMinor', 'reference']),
  ]);
  if (!Array.isArray(data.items) || !data.items.length || data.items.length > 50)
    err('invalid-argument', 'Use 1 to 50 cart items.');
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

export const getCheckoutRate = onCall(async (req) => {
  const uid = req.auth?.uid;
  if (!uid) err('permission-denied', 'Sign in required.');
  return db.runTransaction(async (tx) => {
    await authorize(uid, tx);
    const { zigPerUsd, version } = await readRate(tx);
    return { zigPerUsd, version };
  });
});

export const completeSale = onCall(async (req) => {
  const uid = req.auth?.uid;
  if (!uid) err('permission-denied', 'Sign in required.');
  const command = parse(req.data);
  const key = hash(['completeSale', scope, uid, command.requestId]);
  const fingerprint = hash(command);
  const audit = db.collection('auditLogs').doc(key);
  const sale = db.collection('sales').doc();
  const saleId = sale.id;
  const receiptNumber = 'SE-' + saleId;
  return db.runTransaction(async (tx) => {
    const member = await authorize(uid, tx);
    const prior = (await tx.get(audit)).data();
    if (prior) {
      if (!scoped(prior) || prior.actorUid !== uid || prior.action !== 'completeSale')
        err('permission-denied', 'Invalid receipt scope.');
      if (prior.fingerprint !== fingerprint)
        err('already-exists', 'Checkout key reused with different inputs.');
      return prior.result;
    }

    const refs = command.items.flatMap((i) => [
      db.collection('products').doc(i.productId),
      db.collection('productFinancials').doc(i.productId),
    ]);
    const docs = await tx.getAll(...refs);
    const lines = await Promise.all(
      command.items.map(async ({ productId, quantityMilli, expectedPrice }, index) => {
        const product = docs[index * 2],
          financial = docs[index * 2 + 1];
        const p = product.data(),
          f = financial.data();
        if (!p || !scoped(p) || p.active !== true || p.id !== productId)
          err('failed-precondition', 'Product unavailable. Refresh the catalogue.');
        const price = { currency: currency(p.sellingPrice?.currency), minor: int(p.sellingPrice?.minor, 1) };
        if (price.currency !== expectedPrice.currency || price.minor !== expectedPrice.minor)
          err('failed-precondition', 'Selling price changed. Refresh and confirm the new price.');
        const before = int(p.quantityMilli);
        if (quantityMilli > before) err('failed-precondition', 'Insufficient stock. Refresh the cart.');
        if (
          !f ||
          !scoped(f) ||
          f.productId !== productId ||
          f.quantityMilli !== before ||
          f.currency !== price.currency ||
          f.value?.currency !== price.currency ||
          f.value?.minor !== f.valuationMinor ||
          typeof f.averageCostMicros !== 'string' ||
          !/^\d{1,20}$/.test(f.averageCostMicros)
        )
          err('failed-precondition', 'Inventory unavailable.');
        const remaining = before - quantityMilli;
        const opening = int(f.valuationMinor);
        const openingUsd = await carryingUsd(tx, productId, f);
        // Weighted pool value per milli-unit, without intermediate unit rounding.
        // Each pool retains the exact unallocated residual until full depletion.
        const share = (value: number) =>
          int(Number(roundedRatio(BigInt(value) * BigInt(quantityMilli), BigInt(before))));
        const cost = { currency: price.currency, minor: share(opening) };
        const costUsdMinor = share(openingUsd);
        const valuationMinor = opening - cost.minor;
        const valuationUsdMinor = openingUsd - costUsdMinor;
        const subtotal = int(totalMinor(price.minor, quantityMilli), 1);
        return {
          product: product.ref,
          financial: financial.ref,
          before,
          remaining,
          valuationMinor,
          valuationUsdMinor,
          movement: db.collection('stockMovements').doc(),
          visible: {
            productId,
            name: str(p.name),
            quantityMilli,
            unit: str(p.unit),
            price,
            subtotalMinor: subtotal,
          },
          privateLine: {
            productId,
            cost,
            costUsdMinor,
            valuationBeforeUsdMinor: openingUsd,
            valuationAfterUsdMinor: valuationUsdMinor,
            averageCostMicros: f.averageCostMicros,
            valuationBeforeMinor: opening,
            valuationAfterMinor: valuationMinor,
          },
        };
      }),
    );

    // Round line totals in their native currency, then convert the combined foreign subtotal once.
    const prices = { USD: 0, ZiG: 0 };
    let cogsUsdMinor = 0;
    for (const { visible, privateLine } of lines) {
      const c = visible.price.currency;
      prices[c] = int(prices[c] + visible.subtotalMinor);
      cogsUsdMinor = int(cogsUsdMinor + privateLine.costUsdMinor);
    }
    const rate = prices.ZiG || command.currency === 'ZiG' ? await readRate(tx) : null;
    if ((rate?.version ?? null) !== command.rateVersion)
      err('failed-precondition', 'Exchange rate changed. Refresh and confirm the rate.');
    const usdMinor = int(prices.USD + (rate ? exchange(prices.ZiG, rate, 'USD') : 0), 1);
    const minor =
      command.currency === 'USD' ? usdMinor : int(prices.ZiG + exchange(prices.USD, rate!, 'ZiG'), 1);
    if (command.currency === 'ZiG' && exchange(minor, rate!, 'USD') !== usdMinor)
      err('failed-precondition', 'Payment cannot reconcile at this rate. Use USD.');
    const total = { currency: command.currency, minor };
    const { payment } = command;
    if (payment.tenderedMinor !== undefined && payment.tenderedMinor < minor)
      err('invalid-argument', 'Insufficient cash.');
    if (payment.confirmedMinor !== undefined && payment.confirmedMinor !== minor)
      err('invalid-argument', 'Confirmed amount differs from the sale total.');
    const paid =
      payment.tenderedMinor !== undefined
        ? { tenderedMinor: payment.tenderedMinor, changeMinor: payment.tenderedMinor - minor }
        : payment;
    const transactionId = await creditSale(tx, command.accountId, total, { usdMinor, rate }, uid, saleId);
    const createdAt = FieldValue.serverTimestamp();
    const result = {
      saleId,
      receiptNumber,
      total,
      paymentMethod: command.accountId === 'USD_CASH' ? 'USD Cash' : 'USD Online',
      payment: paid,
    };
    const base = { ...scope, saleId, actorUid: uid, createdAt };
    for (const line of lines) {
      const { product, financial, movement, visible, remaining, valuationMinor } = line;
      tx.update(product, { quantityMilli: remaining, updatedAt: createdAt });
      tx.update(financial, {
        quantityMilli: remaining,
        valuationMinor,
        valuationUsdMinor: line.valuationUsdMinor,
        value: { currency: visible.price.currency, minor: valuationMinor },
        updatedAt: createdAt,
      });
      tx.create(movement, {
        ...base,
        id: movement.id,
        productId: visible.productId,
        type: 'SALE',
        referenceId: saleId,
        quantityBeforeMilli: line.before,
        quantityDeltaMilli: -visible.quantityMilli,
        quantityAfterMilli: remaining,
      });
    }
    tx.create(sale, {
      ...base,
      ...result,
      cashierName: str(member.name),
      status: 'COMPLETED',
      lines: lines.map((l) => l.visible),
      rateVersion: rate?.version ?? null,
    });
    tx.create(db.collection('saleFinancials').doc(saleId), {
      ...base,
      accountId: command.accountId,
      transactionId,
      idempotencyRef: key,
      movementIds: lines.map((l) => l.movement.id),
      costs: lines.map((l) => l.privateLine),
      rate,
      revenueUsdMinor: usdMinor,
      cogsUsdMinor,
      grossProfitUsdMinor: usdMinor - cogsUsdMinor,
    });
    tx.create(audit, { ...base, action: 'completeSale', fingerprint, result });
    return result;
  });
});
