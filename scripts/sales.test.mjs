import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { doc, collection, getDocsFromServer, query, setDoc, where } from 'firebase/firestore';
import { client, db, rows, denied } from './emulator-client.mjs';

const owner = await client('owner'),
  worker = await client('worker1'),
  peer = await client('worker2'),
  guest = await client('guest');
const cash = 'USD_CASH',
  online = 'USD_ONLINE';
const command = () => randomUUID();
const manage = (data) => owner.call('manageProduct', { requestId: command(), ...data });
async function create(changes = {}) {
  const payload = {
    name: 'Flour',
    category: 'Grocery',
    unit: 'kg',
    currency: 'USD',
    quantityMilli: 20000,
    buyingMinor: 400,
    sellingMinor: 650,
    ...changes,
  };
  const { productId } = await manage({ action: 'create', payload });
  return {
    productId,
    quantityMilli: 1000,
    expectedPrice: { currency: payload.currency, minor: payload.sellingMinor },
  };
}
const restock = (item, buyingMinor, quantityMilli = 1000) =>
  manage({
    action: 'stock',
    productId: item.productId,
    currency: item.expectedPrice.currency,
    buyingMinor,
    quantityMilli,
    accountId: cash,
    paymentStatus: 'paid',
    purchaseDate: '2026-12-29',
  });
const rate = (zigPerUsd) =>
  owner.call('manageFinance', { action: 'setRate', requestId: command(), zigPerUsd });
const quote = (c = worker) => c.call('getCheckoutRate', {});
const sell = (data, c = worker) => c.call('completeSale', data);
// The cashier sells, then the owner's app enters the sale in the accounts.
async function checkout(data, c) {
  const result = await sell(data, c);
  await owner.call('postSales');
  return result;
}
const pay = (item, changes = {}) => ({
  requestId: command(),
  items: [item],
  accountId: cash,
  currency: 'USD',
  tenderedMinor: 1000,
  ...changes,
});
const electronic = (item, changes = {}) => ({
  requestId: command(),
  items: [item],
  accountId: online,
  currency: 'USD',
  confirmed: true,
  confirmedMinor: 650,
  ...changes,
});
const fail = (p, code = 'failed-precondition') => assert.rejects(p, { code: code });
const invalid = (p) => fail(p, 'invalid-argument');
const forbidden = (p) => fail(p, 'permission-denied');
const balances = () =>
  Promise.all([cash, online].map(async (id) => (await owner.read('financialAccounts/' + id)).balanceMinor));
const financial = (result) => owner.read('saleFinancials/' + result.saleId);
const pool = (item) => owner.read('productFinancials/' + item.productId);
const ledger = (result) => rows('financialTransactions', 'referenceId', result.saleId);
const all = async (name) => (await db.collection(name).get()).docs.map((d) => [d.id, d.data()]);
const snapshot = () =>
  Promise.all(
    [
      'sales',
      'saleFinancials',
      'financialAccounts',
      'financialTransactions',
      'stockMovements',
      'products',
      'productFinancials',
      'auditLogs',
      'approvalRequests',
    ].map(all),
  );
const keys = (obj, names) => assert.deepEqual(Object.keys(obj).sort(), names.sort());

test('owner cash records USD 6.50 and USD 3.50 change, crediting only the price', async () => {
  const item = await create();
  const [a, b] = await balances();
  const sale = await checkout(pay(item), owner);
  assert.deepEqual(sale.total, { currency: 'USD', minor: 650 });
  assert.deepEqual(sale.payment, { tenderedMinor: 1000, changeMinor: 350 });
  assert.deepEqual(await balances(), [a + 650, b]);
  const [entry] = await ledger(sale);
  assert.equal(entry.direction, 'CREDIT');
  assert.equal(entry.type, 'POS_SALE');
  assert.equal(entry.accountId, cash);
  assert.equal(entry.usdMinor, 650);
  assert.equal(entry.actorUid, 'owner');
  const receipt = await owner.read('sales/' + sale.saleId);
  assert.equal(receipt.status, 'COMPLETED');
  assert.equal(receipt.cashierName, 'Demo owner');
  assert.equal(receipt.lines[0].name, 'Flour');
  assert.deepEqual(receipt.lines[0].price, item.expectedPrice);
  assert.ok(receipt.createdAt.toMillis());
  await denied(worker.read('sales/' + sale.saleId));
});

