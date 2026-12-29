import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { client, db, denied, rows } from './emulator-client.mjs';

const owner = await client('owner'),
  worker = await client('worker1'),
  peer = await client('worker2'),
  guest = await client('guest');
const today = new Date(Date.now() + 2 * 3600_000).toISOString().slice(0, 10);
const id = () => randomUUID();
const fails = (p, code) => assert.rejects(p, { code: code });
const expense = (changes = {}) => ({
  requestId: id(),
  description: 'Packaging bags',
  amountMinor: 1250,
  currency: 'USD',
  accountId: 'USD_CASH',
  expenseDate: today,
  ...changes,
});
const record = (data, c = owner) => c.call('recordExpense', data);
const creditor = (data, c = owner) => c.call('manageCreditor', { requestId: id(), ...data });
const debt = (changes = {}) =>
  creditor({
    action: 'add',
    creditorName: 'Mbare Wholesalers',
    description: 'Opening debt',
    currency: 'USD',
    amountMinor: 1000,
    ...changes,
  });
const repay = (obligationId, amountMinor, changes = {}, c = owner) =>
  creditor({ action: 'repay', obligationId, amountMinor, accountId: 'USD_CASH', ...changes }, c);
const balance = async (account = 'USD_CASH') => (await owner.read('financialAccounts/' + account)).balanceMinor;
const setRate = (zigPerUsd) => owner.call('manageFinance', { action: 'setRate', requestId: id(), zigPerUsd });
const report = (from = today, to = today, c = owner) => c.call('getReport', { from, to });
const official = async () =>
  Promise.all(
    ['financialAccounts', 'financialTransactions', 'creditors', 'creditorRepayments', 'expenses', 'settings', 'auditLogs'].map(
      async (name) => (await db.collection(name).get()).docs.map((d) => [d.id, d.data()]),
    ),
  );

test('owner expense debits one account once, including concurrent retries', async () => {
  const before = await balance();
  const command = expense();
  const [a, b] = await Promise.all([record(command), record(command)]);
  assert.deepEqual(a, b);
  assert.equal(await balance(), before - 1250);
  const entries = await rows('financialTransactions', 'referenceId', a.expenseId);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].type, 'OPERATING_EXPENSE');
  assert.equal(entries[0].direction, 'DEBIT');
  await fails(record({ ...command, amountMinor: 1 }), 'already-exists');
  assert.equal(await balance(), before - 1250);
  await denied(worker.read('expenses/' + a.expenseId));
});

test('invalid, unaffordable and unauthorized commands change nothing', async () => {
  const { obligationId } = await debt();
  const before = await official();
  for (const bad of [
    { amountMinor: 0 },
    { amountMinor: -5 },
    { amountMinor: 1.5 },
    { currency: 'EUR' },
    { accountId: 'BANK' },
    { description: ' ' },
    { expenseDate: '2026-02-30' },
    { expenseDate: '2999-01-01' },
    { usdMinor: 1 },
  ])
    await fails(record(expense(bad)), 'invalid-argument');
  await fails(record(expense({ amountMinor: 99999999 })), 'failed-precondition');
  await fails(record(expense({ currency: 'ZiG' })), 'failed-precondition');
  for (const c of [worker, guest]) {
    await fails(record(expense(), c), 'permission-denied');
    await fails(repay(obligationId, 1, {}, c), 'permission-denied');
    await fails(report(today, today, c), 'permission-denied');
    await fails(c.call('updateSettings', { requestId: id(), businessName: 'X' }), 'permission-denied');
  }
  await fails(repay(obligationId, 1001), 'failed-precondition');
  await fails(repay(obligationId, 0), 'invalid-argument');
  await fails(repay('missing', 5), 'failed-precondition');
  await fails(creditor({ action: 'delete' }), 'invalid-argument');
  assert.deepEqual(await official(), before);
});

