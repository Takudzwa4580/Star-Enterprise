import { randomUUID } from 'node:crypto';
import { db } from './firebase';
import { FieldValue, type Transaction } from 'firebase-admin/firestore';
import { onCall, type CallableRequest } from 'firebase-functions/v2/https';
import { authorize, documentId, err, hash, int, object, scope, scoped, str } from './trusted';
import { settlementInput, settle, convert } from './finance';

const currencies = new Set(['USD', 'ZiG']);
const units = new Set(['each', 'kg', 'g', 'litre', 'ml', 'pack', 'case']);
type Obj = Record<string, unknown>;

function optionalCode(value: unknown) {
  return value === undefined || value === '' ? '' : str(value);
}

export function newProduct(p: Obj) {
  const unit = str(p.unit),
    currency = str(p.currency);
  if (!units.has(unit) || !currencies.has(currency)) err('invalid-argument', 'Unsupported unit or currency');
  return {
    name: str(p.name),
    category: str(p.category),
    unit,
    currency,
    sku: optionalCode(p.sku),
    barcode: optionalCode(p.barcode),
    buyingMinor: int(p.buyingMinor),
    sellingMinor: int(p.sellingMinor),
    quantityMilli: int(p.quantityMilli),
    minimumStockMilli: int(p.minimumStockMilli === undefined ? 0 : p.minimumStockMilli),
  };
}

export function roundedRatio(numerator: bigint, denominator: bigint) {
  return (numerator + denominator / 2n) / denominator;
}

// S04A stored ZiG recognition amounts on purchases before sales existed.
// Recover only a complete, scoped pool. Never substitute the checkout rate.
export async function carryingUsd(tx: Transaction, productId: string, f: FirebaseFirestore.DocumentData) {
  if (f.currency === 'USD') return int(f.valuationMinor);
  if (f.valuationUsdMinor !== undefined) return int(f.valuationUsdMinor);
  if (f.quantityMilli === 0 && f.valuationMinor === 0) return 0;
  const history = await tx.get(
    db.collection('stockPurchases').where('productId', '==', productId).limit(101),
  );
  let quantity = 0,
    usd = 0;
  for (const row of history.docs) {
    const purchase = row.data();
    if (!scoped(purchase) || purchase.currency !== 'ZiG' || !purchase.rate?.version || history.size > 100)
      err('failed-precondition', 'Inventory unavailable.');
    quantity = int(quantity + int(purchase.quantityMilli, 1));
    usd = int(usd + int(purchase.usdMinor, 1));
  }
  if (quantity !== f.quantityMilli) err('failed-precondition', 'Inventory unavailable.');
  return usd;
}

export function totalMinor(unitMinor: number, qtyMilli: number) {
  return int(Number((BigInt(unitMinor) * BigInt(qtyMilli) + 500n) / 1000n));
}