test('worker sale needs no approval and receipt access is limited to the actor and owner', async () => {
  const item = await create();
  const before = await all('approvalRequests');
  const result = await checkout(pay(item));
  assert.deepEqual(await all('approvalRequests'), before);
  const path = 'sales/' + result.saleId;
  const receipt = await worker.read(path);
  assert.deepEqual(receipt, await owner.read(path));
  assert.equal(receipt.actorUid, 'worker1');
  assert.equal(receipt.cashierName, 'Demo worker1');
  const visible = ['saleId', 'receiptNumber', 'paymentMethod', 'total', 'payment'];
  keys(result, visible);
  keys(receipt, [
    ...visible,
    'businessId',
    'branchId',
    'actorUid',
    'cashierName',
    'status',
    'createdAt',
    'lines',
    'rateVersion',
    'rate',
    'usdMinor',
    'posted',
    'items',
    'running',
    'fingerprint',
  ]);
  keys(receipt.lines[0], ['productId', 'name', 'quantityMilli', 'unit', 'price', 'subtotalMinor']);
  assert.doesNotMatch(
    JSON.stringify([result, receipt]),
    /cost|profit|balance|valuation|buying|transactionId|average|audit/i,
  );
  for (const c of [peer, guest]) await denied(c.read(path));
  const list = collection(worker.store, 'sales');
  await denied(getDocsFromServer(list));
  const scopedList = (uid) =>
    getDocsFromServer(
      query(
        list,
        where('businessId', '==', 'star'),
        where('branchId', '==', 'main'),
        where('actorUid', '==', uid),
      ),
    );
  assert.ok((await scopedList('worker1')).docs.some((d) => d.id === result.saleId));
  await denied(scopedList('worker2'));
  const f = await financial(result);
  for (const restricted of [
    'saleFinancials/' + result.saleId,
    'auditLogs/' + f.idempotencyRef,
    'financialAccounts/' + cash,
    'financialTransactions/' + f.transactionId,
    'stockMovements/' + f.movementIds[0],
    'productFinancials/' + item.productId,
  ]) {
    assert.ok(await owner.read(restricted));
    await denied(worker.read(restricted));
    await denied(peer.read(restricted));
    await denied(owner.write(restricted));
  }
  for (const c of [worker, owner, guest]) {
    await denied(c.write(path));
    await denied(setDoc(doc(c.store, 'sales/fake'), { actorUid: 'worker1' }));
  }
});

test('online requires exact confirmation and credits only online without any cash change', async () => {
  const item = await create();
  const before = await snapshot();
  for (const changes of [
    { confirmed: false },
    { confirmed: 'true' },
    { confirmedMinor: 649 },
    { confirmedMinor: 651 },
    { confirmedMinor: 0 },
    { tenderedMinor: 650 },
    { reference: 123 },
  ]) {
    await invalid(checkout(electronic(item, changes)));
  }
  const missing = electronic(item);
  delete missing.confirmed;
  await invalid(checkout(missing));
  assert.deepEqual(await snapshot(), before);
  const [a, b] = await balances();
  const result = await checkout(electronic(item, { reference: 'Demo transfer 12' }));
  assert.deepEqual(result.payment, { confirmed: true, confirmedMinor: 650, reference: 'Demo transfer 12' });
  assert.deepEqual(await balances(), [a, b + 650]);
  assert.equal((await ledger(result))[0].accountId, online);
});

test('invalid carts, payments, overflows and client-calculated financial fields fail atomically', async () => {
  const item = await create();
  const huge = await create({ sellingMinor: Number.MAX_SAFE_INTEGER });
  const before = await snapshot();
  for (const changes of [
    { items: [] },
    { items: 'x' },
    { items: Array(51).fill(item) },
    { items: [item, item] },
    { accountId: 'BANK' },
    { currency: 'ZWL' },
    { tenderedMinor: 649 },
    { tenderedMinor: 1.2 },
    { tenderedMinor: -1 },
    { tenderedMinor: Number.MAX_SAFE_INTEGER + 1 },
    { revenue: 1 },
    { profit: 12 },
    { role: 'owner' },
    { rate: 2 },
    { accountBalance: 100 },
    { items: [{ ...item, cost: 0 }] },
    { items: [huge], tenderedMinor: Number.MAX_SAFE_INTEGER },
    { items: [{ ...huge, quantityMilli: 2000 }] },
  ]) {
    await invalid(checkout(pay(item, changes)));
  }
  for (const quantityMilli of [0, -1, 0.5, '1', null, Number.MAX_SAFE_INTEGER + 1])
    await invalid(checkout(pay({ ...item, quantityMilli })));
  for (const minor of [0, -1, 1.5, '1', Number.MAX_SAFE_INTEGER + 1])
    await invalid(checkout(pay({ ...item, expectedPrice: { currency: 'USD', minor } })));
  await invalid(checkout(pay({ ...item, productId: 'x/y/z' })));
  assert.deepEqual(await snapshot(), before);
});

