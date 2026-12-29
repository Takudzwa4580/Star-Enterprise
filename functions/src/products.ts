import { createHash, randomUUID } from 'node:crypto';
import { db } from './firebase';
import { FieldValue, type Transaction } from 'firebase-admin/firestore';
import { HttpsError, onCall, type CallableRequest } from 'firebase-functions/v2/https';

export const scope = { businessId: 'star', branchId: 'main' } as const;
const currencies = new Set(['USD', 'ZWL', 'ZiG']);
const units = new Set(['each', 'kg', 'g', 'litre', 'ml', 'pack', 'case']);
type Obj = Record<string, unknown>;

export function err(code: 'permission-denied' | 'invalid-argument' | 'already-exists' | 'failed-precondition', message: string): never {
  throw new HttpsError(code, message);
}

export function object(value: unknown): Obj {
  if (!value || typeof value !== 'object' || Array.isArray(value)) err('invalid-argument', 'Expected an object');
  return value as Obj;
}

function int(v: unknown, min = 0): number {
  if (!Number.isSafeInteger(v) || Number(v) < min) err('invalid-argument', 'Invalid amount or quantity');
  return Number(v);
}

export function str(v: unknown, max = 120): string {
  if (typeof v !== 'string' || !v.trim() || v.length > max || /\p{Cc}/u.test(v)) err('invalid-argument', 'Invalid text');
  return v.trim();
}

export function documentId(value: unknown) {
  const id = str(value, 128);
  if (id !== value || id.includes('/') || id === '.' || id === '..' || /^__.*__$/.test(id)) {
    err('invalid-argument', 'Invalid document ID');
  }
  return id;
}

export function hash(x: unknown) {
  return createHash('sha256').update(JSON.stringify(x)).digest('hex');
}

export function scoped(x: Obj | undefined) {
  return x?.businessId === scope.businessId && x.branchId === scope.branchId;
}

export async function authorize(uid: string, tx?: Transaction, owner = false) {
  const ref = db.collection('users').doc(uid);
  const x = (await (tx ? tx.get(ref) : ref.get())).data();
  if (!x || x.uid !== uid || !scoped(x) || x.active !== true ||
      (x.role !== 'owner' && (owner || x.role !== 'worker'))) {
    err('permission-denied', 'Active membership required');
  }
  return x;
}

function optionalCode(value: unknown) {
  return value === undefined || value === '' ? '' : str(value);
}

export function newProduct(p: Obj) {
  const unit = str(p.unit), currency = str(p.currency);
  if (!units.has(unit) || !currencies.has(currency)) err('invalid-argument', 'Unsupported unit or currency');
  return {
    name: str(p.name), category: str(p.category), unit, currency,
    sku: optionalCode(p.sku), barcode: optionalCode(p.barcode),
    buyingMinor: int(p.buyingMinor), sellingMinor: int(p.sellingMinor), quantityMilli: int(p.quantityMilli),
    minimumStockMilli: int(p.minimumStockMilli === undefined ? 0 : p.minimumStockMilli),
  };
}

function totalMinor(unitMinor: number, qtyMilli: number) {
  return int(Number((BigInt(unitMinor) * BigInt(qtyMilli) + 500n) / 1000n));
}

