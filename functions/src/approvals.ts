import { FieldValue, type Transaction } from 'firebase-admin/firestore';
import { onCall } from 'firebase-functions/v2/https';
import { convert } from './finance';
import { expenseInput, postExpense } from './operations';
import { db } from './firebase';
import { activeProduct, create, newProduct, postStock, stockInput, totalMinor } from './products';
import { authorize, documentId, err, fields, hash, object, scope, scoped, str } from './trusted';

function proposal(type: unknown, value: unknown) {
  if (type === 'NEW_PRODUCT') {
    const payload = newProduct(
      fields(value, [
        'name',
        'category',
        'unit',
        'currency',
        'sku',
        'barcode',
        'buyingMinor',
        'sellingMinor',
        'quantityMilli',
        'minimumStockMilli',
      ]),
    );
    return { type, payload } as const;
  }
  if (type === 'ADD_STOCK') {
    const data = fields(value, [
      'productId',
      'quantityMilli',
      'currency',
      'buyingMinor',
      'paymentStatus',
      'purchaseDate',
      'notes',
      'accountId',
      'creditorId',
      'creditorName',
      'dueDate',
    ]);
    const notes = data.notes === undefined || data.notes === '' ? '' : str(data.notes, 500);
    return { type, payload: { ...stockInput(data), notes } } as const;
  }
  if (type === 'EXPENSE') return { type, payload: expenseInput(value) } as const;
  err('invalid-argument', 'Unsupported proposal');
}

function notify(tx: Transaction, recipientUid: string, requestId: string, requestType: string, type: string) {
  tx.create(db.collection('notifications').doc(), {
    ...scope,
    recipientUid,
    requestId,
    requestType,
    type,
    readAt: null,
    createdAt: FieldValue.serverTimestamp(),
  });
}

export const submitProductRequest = onCall(async (req) => {
  const uid = req.auth?.uid;
  if (!uid) err('permission-denied', 'Sign in required');
  const data = fields(req.data, ['requestId', 'type', 'payload']);
  const command = proposal(data.type, data.payload);
  const id = hash([uid, str(data.requestId)]);
  const ref = db.collection('approvalRequests').doc(id);
  const privateRef = db.collection('approvalDetails').doc(id);
  const fingerprint = hash(command);

  return db.runTransaction(async (tx) => {
    if ((await authorize(uid, tx)).role !== 'worker') err('permission-denied', 'Worker submission only');
    const [existing, details] = await tx.getAll(ref, privateRef);
    const prior = existing.data();
    if (prior) {
      if (
        !scoped(prior) ||
        prior.submittedByUid !== uid ||
        !scoped(details.data()) ||
        details.get('fingerprint') !== fingerprint
      )
        err('already-exists', 'Request ID reused');
      return { id, status: prior.status };
    }

    if (command.type === 'ADD_STOCK') {
      const { p } = await activeProduct(tx, command.payload.productId);
      if (p.sellingPrice.currency !== command.payload.currency)
        err('failed-precondition', 'Currency mismatch');
    }
    const cost =
      command.type === 'EXPENSE'
        ? command.payload.amountMinor
        : totalMinor(command.payload.buyingMinor, command.payload.quantityMilli);
    if (command.payload.currency === 'ZiG' && cost) await convert(tx, { currency: 'ZiG', minor: cost });
    const owners = await tx.get(
      db
        .collection('users')
        .where('businessId', '==', scope.businessId)
        .where('branchId', '==', scope.branchId)
        .where('role', '==', 'owner')
        .where('active', '==', true),
    );
    const recipients = owners.docs.filter((doc) => doc.id === doc.get('uid'));
    if (!recipients.length) err('failed-precondition', 'No active reviewer');

    const at = FieldValue.serverTimestamp();
    const payload: Record<string, unknown> = { ...command.payload };
    const buyingMinor = command.type === 'EXPENSE' ? null : command.payload.buyingMinor;
    delete payload.buyingMinor;
    const accountId =
      command.type === 'EXPENSE' ||
      (command.type === 'ADD_STOCK' && command.payload.paymentStatus === 'paid')
        ? command.payload.accountId
        : null;
    Reflect.deleteProperty(payload, 'accountId');
    const creditor =
      command.type === 'ADD_STOCK' && command.payload.paymentStatus === 'unpaid'
        ? {
            creditorId: command.payload.creditorId,
            creditorName: command.payload.creditorName,
            dueDate: command.payload.dueDate,
          }
        : null;
    if (creditor) for (const key of Object.keys(creditor)) Reflect.deleteProperty(payload, key);
    tx.create(privateRef, { ...scope, accountId, creditor, buyingMinor, fingerprint, createdAt: at });
    tx.create(ref, {
      ...scope,
      id,
      type: command.type,
      payload,
      submittedByUid: uid,
      submittedAt: at,
      createdAt: at,
      status: 'PENDING',
    });
    for (const owner of recipients) notify(tx, owner.id, id, command.type, 'REQUEST_SUBMITTED');
    return { id, status: 'PENDING' };
  });
});

