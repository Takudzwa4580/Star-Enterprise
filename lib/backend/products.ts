import { collection, doc, type Transaction } from 'firebase/firestore';
import { convert, settle, settlementInput } from './finance';
import { calendarDate, currency, digest, documentId, err, int, object, optional, ownerCommand, read, scope, scoped, str, time, type Context, type Data } from './core';
import { roundedRatio, totalMinor } from './money';

const units = new Set(['each', 'kg', 'g', 'litre', 'ml', 'pack', 'case']);
export function newProduct(p: Data) {
  const unit = str(p.unit);
  if (!units.has(unit)) err('invalid-argument', 'Unsupported unit');
  return {
    name: str(p.name),
    category: str(p.category),
    unit,
    currency: currency(p.currency),
    sku: optional(p.sku, 120),
    barcode: optional(p.barcode, 120),
    buyingMinor: int(p.buyingMinor),
    sellingMinor: int(p.sellingMinor),
    quantityMilli: int(p.quantityMilli),
    minimumStockMilli: int(p.minimumStockMilli === undefined ? 0 : p.minimumStockMilli),
  };
}

/** Values the stock pool in USD at what was paid for it, never at today's rate. */
export const carryingUsd = (f: Data) => int(f.valuationUsdMinor ?? (f.currency === 'USD' ? f.valuationMinor : null));