test('archived, nonexistent, foreign and short stock on a second line cannot partially post', async () => {
  const item = await create(),
    short = await create({ quantityMilli: 500 }),
    archived = await create(),
    foreign = await create();
  await manage({ action: 'archive', productId: archived.productId });
  await db.doc('products/' + foreign.productId).update({ branchId: 'other' });
  const before = await snapshot();
  for (const bad of [short, archived, foreign, { ...item, productId: 'absent' }]) {
    await fail(checkout(pay(item, { items: [item, bad], tenderedMinor: 2000 })));
  }
  const twice = { ...short, quantityMilli: 300 };
  await invalid(checkout(pay(item, { items: [twice, twice] })));
  assert.deepEqual(await snapshot(), before);
});

test('stale price requires refreshed confirmation', async () => {
  const item = await create();
  const sellingPrice = { currency: 'USD', minor: 690 };
  await manage({ action: 'edit', productId: item.productId, payload: { sellingPrice } });
  const before = await snapshot();
  await assert.rejects(checkout(pay(item)), {
    code: 'failed-precondition',
    message: /price changed.*Refresh/i,
  });
  assert.deepEqual(await snapshot(), before);
  const result = await checkout(pay({ ...item, expectedPrice: sellingPrice }));
  assert.deepEqual(result.total, sellingPrice);
});

test('missing and stale rates fail, cash and online ZiG retain the confirmed quote and USD credit', async () => {
  const item = await create();
  await fail(quote());
  await fail(checkout(pay(item, { currency: 'ZiG' })));
  const old = await rate('20');
  const current = await rate('25.125');
  assert.deepEqual(await quote(), { version: current.version, zigPerUsd: '25.125' });
  await denied(guest.read('exchangeRates/current'));
  await forbidden(quote(guest));
  const before = await snapshot();
  for (const changes of [{}, { rateVersion: old.version }])
    await fail(checkout(pay(item, { currency: 'ZiG', tenderedMinor: 20000, ...changes })));
  assert.deepEqual(await snapshot(), before);
  const fields = { currency: 'ZiG', rateVersion: current.version };
  const [a, b] = await balances();
  const first = await checkout(pay(item, { ...fields, tenderedMinor: 20000 }));
  assert.deepEqual(first.payment, { tenderedMinor: 20000, changeMinor: 3669 });
  const second = await checkout(electronic(item, { ...fields, confirmedMinor: 16331 }));
  assert.deepEqual(await balances(), [a + 650, b + 650]);
  await rate('20');
  for (const result of [first, second]) {
    assert.deepEqual(result.total, { currency: 'ZiG', minor: 16331 });
    const [entry] = await ledger(result);
    assert.deepEqual(entry.amount, result.total);
    assert.equal(entry.usdMinor, 650);
    assert.equal(entry.rate.version, current.version);
    assert.equal((await financial(result)).rate.zigPerUsd, '25.125');
  }
});

test('ZiG historical USD cost survives a rate change and is charged when sold', async () => {
  await rate('20');
  const item = await create({
    currency: 'ZiG',
    buyingMinor: 10000,
    sellingMinor: 12000,
    quantityMilli: 1000,
  });
  const { version } = await rate('40');
  const other = await create();
  await fail(checkout(pay(item)));
  const result = await checkout(pay(item, { items: [item, other], rateVersion: version }));
  assert.equal(result.total.minor, 950);
  const f = await financial(result);
  assert.equal(f.costs[0].costUsdMinor, 500);
  assert.equal(f.costs[0].cost.minor, 10000);
  assert.equal(f.cogsUsdMinor, 900);
  assert.equal(f.grossProfitUsdMinor, 50);
  assert.equal((await pool(item)).valuationUsdMinor, 0);
  assert.equal(f.movementIds.length, 2);
});