test('worker expense waits for approval, hides the account and posts once', async () => {
  const { requestId, ...payload } = expense({ amountMinor: 700, notes: 'Till roll' });
  const before = await balance();
  const submit = (c = worker) => c.call('submitProductRequest', { requestId, type: 'EXPENSE', payload });
  const request = await submit();
  assert.equal(request.status, 'PENDING');
  assert.deepEqual(await submit(), request);
  assert.equal(await balance(), before);
  const visible = await worker.read('approvalRequests/' + request.id);
  assert.equal(visible.payload.amountMinor, 700);
  assert.equal(visible.payload.accountId, undefined);
  await denied(peer.read('approvalRequests/' + request.id));
  const approve = () => owner.call('reviewApproval', { requestId: request.id, action: 'approve' });
  const results = await Promise.all([approve(), approve()]);
  assert.deepEqual(results[0], { status: 'APPROVED', productId: null });
  assert.deepEqual(results[1], results[0]);
  assert.equal(await balance(), before - 700);
  const posted = await rows('expenses', 'approvalRequestId', request.id);
  assert.equal(posted.length, 1);
  assert.equal(posted[0].submittedByUid, 'worker1');
  assert.equal(posted[0].approvedByUid, 'owner');
  assert.equal(posted[0].notes, 'Till roll');

  const second = await worker.call('submitProductRequest', { requestId: id(), type: 'EXPENSE', payload });
  await owner.call('reviewApproval', { requestId: second.id, action: 'reject', reason: 'Duplicate' });
  assert.equal(await balance(), before - 700);
  assert.deepEqual(await rows('expenses', 'approvalRequestId', second.id), []);
});

