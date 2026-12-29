import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID, createHash } from 'node:crypto';
import { client, db, denied, rows } from './emulator-client.mjs';

const owner = await client('owner'),
  worker = await client('worker1'),
  guest = await client('guest');
const cash = 'USD_CASH',
  online = 'USD_ONLINE';
const scope = { businessId: 'star', branchId: 'main' };
const command = (action, fields = {}) => ({ action, requestId: randomUUID(), ...fields });
const run = (data, c = owner) => c.call('manageFinance', data);
const finance = (action, fields) => run(command(action, fields));
const product = (data) => owner.call('manageProduct', data);
const fail = (promise, code = 'failed-precondition') =>
  assert.rejects(promise, { code: 'functions/' + code });
const invalid = (p) => fail(p, 'invalid-argument');
const buy = (changes = {}) =>
  command('stock', {
    productId: 'rice',
    quantityMilli: 1000,
    buyingMinor: 500,
    currency: 'USD',
    paymentStatus: 'paid',
    accountId: cash,
    purchaseDate: '2026-12-29',
    ...changes,
  });
const credit = (changes = {}) => {
  const data = buy({
    paymentStatus: 'unpaid',
    creditorId: 'mill-1',
    creditorName: 'Demo Mill',
    dueDate: '2027-01-01',
    ...changes,
  });
  delete data.accountId;
  return data;
};
const all = async (name) => (await db.collection(name).get()).docs.map((d) => ({ id: d.id, ...d.data() }));
const balances = async () =>
  Promise.all([cash, online].map(async (id) => (await owner.read('financialAccounts/' + id)).balanceMinor));
const official = () =>
  Promise.all(
    [
      'products',
      'productFinancials',
      'stockPurchases',
      'stockMovements',
      'financialAccounts',
      'financialTransactions',
      'creditors',
      'expenses',
    ].map(all),
  );
const ledger = (id) => rows('financialTransactions', 'purchaseId', id);
const purchase = (id) => owner.read('stockPurchases/' + id);
const propose = ({ action, requestId, ...payload }) =>
  worker.call('submitProductRequest', { requestId, type: 'ADD_STOCK', payload });
const decide = (requestId, action = 'approve') =>
  owner.call('reviewApproval', {
    requestId,
    action,
    ...(action === 'reject' ? { reason: 'Duplicate' } : {}),
  });
const transfer = (usdMinor, accountId = cash, destinationId = online) =>
  command('transfer', { accountId, destinationId, usdMinor });

test('concurrent initialization creates exactly two zero USD accounts', async () => {
  await Promise.all([finance('initialize'), finance('initialize')]);
  const accounts = await all('financialAccounts');
  assert.deepEqual(
    accounts.map((a) => a.id),
    [cash, online],
  );
  for (const a of accounts) {
    assert.equal(a.accountId, a.id);
    assert.equal(a.baseCurrency, 'USD');
    assert.equal(a.opened, false);
    assert.ok(a.createdAt && a.updatedAt);
  }
  assert.deepEqual(await balances(), [0, 0]);
  await invalid(finance('initialize', { accountId: 'BANK' }));
  await fail(product(buy()));
});

test('opening balances are posted exactly once and cannot be overwritten', async () => {
  for (const [accountId, usdMinor] of [
    [cash, 100000],
    [online, 80000],
  ]) {
    const data = command('open', { accountId, usdMinor });
    const [a, b] = await Promise.all([run(data), run(data)]);
    assert.deepEqual(a, b);
    await fail(finance('open', { accountId, usdMinor }));
    assert.equal((await owner.read('financialAccounts/' + accountId)).openingMinor, usdMinor);
  }
  await finance('initialize');
  assert.deepEqual(await balances(), [100000, 80000]);
  assert.equal((await all('financialTransactions')).length, 2);
});

test('workers, guests, suspended owners and foreign branches cannot issue financial commands', async () => {
  for (const data of [
    command('initialize'),
    command('open', { accountId: cash, usdMinor: 10 }),
    command('setRate', { zigPerUsd: '12' }),
    transfer(10),
    command('resolve', { purchaseId: 'legacy', accountId: cash }),
  ]) {
    for (const c of [worker, guest]) await fail(run(data, c), 'permission-denied');
  }
  const ref = db.doc('users/owner');
  try {
    for (const state of [{ active: false }, { active: true, branchId: 'other' }]) {
      await ref.update(state);
      await fail(run(transfer(1)), 'permission-denied');
      await denied(owner.read('financialAccounts/' + cash));
    }
  } finally {
    await ref.update({ active: true, branchId: 'main' });
  }
});