test('weighted historical COGS, signed losses and later purchases preserve immutable snapshots', async () => {
  const item = await create({ quantityMilli: 2000, buyingMinor: 100, sellingMinor: 110 });
  await restock(item, 201);
  const initial = await pool(item);
  assert.equal(initial.averageCostMicros, '1336667');
  const first = await checkout(pay(item));
  const f = await financial(first);
  assert.equal(f.cogsUsdMinor, 134);
  assert.equal(f.grossProfitUsdMinor, -24);
  assert.equal(f.costs[0].averageCostMicros, '1336667');
  assert.equal((await pool(item)).valuationMinor + f.cogsUsdMinor, 401);
  const last = await checkout(pay({ ...item, quantityMilli: 2000 }));
  assert.equal((await financial(last)).cogsUsdMinor, 267);
  const empty = await pool(item);
  assert.deepEqual(
    [empty.quantityMilli, empty.valuationMinor, empty.value.minor, empty.valuationUsdMinor],
    [0, 0, 0, 0],
  );
  await restock(item, 999);
  assert.deepEqual(await financial(first), f);
});

test('fractional purchases retain both rounded costs and allocate every cent on depletion', async () => {
  const item = await create({ buyingMinor: 101, quantityMilli: 500 });
  await restock(item, 101, 500);
  assert.equal((await pool(item)).valuationMinor, 102);
  const first = await checkout(pay({ ...item, quantityMilli: 333 }));
  const second = await checkout(pay({ ...item, quantityMilli: 667 }));
  assert.equal((await financial(first)).cogsUsdMinor + (await financial(second)).cogsUsdMinor, 102);
  assert.equal((await pool(item)).valuationMinor, 0);
});

test('simultaneous retries return the same receipt, one credit, one movement and one audit', async () => {
  const item = await create(),
    data = pay(item);
  const [a, b] = await Promise.all([checkout(data), checkout(data)]);
  assert.deepEqual(a, b);
  assert.deepEqual(await checkout(data), a);
  await fail(checkout({ ...data, tenderedMinor: 2000 }), 'already-exists');
  assert.equal((await rows('sales', 'receiptNumber', a.receiptNumber)).length, 1);
  assert.equal((await ledger(a)).length, 1);
  assert.equal((await rows('stockMovements', 'referenceId', a.saleId)).length, 1);
  assert.equal((await rows('auditLogs', 'saleId', a.saleId)).length, 1);
  assert.equal((await pool(item)).quantityMilli, 19000);
});

test('two cashiers racing for final stock cannot oversell', async () => {
  const item = await create({ quantityMilli: 1000 });
  const [a, b] = await balances();
  const attempts = await Promise.allSettled([checkout(pay(item)), checkout(pay(item), peer)]);
  assert.equal(attempts.filter((x) => x.status === 'fulfilled').length, 1);
  assert.equal(attempts.find((x) => x.status === 'rejected').reason.code, 'failed-precondition');
  assert.deepEqual(await balances(), [a + 650, b]);
  assert.equal((await pool(item)).valuationMinor, 0);
  assert.equal((await worker.read('products/' + item.productId)).quantityMilli, 0);
});

test('concurrent valid sales have unique receipts and no lost stock or account updates', async () => {
  const item = await create({ quantityMilli: 2000 });
  const [a, b] = await balances();
  const results = await Promise.all([checkout(pay(item)), checkout(pay(item), peer)]);
  assert.equal(new Set(results.map((r) => r.receiptNumber)).size, 2);
  assert.deepEqual(await balances(), [a + 1300, b]);
  assert.equal((await pool(item)).quantityMilli, 0);
});

test('membership is checked even for cached tokens, rate lookup and retries', async () => {
  const item = await create(),
    data = pay(item);
  const result = await checkout(data);
  await forbidden(checkout(data, guest));
  const profile = db.doc('users/worker1');
  const original = (await profile.get()).data();
  const before = await snapshot();
  try {
    for (const change of [
      { active: false },
      { businessId: 'another' },
      { branchId: 'foreign' },
      { role: 'unknown' },
    ]) {
      await profile.set({ ...original, ...change });
      await forbidden(checkout(data));
      await forbidden(checkout(pay(item)));
      await forbidden(quote());
      await denied(worker.read('sales/' + result.saleId));
    }
  } finally {
    await profile.set(original);
  }
  assert.deepEqual(await snapshot(), before);
});