export async function create(
  ctx: Context,
  tx: Transaction,
  p: ReturnType<typeof newProduct>,
  submitter: string,
  reviewer = submitter,
  approvalRequestId?: string,
) {
  const sku = p.sku || `SE-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
  const key = async (kind: string, value: string) =>
    doc(ctx.db, 'productKeys', await digest([kind, value.toLocaleLowerCase('en')]));
  const keys = [await key('sku', sku)];
  if (p.barcode) keys.push(await key('barcode', p.barcode));
  if ((await Promise.all(keys.map((ref) => tx.get(ref)))).some((s) => s.exists()))
    err('already-exists', 'SKU or barcode already exists');
  const { name, barcode, category, unit, buyingMinor, sellingMinor, quantityMilli, minimumStockMilli } = p;
  const valuationMinor = totalMinor(buyingMinor, quantityMilli);
  const fx = valuationMinor && p.currency === 'ZiG' ? await convert(ctx, tx, { currency: 'ZiG', minor: valuationMinor }) : null;
  const valuationUsdMinor = fx ? fx.usdMinor : p.currency === 'USD' ? valuationMinor : 0;

  const product = doc(collection(ctx.db, 'products'));
  const id = product.id;
  const link = approvalRequestId ? { approvalRequestId } : {};
  for (const ref of keys) tx.set(ref, { ...scope, productId: id });
  tx.set(product, {
    ...scope,
    id,
    name,
    sku,
    barcode,
    category,
    unit,
    sellingPrice: { currency: p.currency, minor: sellingMinor },
    quantityMilli,
    minimumStockMilli,
    active: true,
    createdAt: time(),
    updatedAt: time(),
  });
  tx.set(doc(ctx.db, 'productFinancials', id), {
    ...scope,
    productId: id,
    currency: p.currency,
    averageCostMicros: (BigInt(buyingMinor) * 10000n).toString(),
    quantityMilli,
    valuationMinor,
    valuationUsdMinor,
    value: { currency: p.currency, minor: valuationMinor },
    updatedAt: time(),
  });
  if (quantityMilli) {
    const purchase = doc(collection(ctx.db, 'stockPurchases'));
    const movement = doc(collection(ctx.db, 'stockMovements'));
    tx.set(purchase, {
      ...scope,
      ...link,
      ...(fx ?? {}),
      id: purchase.id,
      productId: id,
      quantityMilli,
      buyingMinor,
      currency: p.currency,
      totalMinor: valuationMinor,
      paymentStatus: 'opening',
      submittedByUid: submitter,
      approvedByUid: reviewer,
      createdAt: time(),
    });
    tx.set(movement, {
      ...scope,
      ...link,
      id: movement.id,
      productId: id,
      type: 'OPENING',
      quantityBeforeMilli: 0,
      quantityAddedMilli: quantityMilli,
      quantityAfterMilli: quantityMilli,
      referenceId: purchase.id,
      actorUid: reviewer,
      createdAt: time(),
    });
  }
  return id;
}

export async function activeProduct(ctx: Context, tx: Transaction, productId: string) {
  const product = doc(ctx.db, 'products', productId);
  const p = await read(tx, product);
  if (!p || p.active !== true || !scoped(p)) err('failed-precondition', 'Product unavailable');
  return { product, p };
}

export function stockInput(data: Data) {
  const quantityMilli = int(data.quantityMilli, 1);
  const buyingMinor = int(data.buyingMinor);
  const purchaseDate = calendarDate(data.purchaseDate, 'Invalid stock purchase');
  int(totalMinor(buyingMinor, quantityMilli), 1);
  return {
    productId: documentId(data.productId),
    quantityMilli,
    buyingMinor,
    currency: currency(data.currency),
    ...settlementInput(data, data.paymentStatus),
    purchaseDate,
  };
}

export async function postStock(
  ctx: Context,
  tx: Transaction,
  input: ReturnType<typeof stockInput>,
  current: Awaited<ReturnType<typeof activeProduct>>,
  uid: string,
  submitter = uid,
  approvalRequestId?: string,
) {
  const { product, p } = current;
  const { productId, quantityMilli: quantity, buyingMinor, purchaseDate, paymentStatus } = input;
  const link = approvalRequestId ? { approvalRequestId } : {};
  const financial = doc(ctx.db, 'productFinancials', productId);
  const f = await read(tx, financial);
  if (!f || !scoped(f) || f.currency !== input.currency || p.sellingPrice.currency !== input.currency)
    err('failed-precondition', 'Product or currency unavailable');
  // The cost pool may trail the shelf by sales that are not posted yet.
  const before = int(f.quantityMilli);
  const after = int(before + quantity);
  const averageCostMicros = roundedRatio(
    BigInt(f.averageCostMicros) * BigInt(before) + BigInt(buyingMinor) * 10000n * BigInt(quantity),
    BigInt(after),
  ).toString();
  const total = totalMinor(buyingMinor, quantity);
  const valuationMinor = int(int(f.valuationMinor) + total);
  const previousUsd = carryingUsd(f);
  const purchase = doc(collection(ctx.db, 'stockPurchases'));
  const movement = doc(collection(ctx.db, 'stockMovements'));
  const settlement = await settle(ctx, tx, purchase.id, { currency: input.currency, minor: total }, input, uid);
  tx.update(product, { quantityMilli: int(int(p.quantityMilli) + quantity), updatedAt: time() });
  tx.update(financial, {
    quantityMilli: after,
    averageCostMicros,
    valuationMinor,
    valuationUsdMinor: int(previousUsd + settlement.usdMinor),
    value: { currency: input.currency, minor: valuationMinor },
    updatedAt: time(),
  });
  tx.set(purchase, {
    ...scope,
    ...link,
    ...settlement,
    id: purchase.id,
    productId,
    quantityMilli: quantity,
    buyingMinor,
    currency: input.currency,
    totalMinor: total,
    paymentStatus,
    purchaseDate,
    submittedByUid: submitter,
    approvedByUid: uid,
    createdAt: time(),
  });
  tx.set(movement, {
    ...scope,
    ...link,
    id: movement.id,
    productId,
    type: 'PURCHASE',
    quantityBeforeMilli: before,
    quantityAddedMilli: quantity,
    quantityAfterMilli: after,
    referenceId: purchase.id,
    actorUid: uid,
    createdAt: time(),
  });
  return { purchaseId: purchase.id, productId, quantityMilli: after, averageCostMicros };
}

export const manageProduct = (ctx: Context, input: unknown) =>
  ownerCommand(ctx, 'product', input, async (tx, data, uid) => {
    if (data.action === 'create') return { productId: await create(ctx, tx, newProduct(object(data.payload)), uid) };
    if (data.action !== 'edit' && data.action !== 'archive' && data.action !== 'stock')
      err('invalid-argument', 'Unsupported action');
    if (data.action === 'stock') {
      const stock = stockInput(data);
      return postStock(ctx, tx, stock, await activeProduct(ctx, tx, stock.productId), uid);
    }
    const productId = documentId(data.productId);
    const { product, p } = await activeProduct(ctx, tx, productId);
    if (data.action === 'archive') {
      tx.update(product, { active: false, updatedAt: time() });
      return { productId };
    }
    const v = object(data.payload);
    const changes: Data = {};
    if (v.name !== undefined) changes.name = str(v.name);
    if (v.category !== undefined) changes.category = str(v.category);
    if (v.sellingPrice !== undefined) {
      const price = object(v.sellingPrice);
      if (price.currency !== p.sellingPrice.currency) err('invalid-argument', 'Currency mismatch');
      changes.sellingPrice = { currency: price.currency, minor: int(price.minor) };
    }
    if (!Object.keys(changes).length) err('invalid-argument', 'No editable fields');
    tx.update(product, { ...changes, updatedAt: time() });
    return { productId };
  });