test('opening inventory has no debit, expense or creditor', async () => {
  const before = await balances();
  const { productId } = await product(
    command('create', {
      payload: {
        name: 'Flour',
        category: 'Dry',
        unit: 'kg',
        currency: 'USD',
        quantityMilli: 1000,
        buyingMinor: 99,
        sellingMinor: 120,
      },
    }),
  );
  const [opening] = await rows('stockPurchases', 'productId', productId);
  assert.equal(opening.paymentStatus, 'opening');
  for (const name of ['financialTransactions', 'creditors', 'expenses'])
    assert.deepEqual(await rows(name, 'purchaseId', opening.id), []);
  assert.deepEqual(await balances(), before);
});

test('cash and online post independently, concurrent retry creates one purchase debit', async () => {
  const data = buy();
  const [a, b] = await Promise.all([product(data), product(data)]);
  assert.deepEqual(a, b);
  assert.deepEqual(await balances(), [99500, 80000]);
  const entries = await ledger(a.purchaseId);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].type, 'INVENTORY_PURCHASE');
  assert.equal(entries[0].direction, 'DEBIT');
  assert.equal(entries[0].usdMinor, 500);
  assert.equal(entries[0].accountId, cash);
  await product(buy({ accountId: online }));
  assert.deepEqual(await balances(), [99500, 79500]);
});

test('insufficient funds, invalid accounts and zero or overflowing values leave all records unchanged', async () => {
  const before = await official();
  await fail(product(buy({ buyingMinor: 100000 })));
  for (const changes of [
    { accountId: 'EcoCash' },
    { accountId: null },
    { buyingMinor: 0 },
    { quantityMilli: 1, buyingMinor: 1 },
    { quantityMilli: 2000, buyingMinor: Number.MAX_SAFE_INTEGER },
  ]) {
    await invalid(product(buy(changes)));
  }
  await invalid(product(credit({ creditorName: ' ' })));
  await invalid(product(credit({ dueDate: '2026-02-30' })));
  assert.deepEqual(await official(), before);
});

let zig;
test('missing rate prevents ZiG settlement and invalid rates fail closed', async () => {
  zig = (
    await product(
      command('create', {
        payload: {
          name: 'Salt',
          category: 'Dry',
          unit: 'kg',
          currency: 'ZiG',
          quantityMilli: 0,
          buyingMinor: 2500,
          sellingMinor: 4000,
        },
      }),
    )
  ).productId;
  const before = await official();
  await fail(product(buy({ productId: zig, currency: 'ZiG' })));
  for (const zigPerUsd of ['0', '-1', '1.0000001', 'NaN', '1e3', 12])
    await invalid(finance('setRate', { zigPerUsd }));
  assert.deepEqual(await official(), before);
});

test('ZiG conversion uses fixed precision and preserves original rate after changes', async () => {
  const { version } = await finance('setRate', { zigPerUsd: '25.125' });
  const { purchaseId } = await product(
    buy({ productId: zig, currency: 'ZiG', buyingMinor: 5025, accountId: online }),
  );
  const snapshot = await purchase(purchaseId);
  assert.equal(snapshot.rate.version, version);
  assert.ok(snapshot.rate.configuredAt);
  assert.equal(snapshot.usdMinor, 200);
  assert.deepEqual(await balances(), [99500, 79300]);
  const [entry] = await ledger(purchaseId);
  assert.deepEqual(entry.amount, { currency: 'ZiG', minor: 5025 });
  assert.equal(entry.accountId, online);
  assert.equal(entry.rate.zigPerUsd, '25.125');
  await finance('setRate', { zigPerUsd: '2' });
  assert.deepEqual(await purchase(purchaseId), snapshot);
  assert.deepEqual((await ledger(purchaseId))[0], entry);
  const next = await product(buy({ productId: zig, currency: 'ZiG', buyingMinor: 101 }));
  assert.equal((await purchase(next.purchaseId)).usdMinor, 51);
});