test('every receipt reconciles to one ledger credit, historical COGS and account balances', async () => {
  const sales = await rows('sales', 'status', 'COMPLETED');
  const entries = await rows('financialTransactions', 'status', 'POSTED');
  const credits = entries.filter((e) => e.type === 'POS_SALE');
  assert.equal(credits.length, sales.length);
  assert.equal(new Set(sales.map((s) => s.receiptNumber)).size, sales.length);
  const totals = { revenue: 0, cogs: 0, grossProfit: 0 };
  for (const sale of sales) {
    const f = await financial(sale);
    totals.revenue += f.revenueUsdMinor;
    totals.cogs += f.cogsUsdMinor;
    totals.grossProfit += f.grossProfitUsdMinor;
    const entry = credits.find((e) => e.referenceId === sale.saleId);
    assert.equal(entry.transactionId, f.transactionId);
    assert.equal(entry.usdMinor, f.revenueUsdMinor);
    assert.deepEqual(entry.amount, sale.total);
    assert.equal(f.grossProfitUsdMinor, f.revenueUsdMinor - f.cogsUsdMinor);
    assert.equal(
      f.costs.reduce((n, line) => n + line.costUsdMinor, 0),
      f.cogsUsdMinor,
    );
    for (const line of f.costs) {
      assert.equal(line.cost.minor + line.valuationAfterMinor, line.valuationBeforeMinor);
      assert.equal(line.costUsdMinor + line.valuationAfterUsdMinor, line.valuationBeforeUsdMinor);
    }
  }
  for (const accountId of [cash, online]) {
    const related = entries.filter((e) => e.accountId === accountId);
    const net = related.reduce((v, e) => v + (e.direction === 'CREDIT' ? 1n : -1n) * BigInt(e.usdMinor), 0n);
    assert.equal(net, BigInt((await owner.read('financialAccounts/' + accountId)).balanceMinor));
    console.log(
      'Reconciled',
      accountId,
      String(net),
      'USD minor units, sales credits',
      credits.filter((e) => e.accountId === accountId).reduce((n, e) => n + e.usdMinor, 0),
    );
  }
  assert.equal(sales.length, 16);
  assert.deepEqual(totals, { revenue: 9120, cogs: 5803, grossProfit: 3317 });
  console.log('Completed receipts', sales.length, 'USD minor units', totals);
});

test('a sale waits for posting, keeps its own time and enters the accounts exactly once', async () => {
  const item = await create({ quantityMilli: 3000 });
  const before = await balances();
  const result = await sell(pay(item));
  assert.equal((await owner.read('sales/' + result.saleId)).posted, false);
  assert.equal((await worker.read('products/' + item.productId)).quantityMilli, 2000);
  assert.equal((await pool(item)).quantityMilli, 3000);
  assert.deepEqual(await balances(), before);
  await forbidden(worker.call('postSales'));
  // Two owner devices posting at once.
  const second = await client('owner2');
  const results = await Promise.all([owner.call('postSales'), second.call('postSales'), owner.call('postSales')]);
  assert.ok(results.every((r) => r.waiting === 0));
  assert.deepEqual(await balances(), [before[0] + 650, before[1]]);
  assert.equal((await pool(item)).quantityMilli, 2000);
  const receipt = await owner.read('sales/' + result.saleId);
  assert.equal(receipt.posted, true);
  const [entry, ...extra] = await ledger(result);
  assert.deepEqual(extra, []);
  assert.ok(entry.createdAt.isEqual((await db.doc('sales/' + result.saleId).get()).get('createdAt')));
});

test('new stock is averaged with what is left after waiting sales', async () => {
  const item = await create({ quantityMilli: 2000, buyingMinor: 100 });
  const result = await sell(pay(item));
  await restock(item, 300);
  assert.equal((await financial(result)).cogsUsdMinor, 100);
  const f = await pool(item);
  assert.deepEqual([f.quantityMilli, f.valuationMinor, f.averageCostMicros], [2000, 400, '2000000']);
  assert.equal((await worker.read('products/' + item.productId)).quantityMilli, 2000);
});

test('the largest cart passes the security rules in both currencies, one more product does not', async () => {
  const { version } = await rate('25.5');
  const items = [];
  for (let i = 0; i < 26; i++) {
    const currency = i % 2 ? 'ZiG' : 'USD';
    items.push(await create({ name: 'Line ' + i, currency, sellingMinor: 333 + i }));
  }
  const cart = { items: items.slice(0, 25), rateVersion: version, tenderedMinor: 10000000 };
  for (const currency of ['USD', 'ZiG']) {
    const result = await checkout(pay(null, { ...cart, currency }));
    assert.equal((await financial(result)).costs.length, 25);
  }
  await invalid(sell(pay(null, { ...cart, items })));
});