export async function create(
  tx: Transaction,
  p: ReturnType<typeof newProduct>,
  submitter: string,
  reviewer = submitter,
  approvalRequestId?: string,
) {
  const sku = p.sku || `SE-${randomUUID().slice(0, 8).toUpperCase()}`;
  const key = (k: string, v: string) =>
    db.collection('productKeys').doc(hash([k, v.toLocaleLowerCase('en')]));
  const keys = [key('sku', sku)];
  if (p.barcode) keys.push(key('barcode', p.barcode));
  if ((await tx.getAll(...keys)).some((snapshot) => snapshot.exists))
    err('already-exists', 'SKU or barcode already exists');

  const product = db.collection('products').doc();
  const id = product.id,
    at = FieldValue.serverTimestamp();
  const {
    name,
    barcode,
    category,
    unit,
    currency,
    sellingMinor,
    buyingMinor,
    quantityMilli,
    minimumStockMilli,
  } = p;
  const valuationMinor = totalMinor(buyingMinor, quantityMilli);
  const link = approvalRequestId ? { approvalRequestId } : {};
  const openingFx: { usdMinor?: number } =
    quantityMilli && currency === 'ZiG' ? await convert(tx, { currency, minor: valuationMinor }) : {};
  for (const ref of keys) tx.create(ref, { ...scope, productId: id });
  tx.create(product, {
    ...scope,
    id,
    name,
    sku,
    barcode,
    category,
    unit,
    sellingPrice: { currency, minor: sellingMinor },
    quantityMilli,
    minimumStockMilli,
    active: true,
    createdAt: at,
    updatedAt: at,
  });
  tx.create(db.doc(`productFinancials/${id}`), {
    ...scope,
    productId: id,
    currency,
    averageCostMicros: (BigInt(buyingMinor) * 10000n).toString(),
    quantityMilli,
    valuationMinor,
    valuationUsdMinor: openingFx.usdMinor ?? valuationMinor,
    value: { currency, minor: valuationMinor },
    updatedAt: at,
  });
  if (quantityMilli) {
    const purchase = db.collection('stockPurchases').doc(),
      movement = db.collection('stockMovements').doc();
    tx.create(purchase, {
      ...scope,
      ...link,
      id: purchase.id,
      productId: id,
      quantityMilli,
      buyingMinor,
      currency,
      ...openingFx,
      totalMinor: valuationMinor,
      paymentStatus: 'opening',
      submittedByUid: submitter,
      approvedByUid: reviewer,
      createdAt: at,
    });
    tx.create(movement, {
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
      createdAt: at,
    });
  }
  return id;
}

export async function activeProduct(tx: Transaction, productId: string) {
  const product = db.collection('products').doc(productId);
  const p = (await tx.get(product)).data();
  if (p?.active !== true || !scoped(p)) err('failed-precondition', 'Product unavailable');
  return { product, p };
}

export function stockInput(data: Obj) {
  const quantityMilli = int(data.quantityMilli, 1);
  const buyingMinor = int(data.buyingMinor);
  const currency = str(data.currency, 3);
  const paymentStatus = data.paymentStatus;
  const purchaseDate = str(data.purchaseDate, 10);
  if (
    !currencies.has(currency) ||
    (paymentStatus !== 'paid' && paymentStatus !== 'unpaid') ||
    !/^\d{4}-\d{2}-\d{2}$/.test(purchaseDate) ||
    !Number.isFinite(Date.parse(purchaseDate)) ||
    new Date(purchaseDate).toISOString().slice(0, 10) !== purchaseDate
  ) {
    err('invalid-argument', 'Invalid stock purchase');
  }
  int(totalMinor(buyingMinor, quantityMilli), 1);
  return {
    productId: documentId(data.productId),
    quantityMilli,
    buyingMinor,
    currency,
    ...settlementInput(data, paymentStatus),
    purchaseDate,
  };
}

