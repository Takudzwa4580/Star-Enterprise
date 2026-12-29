import { collection, doc, type Transaction } from 'firebase/firestore';
import { convert } from './finance';
import { authorize, digest, documentId, err, fields, object, optional, read, scope, scoped, signedIn, str, time, transact, type Context, type Data } from './core';
import { totalMinor } from './money';
import { expenseInput, postExpense } from './operations';
import { postSales } from './posting';
import { activeProduct, create, newProduct, postStock, stockInput } from './products';

/** Shared inbox. Workers cannot list owners, so requests are addressed to all of them. */
export const OWNERS = 'owners';

function proposal(type: unknown, value: unknown) {
  if (type === 'NEW_PRODUCT')
    return {
      type,
      payload: newProduct(
        fields(value, ['name', 'category', 'unit', 'currency', 'sku', 'barcode', 'buyingMinor', 'sellingMinor', 'quantityMilli', 'minimumStockMilli']),
      ),
    } as const;
  if (type === 'ADD_STOCK') {
    const data = fields(value, [
      'productId', 'quantityMilli', 'currency', 'buyingMinor', 'paymentStatus', 'purchaseDate', 'notes', 'accountId', 'creditorId', 'creditorName', 'dueDate',
    ]);
    return { type, payload: { ...stockInput(data), notes: optional(data.notes) } } as const;
  }
  if (type === 'EXPENSE') return { type, payload: expenseInput(value) } as const;
  err('invalid-argument', 'Unsupported proposal');
}

function notify(ctx: Context, tx: Transaction, recipientUid: string, requestId: string, requestType: string, type: string) {
  tx.set(doc(collection(ctx.db, 'notifications')), {
    ...scope, recipientUid, requestId, requestType, type, readAt: null, createdAt: time(),
  });
}

export async function submitProductRequest(ctx: Context, input: unknown) {
  const uid = signedIn(ctx);
  const data = fields(input, ['requestId', 'type', 'payload']);
  const requestId = str(data.requestId);
  await transact(ctx, async (tx) => {
    if ((await authorize(ctx, tx)).role !== 'worker') err('permission-denied', 'Worker submission only');
  });
  const command = proposal(data.type, data.payload);
  const id = await digest([uid, requestId]);
  const fingerprint = await digest(command);
  const ref = doc(ctx.db, 'approvalRequests', id);
  return transact(ctx, async (tx) => {
    await authorize(ctx, tx);
    const prior = (await tx.get(ref)).data();
    if (prior) {
      if (prior.submittedByUid !== uid || prior.fingerprint !== fingerprint) err('already-exists', 'Request ID reused');
      return { id, status: prior.status as string };
    }
    if (command.type === 'ADD_STOCK') {
      const { p } = await activeProduct(ctx, tx, command.payload.productId);
      if (p.sellingPrice.currency !== command.payload.currency) err('failed-precondition', 'Currency mismatch');
    }
    const cost =
      command.type === 'EXPENSE'
        ? command.payload.amountMinor
        : totalMinor(command.payload.buyingMinor, command.payload.quantityMilli);
    if (command.payload.currency === 'ZiG' && cost) await convert(ctx, tx, { currency: 'ZiG', minor: cost });

    // Costs, accounts and creditors go to a record only the owner can read back.
    const hidden = ['buyingMinor', 'accountId', 'creditorId', 'creditorName', 'dueDate'];
    const entries = Object.entries(command.payload);
    const payload = Object.fromEntries(entries.filter(([key]) => !hidden.includes(key)));
    const terms = Object.fromEntries(entries.filter(([key]) => hidden.includes(key)));
    const { creditorId, creditorName, dueDate = null } = terms;
    tx.set(ref, {
      ...scope,
      id,
      type: command.type,
      payload,
      submittedByUid: uid,
      submittedAt: time(),
      createdAt: time(),
      status: 'PENDING',
      fingerprint,
    });
    tx.set(doc(ctx.db, 'approvalDetails', id), {
      ...scope,
      buyingMinor: terms.buyingMinor ?? null,
      accountId: terms.accountId ?? null,
      creditor: creditorId ? { creditorId, creditorName, dueDate } : null,
      createdAt: time(),
    });
    notify(ctx, tx, OWNERS, id, command.type, 'REQUEST_SUBMITTED');
    return { id, status: 'PENDING' };
  });
}

