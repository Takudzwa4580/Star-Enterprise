import { useEffect, useRef, useState, type FormEvent } from 'react';
import { collection, limit, onSnapshot, orderBy, query, where, type Timestamp } from 'firebase/firestore';
import { command, db } from '@/lib/firebase';
import type { Product, Money } from '@/lib/backend/contracts';
import { Badge, Button, Card, FieldLabel, SearchBox } from './controls';
import { explain } from './commands';
import CountForm from './count';

type Item = Product & { id: string; unit: string; minimumStockMilli: number };
type Mode = 'Add Product' | 'Edit Product' | 'Add Stock' | 'Archive Product' | 'Count Stock' | 'Details';
type Entry = {
  id: string;
  createdAt: Timestamp;
  purchaseDate?: string;
  type: string;
  paymentStatus: string;
  settlementStatus?: string;
  accountId?: string;
  buyingMinor?: number;
  unitCost?: Money;
  totalCost?: Money;
  totalMinor: number;
  quantityMilli: number;
  quantityBeforeMilli: number;
  quantityAfterMilli: number;
  averageCostMicros: string;
  valuationMinor: number;
};

export function useRecords<T>(name: string, productId?: string) {
  const [rows, setRows] = useState<T[] | null>();
  useEffect(() => {
    const feed = query(
      collection(db, name),
      where('businessId', '==', 'star'),
      where('branchId', '==', 'main'),
      ...(productId ? [where('productId', '==', productId)] : []),
      // Busy products gather long histories. The newest entries are enough on screen.
      ...(name.startsWith('stock') ? [orderBy('createdAt', 'desc'), limit(100)] : []),
    );
    return onSnapshot(
      feed,
      { includeMetadataChanges: true },
      (s) => {
        if (s.metadata.fromCache) return setRows(undefined);
        setRows(s.docs.map((d) => ({ ...d.data(), id: d.id }) as T));
      },
      () => setRows(null),
    );
  }, [name, productId]);
  return rows;
}

export function decimal(value: number | string, places = 2) {
  const digits = String(value).padStart(places + 1, '0');
  return digits.slice(0, -places) + '.' + digits.slice(-places);
}
export const quantity = (n: number) => decimal(n, 3).replace(/\.?0+$/, '');
const status = (p: Item) =>
  !p.quantityMilli ? 'Out of stock' : p.quantityMilli <= p.minimumStockMilli ? 'Low stock' : 'In stock';

function OwnerHistory({ item }: { item: Item }) {
  const costs = useRecords<Entry>('productFinancials', item.id);
  const purchases = useRecords<Entry>('stockPurchases', item.id);
  const moves = useRecords<Entry>('stockMovements', item.id);
  if (costs === null || purchases === null || moves === null)
    return <p role="alert">Unable to load inventory history.</p>;
  if (!costs || !moves || !purchases) return <p>Loading history…</p>;
  const money = (n: number) => item.sellingPrice.currency + ' ' + decimal(n);
  const newest = (a: Entry, b: Entry) => b.createdAt.toMillis() - a.createdAt.toMillis();
  return (
    <>
      {costs[0] ? (
        <div className="rounded-lg bg-[#f3f7f1] p-3">
          Weighted average cost · {item.sellingPrice.currency} {decimal(costs[0].averageCostMicros, 6)}
          <p>Inventory valuation · {money(costs[0].valuationMinor)}</p>
        </div>
      ) : (
        <p>Cost information unavailable</p>
      )}
      <h3 className="font-semibold">Purchase history</h3>
      {!purchases.length && <p>No purchases recorded. No historical buying price available.</p>}
      {purchases
        .slice()
        .sort(newest)
        .map((r) => (
          <div key={r.id} className="border-b pb-2">
            {r.purchaseDate || r.createdAt.toDate().toLocaleDateString()} · {quantity(r.quantityMilli)}{' '}
            {item.unit}
            <p>
              Buying price · {money(r.unitCost?.minor ?? r.buyingMinor!)} · Total{' '}
              {money(r.totalCost?.minor ?? r.totalMinor)}
            </p>
            {r.paymentStatus.toLowerCase() === 'opening' ? (
              'Opening inventory'
            ) : r.settlementStatus === 'POSTED' ? (
              <Badge tone="green">Paid · {r.accountId === 'USD_CASH' ? 'USD Cash' : 'USD Online'}</Badge>
            ) : r.settlementStatus === 'CREDIT' ? (
              <Badge tone="orange">Credit purchase</Badge>
            ) : (
              <Badge tone="orange">
                Settlement blocked ·{' '}
                {r.paymentStatus === 'paid' ? 'Account not configured' : 'Creditor unidentified'}
              </Badge>
            )}
          </div>
        ))}
      <h3 className="font-semibold">Stock movements</h3>
      {!moves.length && <p>No movements recorded.</p>}
      {moves
        .slice()
        .sort(newest)
        .map((r) => (
          <p key={r.id}>
            {r.createdAt.toDate().toLocaleString()} · {r.type} · {quantity(r.quantityBeforeMilli)} →{' '}
            {quantity(r.quantityAfterMilli)} {item.unit}
          </p>
        ))}
    </>
  );
}