export const reviewApproval = onCall(async (req) => {
  const uid = req.auth?.uid;
  if (!uid) err('permission-denied', 'Sign in required');
  const data = fields(req.data, ['requestId', 'action', 'reason', 'notes']);
  const id = documentId(data.requestId);
  const action = data.action;
  if (action !== 'approve' && action !== 'reject') err('invalid-argument', 'Invalid action');
  const reason = action === 'reject' ? str(data.reason, 500) : null;
  if ((reason !== null && reason.length < 3) || (action === 'approve' && data.reason !== undefined)) {
    err('invalid-argument', 'Provide a reason only for rejection, at least three characters');
  }
  const notes = data.notes === undefined || data.notes === '' ? null : str(data.notes, 500);
  const reviewFingerprint = hash([uid, action, reason, notes]);
  const ref = db.collection('approvalRequests').doc(id);
  const privateRef = db.collection('approvalDetails').doc(id);

  return db.runTransaction(async (tx) => {
    await authorize(uid, tx, true);
    const [request, details] = await tx.getAll(ref, privateRef);
    const r = request.data(),
      d = details.data();
    if (
      !r ||
      !d ||
      !scoped(r) ||
      !scoped(d) ||
      r.id !== id ||
      !['NEW_PRODUCT', 'ADD_STOCK', 'EXPENSE'].includes(r.type)
    )
      err('failed-precondition', 'Request unavailable');
    const status = action === 'approve' ? 'APPROVED' : 'REJECTED';
    if (r.status !== 'PENDING') {
      if (r.status === status && d.reviewFingerprint === reviewFingerprint) {
        return { status, productId: r.resultProductId };
      }
      err('failed-precondition', 'Already reviewed');
    }
    const submitter = documentId(r.submittedByUid);
    const worker = (await tx.get(db.collection('users').doc(submitter))).data();
    if (
      !worker ||
      !scoped(worker) ||
      worker.uid !== submitter ||
      worker.role !== 'worker' ||
      (action === 'approve' && worker.active !== true)
    )
      err('failed-precondition', 'Worker unavailable');

    let productId: string | null = null;
    if (action === 'approve') {
      const command = proposal(r.type, {
        ...object(r.payload),
        ...d.creditor,
        ...(d.accountId ? { accountId: d.accountId } : {}),
        ...(r.type === 'EXPENSE' ? {} : { buyingMinor: d.buyingMinor }),
      });
      if (command.type === 'NEW_PRODUCT') {
        productId = await create(tx, command.payload, submitter, uid, id);
      } else if (command.type === 'EXPENSE') {
        await postExpense(tx, command.payload, uid, submitter, id);
      } else {
        productId = command.payload.productId;
        const current = await activeProduct(tx, productId);
        await postStock(tx, command.payload, current, uid, submitter, id);
      }
    }
    const reviewedAt = FieldValue.serverTimestamp();
    tx.update(privateRef, { reviewFingerprint, notes });
    tx.update(ref, {
      status,
      reviewedByUid: uid,
      reviewedAt,
      rejectionReason: reason,
      resultProductId: productId,
    });
    notify(tx, submitter, id, r.type, 'REQUEST_' + status);
    return { status, productId };
  });
});

export const markNotificationRead = onCall(async (req) => {
  const uid = req.auth?.uid;
  if (!uid) err('permission-denied', 'Sign in required');
  const data = fields(req.data, ['notificationId']);
  const ref = db.collection('notifications').doc(documentId(data.notificationId));
  return db.runTransaction(async (tx) => {
    await authorize(uid, tx);
    const message = (await tx.get(ref)).data();
    if (!message || !scoped(message) || message.recipientUid !== uid)
      err('permission-denied', 'Private notification');
    if (message.readAt == null) tx.update(ref, { readAt: FieldValue.serverTimestamp() });
    return { read: true };
  });
});