export async function reviewApproval(ctx: Context, input: unknown) {
  signedIn(ctx);
  await transact(ctx, (tx) => authorize(ctx, tx, true));
  const data = fields(input, ['requestId', 'action', 'reason', 'notes']);
  const id = documentId(data.requestId);
  const action = data.action;
  if (action !== 'approve' && action !== 'reject') err('invalid-argument', 'Invalid action');
  const reason = action === 'reject' ? str(data.reason, 500) : null;
  if ((reason !== null && reason.length < 3) || (action === 'approve' && data.reason !== undefined))
    err('invalid-argument', 'Provide a reason only for rejection, at least three characters');
  const notes = optional(data.notes) || null;
  const reviewFingerprint = await digest([signedIn(ctx), action, reason, notes]);
  const ref = doc(ctx.db, 'approvalRequests', id);
  const privateRef = doc(ctx.db, 'approvalDetails', id);
  if (action === 'approve') await postSales(ctx);
  return transact(ctx, async (tx) => {
    const { uid } = await authorize(ctx, tx, true);
    const r = await read(tx, ref);
    const d = await read(tx, privateRef);
    if (!r || !d || !scoped(r) || !scoped(d) || r.id !== id || !['NEW_PRODUCT', 'ADD_STOCK', 'EXPENSE'].includes(r.type))
      err('failed-precondition', 'Request unavailable');
    const status = action === 'approve' ? 'APPROVED' : 'REJECTED';
    if (r.status !== 'PENDING') {
      if (r.status === status && d.reviewFingerprint === reviewFingerprint)
        return { status, productId: (r.resultProductId ?? null) as string | null };
      err('failed-precondition', 'Already reviewed');
    }
    const submitter = documentId(r.submittedByUid);
    const worker = await read(tx, doc(ctx.db, 'users', submitter));
    if (!worker || !scoped(worker) || worker.uid !== submitter || worker.role !== 'worker' || (action === 'approve' && worker.active !== true))
      err('failed-precondition', 'Worker unavailable');
    let productId: string | null = null;
    if (action === 'approve') {
      const payload: Data = { ...object(r.payload), ...(d.creditor ?? {}) };
      if (d.accountId) payload.accountId = d.accountId;
      if (r.type !== 'EXPENSE') payload.buyingMinor = d.buyingMinor;
      const command = proposal(r.type, payload);
      if (command.type === 'NEW_PRODUCT') productId = await create(ctx, tx, command.payload, submitter, uid, id);
      else if (command.type === 'EXPENSE') await postExpense(ctx, tx, command.payload, uid, submitter, id);
      else {
        productId = command.payload.productId;
        await postStock(ctx, tx, command.payload, await activeProduct(ctx, tx, productId), uid, submitter, id);
      }
    }
    tx.update(privateRef, { reviewFingerprint, notes });
    tx.update(ref, { status, reviewedByUid: uid, reviewedAt: time(), rejectionReason: reason, resultProductId: productId });
    notify(ctx, tx, submitter, id, r.type, 'REQUEST_' + status);
    return { status, productId };
  });
}

export async function markNotificationRead(ctx: Context, input: unknown) {
  const data = fields(input, ['notificationId']);
  const ref = doc(ctx.db, 'notifications', documentId(data.notificationId));
  return transact(ctx, async (tx) => {
    const { uid, role } = await authorize(ctx, tx);
    const message = await read(tx, ref);
    if (!message || !scoped(message) || (message.recipientUid !== uid && !(role === 'owner' && message.recipientUid === OWNERS)))
      err('permission-denied', 'Private notification');
    if (message.readAt == null) tx.update(ref, { readAt: time() });
    return { read: true };
  });
}
