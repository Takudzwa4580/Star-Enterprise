import { doc } from 'firebase/firestore';
import { authorize, digest, documentId, err, fields, optional, ownerCommand, read, scope, scoped, str, time, transact, type Context } from './core';

// A login whose profile could not be saved yet, so retrying does not report a duplicate.
const created = new Map<string, string>();

export async function manageWorker(ctx: Context, input: unknown) {
  await transact(ctx, (tx) => authorize(ctx, tx, true));
  const data = fields(input, ['requestId', 'action', 'uid', 'name', 'phone', 'email', 'active']);
  if (data.action === 'create') {
    const name = str(data.name, 100);
    const phone = optional(data.phone, 32);
    const email = str(data.email, 254).toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) err('invalid-argument', 'Invalid worker details.');
    // A completed request must not try to register the email again.
    const key = await digest(['worker', ctx.auth.currentUser!.uid, str(data.requestId)]);
    const done = await transact(ctx, async (tx) => (await tx.get(doc(ctx.db, 'auditLogs', key))).exists());
    const uid = done ? '' : (created.get(email) ?? (await ctx.createLogin(email, name)));
    if (uid) created.set(email, uid);
    const result = await ownerCommand(ctx, 'worker', { requestId: data.requestId, action: 'create', name, phone, email }, async (tx, _, actorUid) => {
      tx.set(doc(ctx.db, 'users', uid), {
        ...scope, uid, role: 'worker', active: true, email, name, phone, createdAt: time(), createdBy: actorUid,
      });
      return { uid };
    });
    created.delete(email);
    return result;
  }
  return ownerCommand(ctx, 'worker', data, async (tx, _, actorUid) => {
    const uid = documentId(data.uid);
    const changes =
      data.action === 'status' && typeof data.active === 'boolean'
        ? { active: data.active }
        : data.action === 'update'
          ? { name: str(data.name, 100), phone: optional(data.phone, 32) }
          : err('invalid-argument', 'Invalid worker details.');
    const ref = doc(ctx.db, 'users', uid);
    const worker = await read(tx, ref);
    if (!worker || !scoped(worker) || worker.uid !== uid || worker.role !== 'worker') err('permission-denied', 'Worker unavailable');
    tx.update(ref, { ...changes, updatedAt: time(), updatedBy: actorUid });
    return { uid };
  });
}