test('credit terms and currency are preserved without debit or duplicate payable', async () => {
  const before = await balances();
  const data = credit({ productId: zig, currency: 'ZiG', buyingMinor: 301 });
  const { purchaseId } = await product(data);
  await product(data);
  const debts = await rows('creditors', 'purchaseId', purchaseId);
  assert.equal(debts.length, 1);
  const [debt] = debts;
  assert.equal(debt.creditorName, 'Demo Mill');
  assert.equal(debt.creditorId, 'mill-1');
  assert.equal(debt.usdMinor, 151);
  assert.equal(debt.dueDate, '2027-01-01');
  assert.deepEqual(debt.outstanding, { minor: 301, currency: 'ZiG' });
  assert.deepEqual(debt.amount, debt.outstanding);
  assert.equal(debt.status, 'OPEN');
  assert.deepEqual(await ledger(purchaseId), []);
  assert.deepEqual(await balances(), before);
});

test('approval posts once as owner and worker never receives private terms', async () => {
  const [a, b] = await balances();
  const { id } = await propose(buy({ accountId: online }));
  assert.equal((await worker.read('approvalRequests/' + id)).payload.accountId, undefined);
  assert.deepEqual(await balances(), [a, b]);
  await Promise.all([decide(id), decide(id)]);
  const [po] = await rows('stockPurchases', 'approvalRequestId', id);
  const [entry] = await ledger(po.id);
  assert.equal(entry.actorUid, 'owner');
  assert.deepEqual(await balances(), [a, b - 500]);
  const second = await propose(credit());
  assert.equal((await worker.read('approvalRequests/' + second.id)).payload.creditorName, undefined);
  await decide(second.id);
  assert.deepEqual(await balances(), [a, b - 500]);
});

test('rejection and failed approval have no inventory or financial effect', async () => {
  const { id } = await propose(buy({ buyingMinor: 999999 }));
  const before = await official();
  await fail(decide(id));
  assert.equal((await worker.read('approvalRequests/' + id)).status, 'PENDING');
  await decide(id, 'reject');
  assert.deepEqual(await official(), before);
});

async function legacy(id, paid = true, currency = 'USD') {
  const collection = paid ? 'financialTransactions' : 'creditors';
  const po = {
    ...scope,
    id,
    productId: currency === 'USD' ? 'rice' : zig,
    totalMinor: 150,
    currency,
    paymentStatus: paid ? 'paid' : 'unpaid',
    purchaseDate: '2026-01-01',
  };
  await db.doc('stockPurchases/' + id).create(po);
  const evidence = {
    ...scope,
    purchaseId: id,
    type: paid ? 'INVENTORY_PURCHASE' : 'INVENTORY_PAYABLE',
    amount: { currency, minor: 150 },
    status: paid ? 'BLOCKED_UNCONFIGURED_ACCOUNT' : 'BLOCKED_UNIDENTIFIED_CREDITOR',
  };
  await db.doc(collection + '/' + id).create(evidence);
  return evidence;
}

test('historical payment and credit resolution preserve original evidence, cost and inventory', async () => {
  const original = await legacy('past');
  await legacy('past-credit', false);
  const before = await official();
  const [a, b] = await balances();
  const data = command('resolve', { purchaseId: 'past', accountId: cash });
  await Promise.all([run(data), run(data)]);
  await fail(finance('resolve', { purchaseId: 'past', accountId: online }));
  assert.deepEqual(await owner.read('financialTransactions/past'), original);
  assert.equal((await ledger('past')).filter((e) => e.status === 'POSTED').length, 1);
  await finance('resolve', { purchaseId: 'past-credit', creditorId: 'mill-1', creditorName: 'Demo Mill' });
  assert.equal(
    (await rows('creditors', 'purchaseId', 'past-credit')).filter((e) => e.status === 'OPEN').length,
    1,
  );
  assert.deepEqual(await balances(), [a - 150, b]);
  const after = await official();
  for (const i of [0, 1, 3, 7]) assert.deepEqual(after[i], before[i]);
});

test('legacy ZiG obligations require an explicit immutable rate version', async () => {
  const purchaseId = 'prior-zig';
  await legacy(purchaseId, false, 'ZiG');
  const { version } = await finance('setRate', { zigPerUsd: '3' });
  await finance('setRate', { zigPerUsd: '4' });
  const terms = { purchaseId, creditorId: 'mill-1', creditorName: 'Demo Mill' };
  const before = await official();
  await invalid(finance('resolve', terms));
  await fail(finance('resolve', { ...terms, rateVersion: 'current' }));
  assert.deepEqual(await official(), before);
  await finance('resolve', { ...terms, rateVersion: version });
  const debt = (await rows('creditors', 'purchaseId', purchaseId)).find(e => e.status === 'OPEN');
  assert.equal(debt.usdMinor, 50);
  assert.equal(debt.rate.version, version);
  assert.deepEqual(debt.outstanding, { currency: 'ZiG', minor: 150 });
});