function Editor({
  mode,
  item,
  owner,
  open,
  close,
}: {
  mode: Mode;
  item?: Item;
  owner: boolean;
  open: (m: Mode) => void;
  close: (message: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const attempt = useRef<{ body: string; id: string } | null>(null);
  const lock = useRef(false);
  const [credit, setCredit] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  const create = mode === 'Add Product',
    stock = mode === 'Add Stock',
    archive = mode === 'Archive Product';
  const currency = item?.sellingPrice.currency;
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (lock.current) return;
    const data = new FormData(e.currentTarget);
    const text = (key: string) => String(data.get(key) ?? '').trim();
    function amount(key: string, places = 2) {
      const [whole, fraction = ''] = text(key).split('.');
      const n = Number(whole + fraction.padEnd(places, '0'));
      if (!/^\d+(\.\d+)?$/.test(text(key)) || fraction.length > places || !Number.isSafeInteger(n))
        throw new Error(key + ' must be non-negative with up to ' + places + ' decimal places.');
      return n;
    }
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      const base = { name: text('Name'), category: text('Category') };
      if (!archive && !stock && (!base.name || !base.category)) throw new Error('Enter a name and category.');
      const money = currency || text('Currency');
      const payload = stock
        ? {
            productId: item!.id,
            currency: money,
            quantityMilli: amount('Quantity', 3),
            buyingMinor: amount('Buying price'),
            purchaseDate: text('Purchase date'),
            paymentStatus: credit ? 'unpaid' : 'paid',
            ...(credit
              ? {
                  creditorId: text('Creditor ID'),
                  creditorName: text('Creditor name'),
                  dueDate: text('Due date') || null,
                }
              : { accountId: text('Payment account') }),
          }
        : create
          ? {
              ...base,
              sku: text('SKU'),
              barcode: text('Barcode'),
              unit: text('Unit'),
              currency: money,
              buyingMinor: amount('Buying price'),
              sellingMinor: amount('Selling price'),
              quantityMilli: amount('Quantity', 3),
              minimumStockMilli: amount('Minimum stock', 3),
            }
          : archive
            ? {}
            : { ...base, sellingPrice: { currency: money, minor: amount('Selling price') } };
      if (stock && credit && (!text('Creditor ID') || !text('Creditor name')))
        throw new Error('Enter the creditor ID and name.');
      if (stock && !text('Purchase date')) throw new Error('Enter a purchase date.');
      if (stock && !amount('Quantity', 3)) throw new Error('Quantity must be greater than zero.');
      const request = !owner
        ? { type: stock ? 'ADD_STOCK' : 'NEW_PRODUCT', payload }
        : stock
          ? { action: 'stock', ...payload }
          : create
            ? { action: 'create', payload }
            : archive
              ? { action: 'archive', productId: item!.id }
              : { action: 'edit', productId: item!.id, payload };
      const body = JSON.stringify(request);
      if (attempt.current?.body !== body) attempt.current = { body, id: crypto.randomUUID() };
      await command(owner ? 'manageProduct' : 'submitProductRequest')({ ...request, requestId: attempt.current.id });
      close(
        !owner
          ? 'Request submitted for approval.'
          : stock
            ? 'Stock added.'
            : archive
              ? 'Product archived.'
              : 'Product saved.',
      );
    } catch (failure) {
      setError(explain(failure));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  function input(label: string, value = '', type = 'text') {
    return (
      <label className="min-w-0">
        <FieldLabel>{label}</FieldLabel>
        <input
          className="field min-w-0"
          name={label}
          type={type}
          placeholder={
            label === 'SKU' ? 'Auto-generated if blank' : label === 'Barcode' ? 'Optional' : undefined
          }
          defaultValue={value}
          maxLength={120}
          inputMode={/price|Quantity|Minimum/.test(label) ? 'decimal' : undefined}
        />
      </label>
    );
  }
  function select(label: string, values: string[]) {
    return (
      <label>
        <FieldLabel>{label}</FieldLabel>
        <select name={label} className="field">
          {values.map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
      </label>
    );
  }
  return (
    <dialog
      ref={dialog}
      aria-label={mode}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close('');
      }}
      className="m-auto max-h-[90dvh] w-[min(540px,94vw)] space-y-4 overflow-auto rounded-xl p-5 text-xs text-[#172019] backdrop:bg-black/30 [overflow-wrap:anywhere]"
    >
      <div className="flex items-center justify-between">
        <h2 className="text-base font-semibold">{mode}</h2>
        <Button variant="ghost" disabled={busy} onClick={() => close('')}>
          Close
        </Button>
      </div>
      {item && (
        <div>
          <strong>{item.name}</strong> · {item.sku} · {currency} {decimal(item.sellingPrice.minor)}
          <p>
            {item.category} · Minimum {quantity(item.minimumStockMilli)} · Barcode {item.barcode || '—'} ·
            Available {quantity(item.quantityMilli)} {item.unit}
          </p>
        </div>
      )}
      {mode === 'Details' && item ? (
        <>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => open('Add Stock')}>Add Stock</Button>
            {owner && (
              <>
                <Button variant="secondary" onClick={() => open('Edit Product')}>
                  Edit Product
                </Button>
                <Button variant="secondary" onClick={() => open('Count Stock')}>
                  Count Stock
                </Button>
                <Button variant="danger" onClick={() => open('Archive Product')}>
                  Archive Product
                </Button>
              </>
            )}
          </div>
          {owner && <OwnerHistory item={item} />}
        </>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <fieldset disabled={busy} className="grid min-w-0 gap-3 sm:grid-cols-2">
            {archive ? (
              <p>Remove this product from the active catalogue?</p>
            ) : (
              <>
                {!stock && (
                  <>
                    {input('Name', item?.name)}
                    {input('Category', item?.category)}
                    {input('Selling price', item && decimal(item.sellingPrice.minor))}
                  </>
                )}
                {create && (
                  <>
                    {input('SKU')}
                    {input('Barcode')}
                    {select('Currency', ['USD', 'ZiG'])}
                    {select('Unit', ['each', 'kg', 'g', 'litre', 'ml', 'pack', 'case'])}
                    {input('Minimum stock', '0')}
                  </>
                )}
                {(create || stock) && (
                  <>
                    {input('Buying price')}
                    {input('Quantity', create ? '0' : '')}
                  </>
                )}
                {stock && (
                  <>
                    {input('Purchase date', new Date().toLocaleDateString('sv-SE'), 'date')}
                    <label>
                      <FieldLabel>Settlement</FieldLabel>
                      <select
                        className="field"
                        value={credit ? 'credit' : 'paid'}
                        onChange={(e) => setCredit(e.target.value === 'credit')}
                      >
                        <option value="paid">Paid purchase</option>
                        <option value="credit">Credit purchase</option>
                      </select>
                    </label>
                    {credit ? (
                      <>
                        {input('Creditor ID')}
                        {input('Creditor name')}
                        {input('Due date', '', 'date')}
                      </>
                    ) : (
                      <label>
                        <FieldLabel>Payment account</FieldLabel>
                        <select className="field" name="Payment account">
                          <option value="USD_CASH">USD Cash</option>
                          <option value="USD_ONLINE">USD Online</option>
                        </select>
                      </label>
                    )}
                  </>
                )}
              </>
            )}
          </fieldset>
          {error && (
            <p role="alert" className="text-red-700">
              {error}
            </p>
          )}
          <Button type="submit" disabled={busy} variant={archive ? 'danger' : 'primary'}>
            {busy ? 'Saving…' : !owner ? 'Submit request' : archive ? 'Confirm archive' : 'Save'}
          </Button>
        </form>
      )}
    </dialog>
  );
}