export async function postStock(
  tx: Transaction,
  input: ReturnType<typeof stockInput>,
  current: Awaited<ReturnType<typeof activeProduct>>,
  uid: string,
  submitter = uid,
  approvalRequestId?: string,
) {
  const { product, p } = current;
  const { productId, quantityMilli: quantity, buyingMinor, currency, paymentStatus, purchaseDate } = input;
  const at = FieldValue.serverTimestamp();
  const link = approvalRequestId ? { approvalRequestId } : {};
  const financial = db.doc(`productFinancials/${productId}`);
  const f = (await tx.get(financial)).data();
  const before = int(p.quantityMilli);
  if (
    !f ||
    f.businessId !== scope.businessId ||
    f.branchId !== scope.branchId ||
    f.currency !== currency ||
    p.sellingPrice.currency !== currency ||
    f.quantityMilli !== before
  ) {
    err('failed-precondition', 'Product or currency unavailable');
  }
  const quantityMilli = int(before + quantity);
  const denominator = BigInt(quantityMilli);
  const weighted =
    BigInt(f.averageCostMicros) * BigInt(before) + BigInt(buyingMinor) * 10000n * BigInt(quantity);
  const average = roundedRatio(weighted, denominator);
  const averageCostMicros = average.toString();
  // Carry posted amounts, including prior fractional rounding, across restocks.
  const total = totalMinor(buyingMinor, quantity);
  const valuationMinor = int(int(f.valuationMinor) + total);
  const previousUsd = await carryingUsd(tx, productId, f);
  const purchase = db.collection('stockPurchases').doc();
  const movement = db.collection('stockMovements').doc();
  const settlement = await settle(tx, purchase.id, { currency, minor: total }, input, uid);
  tx.update(product, { quantityMilli, updatedAt: at });
  tx.update(financial, {
    quantityMilli,
    averageCostMicros,
    valuationMinor,
    valuationUsdMinor: int(previousUsd + settlement.usdMinor),
    value: { currency, minor: valuationMinor },
    updatedAt: at,
  });
  tx.create(purchase, {
    ...scope,
    id: purchase.id,
    productId,
    quantityMilli: quantity,
    buyingMinor,
    currency,
    totalMinor: total,
    ...settlement,
    paymentStatus,
    purchaseDate,
    submittedByUid: submitter,
    ...link,
    approvedByUid: uid,
    createdAt: at,
  });
  tx.create(movement, {
    ...scope,
    id: movement.id,
    productId,
    type: 'PURCHASE',
    quantityBeforeMilli: before,
    quantityAddedMilli: quantity,
    quantityAfterMilli: quantityMilli,
    referenceId: purchase.id,
    actorUid: uid,
    ...link,
    createdAt: at,
  });
  return { purchaseId: purchase.id, productId, quantityMilli, averageCostMicros };
}

export const manageProduct = onCall(async (req: CallableRequest<Obj>) => {
  const uid = req.auth?.uid;
  if (!uid) err('permission-denied', 'Sign in required');
  await authorize(uid, undefined, true);
  const data = object(req.data);
  const action = data.action;
  const requestId = str(data.requestId);
  const audit = db.doc(`auditLogs/${hash([uid, requestId])}`);
  const fingerprint = hash(data);

  return db.runTransaction(async (tx) => {
    await authorize(uid, tx, true);
    const previous = (await tx.get(audit)).data();
    if (previous) {
      if (!scoped(previous) || previous.actorUid !== uid) err('permission-denied', 'Invalid operation scope');
      if (previous.fingerprint !== fingerprint) err('already-exists', 'Request ID reused');
      return previous.result;
    }
    const at = FieldValue.serverTimestamp();
    function record(result: Obj) {
      tx.create(audit, {
        ...scope,
        actorUid: uid,
        action: `product.${action}`,
        productId: result.productId,
        fingerprint,
        result,
        createdAt: at,
      });
      return result;
    }

    if (action === 'create') {
      const payload = object(data.payload);
      const productId = await create(tx, newProduct(payload), uid);
      return record({ productId });
    }
    if (action !== 'edit' && action !== 'archive' && action !== 'stock') {
      err('invalid-argument', 'Unsupported action');
    }
    const productId = documentId(data.productId);
    const { product, p } = await activeProduct(tx, productId);
    if (action === 'archive') {
      tx.update(product, { active: false, updatedAt: at });
      return record({ productId });
    }
    if (action === 'edit') {
      const v = object(data.payload);
      const changes: Obj = {};
      if (v.name !== undefined) changes.name = str(v.name);
      if (v.category !== undefined) changes.category = str(v.category);
      if (v.sellingPrice !== undefined) {
        const price = object(v.sellingPrice);
        if (price.currency !== p.sellingPrice.currency) err('invalid-argument', 'Currency mismatch');
        changes.sellingPrice = { currency: price.currency, minor: int(price.minor) };
      }
      if (!Object.keys(changes).length) err('invalid-argument', 'No editable fields');
      tx.update(product, { ...changes, updatedAt: at });
      return record({ productId });
    }

    return record(await postStock(tx, stockInput(data), { product, p }, uid));
  });
});