test('conflicting historical evidence cannot post twice', async () => {
  await legacy('conflict');
  await db.doc('creditors/conflict').create({ ...scope, purchaseId: 'conflict', status: 'OPEN' });
  const before = await official();
  await fail(finance('resolve', { purchaseId: 'conflict', accountId: cash }));
  assert.deepEqual(await official(), before);
});

test('transfers are linked, atomic, retry-safe and preserve the combined USD balance', async () => {
  const [a, b] = await balances();
  const data = transfer(1234);
  const [one, two] = await Promise.all([run(data), run(data)]);
  assert.deepEqual(one, two);
  const entries = await rows('financialTransactions', 'referenceId', one.transferId);
  assert.equal(entries.length, 2);
  assert.deepEqual(entries.map((e) => e.direction).sort(), ['CREDIT', 'DEBIT']);
  assert.ok(entries.every((e) => e.type === 'INTERNAL_TRANSFER' && e.usdMinor === 1234));
  assert.deepEqual(await balances(), [a - 1234, b + 1234]);
  await run(transfer(1234, online, cash));
  const before = await official();
  await fail(run(transfer(a + 1)));
  await invalid(run(transfer(1, cash, cash)));
  await invalid(run(transfer(Number.MAX_SAFE_INTEGER + 1)));
  await fail(run({ ...data, usdMinor: 123 }), 'already-exists');
  assert.deepEqual(await official(), before);
  assert.deepEqual(await balances(), [a, b]);
});

test('distinct concurrent transfers cannot spend the same source funds twice', async () => {
  const [a, b] = await balances();
  const results = await Promise.allSettled([run(transfer(a)), run(transfer(a))]);
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal(results.find(r => r.status === 'rejected').reason.code, 'functions/failed-precondition');
  assert.deepEqual(await balances(), [0, a + b]);
  await run(transfer(a, online, cash));
  assert.deepEqual(await balances(), [a, b]);
});

test('foreign rate and replay evidence fail closed', async () => {
  const ref = db.doc('exchangeRates/current');
  const key = command('initialize');
  await run(key);
  const audit = db.doc(
    'auditLogs/' +
      createHash('sha256')
        .update(JSON.stringify(['finance', 'owner', key.requestId]))
        .digest('hex'),
  );
  try {
    await ref.update({ branchId: 'other' });
    await fail(finance('setRate', { zigPerUsd: '1' }));
    await fail(product(buy({ productId: zig, currency: 'ZiG' })));
    await audit.update({ branchId: 'other' });
    await fail(run(key), 'permission-denied');
  } finally {
    await ref.update(scope);
    await audit.update(scope);
  }
});

test('financial data is owner-only and no client can write it', async () => {
  const [entry] = await rows('financialTransactions', 'status', 'POSTED');
  const [debt] = await rows('creditors', 'status', 'OPEN');
  for (const path of [
    'financialAccounts/' + cash,
    'financialAccounts/' + online,
    'exchangeRates/current',
    'financialTransactions/' + entry.id,
    'creditors/' + debt.id,
  ]) {
    assert.ok(await owner.read(path));
    for (const c of [worker, guest]) await denied(c.read(path));
    for (const c of [worker, owner]) await denied(c.write(path));
  }
});

test('each USD balance exactly reconciles to posted ledger movements', async () => {
  const entries = await rows('financialTransactions', 'status', 'POSTED');
  for (const a of await all('financialAccounts')) {
    const movements = entries.filter((e) => e.accountId === a.id);
    let sum = 0n;
    for (const e of movements) {
      assert.ok(e.createdAt && e.actorUid && e.transactionId && e.idempotencyRef);
      assert.equal(e.transactionId, e.id);
      sum += BigInt(e.usdMinor) * (e.direction === 'CREDIT' ? 1n : -1n);
    }
    assert.equal(sum, BigInt(a.balanceMinor));
    console.log('Reconciled', a.id, a.balanceMinor, 'USD minor units', movements.length, 'entries');
  }
  assert.equal((await all('expenses')).filter((e) => !e.fixture).length, 0);
});