test('repayments reduce debt and cash together and never exceed the debt', async () => {
  const start = await balance();
  const { obligationId } = await debt();
  assert.equal(await balance(), start);
  const requestId = id();
  const [a, b] = await Promise.all([
    repay(obligationId, 400, { requestId }),
    repay(obligationId, 400, { requestId }),
  ]);
  assert.deepEqual(a, b);
  assert.equal(a.outstandingMinor, 600);
  const race = await Promise.allSettled([repay(obligationId, 600), repay(obligationId, 600)]);
  assert.equal(race.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal(await balance(), start - 1000);
  const settled = await owner.read('creditors/' + obligationId);
  assert.equal(settled.status, 'SETTLED');
  assert.equal(settled.outstanding.minor, 0);
  await fails(repay(obligationId, 1), 'failed-precondition');
  assert.equal((await rows('creditorRepayments', 'obligationId', obligationId)).length, 2);
  assert.deepEqual(await rows('expenses', 'obligationId', obligationId), []);
});

test('ZiG debt settles at the current rate and reports the exchange difference', async () => {
  await setRate('25');
  const { obligationId } = await debt({ currency: 'ZiG', amountMinor: 10000 });
  assert.equal((await owner.read('creditors/' + obligationId)).usdMinor, 400);
  await setRate('50');
  const before = await balance('USD_ONLINE');
  const online = { accountId: 'USD_ONLINE' };
  await repay(obligationId, 3333, online);
  await repay(obligationId, 6667, online);
  const list = await rows('creditorRepayments', 'obligationId', obligationId);
  const total = (field) => list.reduce((n, r) => n + r[field], 0);
  assert.equal(total('releasedUsdMinor'), 400);
  assert.equal(total('usdMinor'), 200);
  assert.equal(total('exchangeGainUsdMinor'), 200);
  assert.equal(await balance('USD_ONLINE'), before - 200);
});

test('credit stock purchase is repaid through the same ledger', async () => {
  const { purchaseId } = await owner.call('manageProduct', {
    requestId: id(),
    action: 'stock',
    productId: 'rice',
    currency: 'USD',
    quantityMilli: 2000,
    buyingMinor: 250,
    paymentStatus: 'unpaid',
    creditorId: 'mill',
    creditorName: 'Rice Mill',
    purchaseDate: today,
  });
  const [payable] = await rows('creditors', 'purchaseId', purchaseId);
  const result = await repay(payable.obligationId, 500);
  assert.equal(result.status, 'SETTLED');
});

test('settings replace the receipt heading, readable by active members only', async () => {
  const heading = { businessName: 'Star Enterprise', address: 'Harare', phone: '', receiptFooter: 'Thank you' };
  assert.deepEqual(await owner.call('updateSettings', { requestId: id(), ...heading }), heading);
  assert.equal((await worker.read('settings/business')).businessName, 'Star Enterprise');
  await denied(guest.read('settings/business'));
  await denied(worker.read('settings/other'));
  assert.equal(await owner.read('exchangeRates/not-yet'), undefined);
  await denied(worker.read('exchangeRates/not-yet'));
  await fails(owner.call('updateSettings', { requestId: id(), businessName: '' }), 'invalid-argument');
});

test('report reconciles sales, costs, expenses and signed losses to source records', async () => {
  const sale = await worker.call('completeSale', {
    requestId: id(),
    items: [{ productId: 'rice', quantityMilli: 2000, expectedPrice: { currency: 'USD', minor: 350 } }],
    accountId: 'USD_CASH',
    currency: 'USD',
    tenderedMinor: 1000,
  });
  const r = await report(); // Posts the waiting sale first.
  assert.deepEqual([r.waiting, r.needsReview], [0, 0]);
  const cost = (await owner.read('saleFinancials/' + sale.saleId)).cogsUsdMinor;
  assert.equal(r.salesCount, 1);
  assert.equal(r.revenueMinor, 700);
  assert.equal(r.cogsMinor, cost);
  assert.equal(r.grossProfitMinor, 700 - cost);
  assert.equal(r.expensesMinor, 1250 + 700);
  assert.equal(r.netProfitMinor, 700 - cost - 1950);
  assert.ok(r.netProfitMinor < 0);
  assert.deepEqual(r.purchases, { paidMinor: 0, creditMinor: 500 });
  assert.equal(r.repaymentsMinor, 1000 + 200 + 500);
  assert.equal(r.exchangeGainMinor, 200);
  assert.equal(r.daily.length, 1);
  assert.equal(r.daily[0].netProfitMinor, r.netProfitMinor);
  assert.deepEqual(r.products, [
    { productId: 'rice', name: 'Rice', unit: 'each', quantityMilli: 2000, usd: 700, zig: 0 },
  ]);
  assert.equal(r.cashiers[0].uid, 'worker1');
  assert.equal(r.cashiers[0].revenueUsdMinor, 700);
});

test('report places records on the Harare business day and validates its period', async () => {
  // 23:30 on 1 March and 00:30 on 2 March in Harare are the same UTC date.
  const base = {
    businessId: 'star', branchId: 'main', actorUid: 'worker1', cashierName: 'Demo worker1', posted: false, rate: null,
    paymentMethod: 'USD Cash', usdMinor: 100, total: { currency: 'USD', minor: 100 },
    lines: [{ productId: 'rice', name: 'Rice', unit: 'each', quantityMilli: 100, price: { currency: 'USD', minor: 1000 }, subtotalMinor: 100 }],
  };
  await db.doc('sales/tz-a').set({ ...base, createdAt: new Date('2026-03-01T21:30:00Z') });
  await db.doc('sales/tz-b').set({ ...base, createdAt: new Date('2026-03-01T22:30:00Z') });
  await db.doc('sales/tz-other').set({ ...base, branchId: 'x', createdAt: new Date('2026-03-01T21:30:00Z') });
  const both = await report('2026-03-01', '2026-03-02');
  assert.deepEqual(both.daily.map((d) => [d.date, d.revenueMinor]), [['2026-03-01', 100], ['2026-03-02', 100]]);
  assert.equal((await report('2026-03-01', '2026-03-01')).revenueMinor, 100);
  for (const [from, to] of [['2026-03-02', '2026-03-01'], ['2026-01-01', '2026-12-31'], ['x', today]])
    await fails(report(from, to), 'invalid-argument');
});

test('a sale beyond the recorded stock is entered and flagged, never lost or hidden', async () => {
  const line = { productId: 'gone', name: 'Gone', unit: 'each', quantityMilli: 1000, price: { currency: 'USD', minor: 100 }, subtotalMinor: 100 };
  await db.doc('sales/tampered').set({
    businessId: 'star', branchId: 'main', actorUid: 'worker1', cashierName: 'Demo worker1', posted: false, rate: null,
    paymentMethod: 'USD Cash', usdMinor: 100, total: { currency: 'USD', minor: 100 }, lines: [line], createdAt: new Date('2026-04-01T10:00:00Z'),
  });
  const flagged = await report('2026-04-01', '2026-04-01');
  assert.deepEqual([flagged.revenueMinor, flagged.cogsMinor, flagged.needsReview], [100, 0, 1]);
  // Listed goods worth more than the recorded total.
  await db.doc('sales/tampered-total').set({
    ...(await db.doc('sales/tampered').get()).data(), posted: false, usdMinor: 40, total: { currency: 'USD', minor: 40 },
    lines: [{ ...line, productId: 'rice', quantityMilli: 100 }],
  });
  assert.equal((await report('2026-04-01', '2026-04-01')).needsReview, 2);
});

test('every account balance equals its posted ledger', async () => {
  for (const account of ['USD_CASH', 'USD_ONLINE']) {
    const entries = await rows('financialTransactions', 'accountId', account);
    const net = entries
      .filter((e) => e.status === 'POSTED')
      .reduce((n, e) => n + (e.direction === 'CREDIT' ? e.usdMinor : -e.usdMinor), 0);
    assert.equal(net, await balance(account));
  }
});