export async function create(tx: Transaction, p: ReturnType<typeof newProduct>, submitter: string,
  reviewer = submitter, approvalRequestId?: string) {
  const sku = p.sku || `SE-${randomUUID().slice(0, 8).toUpperCase()}`;
  const key = (k: string, v: string) => db.collection('productKeys').doc(hash([k, v.toLocaleLowerCase('en')]));
  const keys = [key('sku', sku)];
  if (p.barcode) keys.push(key('barcode', p.barcode));
  if ((await tx.getAll(...keys)).some(snapshot => snapshot.exists)) err('already-exists', 'SKU or barcode already exists');

  const product = db.collection('products').doc();
  const id = product.id, at = FieldValue.serverTimestamp();
  const { name, barcode, category, unit, currency, sellingMinor, buyingMinor, quantityMilli, minimumStockMilli } = p;
  const valuationMinor = totalMinor(buyingMinor, quantityMilli);
  const link = approvalRequestId ? { approvalRequestId } : {};
  for (const ref of keys) tx.create(ref, { ...scope, productId: id });
  tx.create(product, {
    ...scope, id, name, sku, barcode, category, unit, sellingPrice: { currency, minor: sellingMinor },
    quantityMilli, minimumStockMilli, active: true, createdAt: at, updatedAt: at,
  });
  tx.create(db.doc(`productFinancials/${id}`), {
    ...scope, productId: id, currency, averageCostMicros: (BigInt(buyingMinor) * 10000n).toString(),
    quantityMilli, valuationMinor, value: { currency, minor: valuationMinor }, updatedAt: at,
  });
  if (quantityMilli) {
    const purchase = db.collection('stockPurchases').doc(), movement = db.collection('stockMovements').doc();
    tx.create(purchase, {
      ...scope, ...link, id: purchase.id, productId: id, quantityMilli, buyingMinor, currency,
      totalMinor: valuationMinor, paymentStatus: 'opening', submittedByUid: submitter, approvedByUid: reviewer, createdAt: at,
    });
    tx.create(movement, {
      ...scope, ...link, id: movement.id, productId: id, type: 'OPENING', quantityBeforeMilli: 0,
      quantityAddedMilli: quantityMilli, quantityAfterMilli: quantityMilli, referenceId: purchase.id,
      actorUid: reviewer, createdAt: at,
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
  if (!currencies.has(currency) || (paymentStatus !== 'paid' && paymentStatus !== 'unpaid')
      || !/^\d{4}-\d{2}-\d{2}$/.test(purchaseDate) || !Number.isFinite(Date.parse(purchaseDate))
      || new Date(purchaseDate).toISOString().slice(0, 10) !== purchaseDate) {
    err('invalid-argument', 'Invalid stock purchase');
  }
  return { productId: documentId(data.productId), quantityMilli, buyingMinor, currency, paymentStatus, purchaseDate };
}

export async function postStock(tx: Transaction, input: ReturnType<typeof stockInput>,
  current: Awaited<ReturnType<typeof activeProduct>>, uid: string, submitter = uid, approvalRequestId?: string) {
  const { product, p } = current;
  const { productId, quantityMilli: quantity, buyingMinor, currency, paymentStatus, purchaseDate } = input;
  const at = FieldValue.serverTimestamp();
  const link = approvalRequestId ? { approvalRequestId } : {};
  const financial = db.doc(`productFinancials/${productId}`);
  const f = (await tx.get(financial)).data();
  const before = int(p.quantityMilli);
  if (!f || f.businessId !== scope.businessId || f.branchId !== scope.branchId
      || f.currency !== currency || p.sellingPrice.currency !== currency || f.quantityMilli !== before) {
    err('failed-precondition', 'Product or currency unavailable');
  }
  const quantityMilli = int(before + quantity);
  const denominator = BigInt(quantityMilli);
  const weighted = BigInt(f.averageCostMicros) * BigInt(before)
    + BigInt(buyingMinor) * 10000n * BigInt(quantity);
  const average = (weighted + denominator / 2n) / denominator;
  const averageCostMicros = average.toString();
  // 10,000 micros per minor unit and 1,000 milli-units per unit. Round half up.
  const valuationMinor = int(Number((weighted + 5000000n) / 10000000n));
  const total = totalMinor(buyingMinor, quantity);
  const purchase = db.collection('stockPurchases').doc();
  const movement = db.collection('stockMovements').doc();
  tx.update(product, { quantityMilli, updatedAt: at });
  tx.update(financial, { quantityMilli, averageCostMicros, valuationMinor, value: { currency, minor: valuationMinor }, updatedAt: at });
  tx.create(purchase, {
    ...scope, id: purchase.id, productId, quantityMilli: quantity, buyingMinor, currency,
    totalMinor: total, paymentStatus, purchaseDate, submittedByUid: submitter, ...link, approvedByUid: uid, createdAt: at,
  });
  tx.create(movement, {
    ...scope, id: movement.id, productId, type: 'PURCHASE', quantityBeforeMilli: before,
    quantityAddedMilli: quantity, quantityAfterMilli: quantityMilli, referenceId: purchase.id,
    actorUid: uid, ...link, createdAt: at,
  });
  const paid = paymentStatus === 'paid';
  tx.create(db.collection(paid ? 'financialTransactions' : 'creditors').doc(), {
    ...scope, type: paid ? 'INVENTORY_PURCHASE' : 'INVENTORY_PAYABLE',
    status: paid ? 'BLOCKED_UNCONFIGURED_ACCOUNT' : 'BLOCKED_UNIDENTIFIED_CREDITOR',
    purchaseId: purchase.id, amount: { currency, minor: total }, createdAt: at,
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

  return db.runTransaction(async tx => {
    await authorize(uid, tx, true);
    const previous = (await tx.get(audit)).data();
    if (previous) {
      if (previous.fingerprint !== fingerprint) err('already-exists', 'Request ID reused');
      return previous.result;
    }
    const at = FieldValue.serverTimestamp();
    function record(result: Obj) {
      tx.create(audit, {
        ...scope, actorUid: uid, action: `product.${action}`, productId: result.productId,
        fingerprint, result, createdAt: at,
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