export default function Products({
  owner,
  target,
  requests,
}: {
  owner: boolean;
  target?: string;
  requests?: Record<string, unknown>[];
}) {
  useEffect(() => {
    if (target) document.getElementById('mine-' + target)?.scrollIntoView({ block: 'center' });
  }, [target, requests]);
  const rows = useRecords<Item>('products');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [stock, setStock] = useState('');
  const [page, setPage] = useState(0);
  const [message, setMessage] = useState('');
  const [editor, setEditor] = useState<{ mode: Mode; id?: string }>();
  const active = rows?.filter((p) => p.active).sort((a, b) => a.name.localeCompare(b.name)) ?? [];
  const filtered = active.filter(
    (p) =>
      (!category || p.category === category) &&
      (!stock || status(p) === stock) &&
      [p.name, p.sku, p.barcode].some((v) => v?.toLowerCase().includes(search.trim().toLowerCase())),
  );
  const last = Math.max(0, Math.ceil(filtered.length / 10) - 1),
    current = Math.min(last, page);
  const item = active.find((p) => p.id === editor?.id);
  function open(mode: Mode, id?: string) {
    setMessage('');
    setEditor({ mode, id });
  }
  return (
    <section className="space-y-3 text-xs [overflow-wrap:anywhere]">
      <div className="flex flex-wrap gap-2">
        <SearchBox
          placeholder="Search name, SKU or barcode"
          className="basis-full sm:flex-1"
          value={search}
          onChange={(v) => {
            setSearch(v);
            setPage(0);
          }}
        />
        <select
          aria-label="Category filter"
          value={category}
          className="field max-w-full sm:max-w-40"
          onChange={(e) => {
            setCategory(e.target.value);
            setPage(0);
          }}
        >
          <option value="">All categories</option>
          {Array.from(new Set(active.map((p) => p.category))).map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
        <select
          aria-label="Stock status"
          value={stock}
          className="field sm:max-w-36"
          onChange={(e) => {
            setStock(e.target.value);
            setPage(0);
          }}
        >
          <option value="">All stock</option>
          {['In stock', 'Low stock', 'Out of stock'].map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
        <Button onClick={() => open('Add Product')}>Add Product</Button>
      </div>
      {message && (
        <p role="status" className="text-[#174A24]">
          {message}
        </p>
      )}
      <Card className="overflow-hidden">
        {!filtered.length ? (
          <p className="p-4">
            {rows === null
              ? 'Catalogue unavailable. Check access.'
              : !rows
                ? 'Loading products…'
                : 'No matching products.'}
          </p>
        ) : (
          <table className="w-full table-fixed text-left">
            <thead className="table-head">
              <tr>
                <th className="w-[42%]">Product</th>
                <th>Price</th>
                <th>Available</th>
              </tr>
            </thead>
            <tbody>
              {filtered.slice(current * 10, current * 10 + 10).map((p) => (
                <tr className="table-row" key={p.id}>
                  <td className="p-3">
                    <button
                      className="text-left font-semibold text-[#174A24] underline decoration-[#b7cfbc] underline-offset-2"
                      onClick={() => open('Details', p.id)}
                    >
                      {p.name}
                    </button>
                    <p className="text-[#667069]">
                      {p.sku} · {p.category}
                    </p>
                  </td>
                  <td className="p-2">
                    {p.sellingPrice.currency} {decimal(p.sellingPrice.minor)}
                  </td>
                  <td className="p-2">
                    {quantity(p.quantityMilli)} {p.unit}
                    <p className="text-[10px]">{status(p)}</p>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <div className="flex flex-wrap items-center justify-between gap-1 border-t p-2">
          <Button variant="ghost" disabled={!current} onClick={() => setPage(current - 1)}>
            Previous
          </Button>
          {filtered.length} results · {current + 1}/{last + 1}
          <Button variant="ghost" disabled={current === last} onClick={() => setPage(current + 1)}>
            Next
          </Button>
        </div>
      </Card>
      {!owner && (
        <Card className="space-y-2 p-4">
          <h2 className="font-semibold">My requests</h2>
          {!requests
            ? 'Loading requests…'
            : requests[0]?.error
              ? 'Requests unavailable.'
              : !requests.some((r) => r.payload)
                ? 'No requests yet.'
                : requests
                    .filter((r) => r.payload)
                    .map((r) => {
                      const p = r.payload as Record<string, string | number>;
                      return (
                        <div
                          key={String(r.id)}
                          id={'mine-' + r.id}
                          className={target === r.id ? 'rounded-lg bg-[#e9f6e7] p-2' : 'border-t pt-2'}
                        >
                          {r.type === 'EXPENSE' ? (
                            <>
                              Expense · {p.description} · {p.currency} {decimal(p.amountMinor)}{' '}
                            </>
                          ) : (
                            <>
                              {r.type === 'NEW_PRODUCT' ? 'New product' : 'Add stock'} ·{' '}
                              {p.name || rows?.find((i) => i.id === p.productId)?.name || p.productId} ·{' '}
                              {quantity(Number(p.quantityMilli))}{' '}
                            </>
                          )}
                          <Badge
                            tone={
                              r.status === 'APPROVED' ? 'green' : r.status === 'REJECTED' ? 'red' : 'orange'
                            }
                          >
                            {String(r.status)}
                          </Badge>
                          {r.rejectionReason ? <p>{String(r.rejectionReason)}</p> : null}
                        </div>
                      );
                    })}
        </Card>
      )}
      {editor?.mode === 'Count Stock' && item ? (
        <CountForm
          item={item}
          close={(m) => {
            setEditor(undefined);
            setMessage(m);
          }}
        />
      ) : editor &&
        (!editor.id || item ? (
          <Editor
            key={editor.mode}
            mode={editor.mode}
            item={item}
            owner={owner}
            open={(mode) => open(mode, item?.id)}
            close={(m) => {
              setEditor(undefined);
              setMessage(m);
            }}
          />
        ) : (
          <p role="alert">Product unavailable.</p>
        ))}
    </section>
  );
}
