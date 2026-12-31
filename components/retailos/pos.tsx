import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { collection, doc, limit, onSnapshot, orderBy, query, where, type Timestamp } from 'firebase/firestore';
import { Minus, Pause, Plus, Printer, ReceiptText, RotateCcw, WalletCards, X } from 'lucide-react';
import { MAX_LINES } from '@/lib/backend';
import { command, db } from '@/lib/firebase';
import type { Product } from '@/lib/backend/contracts';
import { Button, Card, FieldLabel, SearchBox, cn } from './controls';
import { explain, useCommand } from './commands';
import Dialog from './dialog';
import ExpenseForm from './expense';
import RefundForm from './refund';
import { Failure } from './fields';
import { lineTotal, money, parseAmount, quoteTotal } from './money';
import { quantity, useRecords } from './products';

type Item = Product & { id: string; unit: string };
type Line = { id: string; qty: string; price: Item['sellingPrice'] };
type Rate = { zigPerUsd: string; version: string };
type Receipt = {
  id: string;
  posted?: boolean;
  receiptNumber: string;
  cashierName: string;
  createdAt?: Timestamp;
  paymentMethod: string;
  total: { currency: string; minor: number };
  payment: { tenderedMinor?: number; changeMinor?: number; reference?: string | null };
  lines: { productId: string; name: string; unit: string; quantityMilli: number; price: { currency: string; minor: number }; subtotalMinor: number }[];
};
type Heading = { businessName?: string; address?: string; phone?: string; receiptFooter?: string };
const getRate = command<Rate>('getCheckoutRate');

type Refund = { amount: { currency: string; minor: number }; full: boolean; reason: string; createdAt?: Timestamp };

function ReceiptView({ id, owner, close }: { id: string; owner: boolean; close: () => void }) {
  const [refund, setRefund] = useState<Refund | null>();
  const [refunding, setRefunding] = useState(false);
  const [sale, setSale] = useState<Receipt | null>();
  const [heading, setHeading] = useState<Heading>({});
  useEffect(() => {
    const stops = [
      onSnapshot(doc(db, 'sales', id), (s) => setSale(s.exists() ? ({ ...s.data(), id } as Receipt) : null), () => setSale(null)),
      onSnapshot(doc(db, 'settings', 'business'), (s) => setHeading(s.data() ?? {}), () => setHeading({})),
    ];
    if (owner) stops.push(onSnapshot(doc(db, 'refunds', id), (s) => setRefund((s.data() as Refund) ?? null), () => setRefund(undefined)));
    return () => stops.forEach((stop) => stop());
  }, [id, owner]);
  if (refunding && sale) return <RefundForm sale={sale} close={() => setRefunding(false)} />;
  return (
    <Dialog title="Receipt" close={close}>
      {!sale ? (
        <p>{sale === null ? 'Receipt unavailable.' : 'Loading receipt…'}</p>
      ) : (
        <>
          <div id="receipt" className="mx-auto max-w-[280px] space-y-2 font-mono text-[11px] leading-5">
            <div className="text-center">
              <strong className="text-sm">{heading.businessName || 'Star Enterprise'}</strong>
              {heading.address && <p>{heading.address}</p>}
              {heading.phone && <p>{heading.phone}</p>}
            </div>
            <p className="border-t border-dashed pt-2">
              {sale.receiptNumber}
              <br />
              {sale.createdAt?.toDate().toLocaleString('en-GB', { timeZone: 'Africa/Harare' })}
              <br />
              Cashier: {sale.cashierName}
            </p>
            <div className="border-y border-dashed py-2">
              {sale.lines.map((l) => (
                <div key={l.productId}>
                  {l.name}
                  <div className="flex justify-between gap-2">
                    <span>
                      {quantity(l.quantityMilli)} {l.unit} × {money(l.price.minor, l.price.currency)}
                    </span>
                    <span>{money(l.subtotalMinor, l.price.currency)}</span>
                  </div>
                </div>
              ))}
            </div>
            <div className="flex justify-between text-sm font-bold">
              <span>TOTAL</span>
              <span>{money(sale.total.minor, sale.total.currency)}</span>
            </div>
            <p>Paid: {sale.paymentMethod}</p>
            {sale.payment.tenderedMinor !== undefined && (
              <p>
                Tendered {money(sale.payment.tenderedMinor, sale.total.currency)}
                <br />
                Change {money(sale.payment.changeMinor ?? 0, sale.total.currency)}
              </p>
            )}
            {sale.payment.reference && <p>Ref: {sale.payment.reference}</p>}
            {heading.receiptFooter && <p className="border-t border-dashed pt-2 text-center">{heading.receiptFooter}</p>}
          </div>
          {refund && (
            <p role="status" className="rounded-lg bg-[#fff6e5] p-3 text-[#8a5a00]">
              {refund.full ? 'Refunded' : 'Partly refunded'} {money(refund.amount.minor, refund.amount.currency)} · {refund.reason}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => window.print()}>
              <Printer size={14} /> Print receipt
            </Button>
            {owner && refund === null && (
              <Button variant="secondary" disabled={!sale.posted} onClick={() => setRefunding(true)}>
                <RotateCcw size={14} /> Refund
              </Button>
            )}
          </div>
        </>
      )}
    </Dialog>
  );
}

function History({ uid, owner, open, close }: { uid: string; owner: boolean; open: (id: string) => void; close: () => void }) {
  const [sales, setSales] = useState<Receipt[] | null>();
  useEffect(
    () =>
      onSnapshot(
        query(
          collection(db, 'sales'),
          where('businessId', '==', 'star'),
          where('branchId', '==', 'main'),
          ...(owner ? [] : [where('actorUid', '==', uid)]),
          orderBy('createdAt', 'desc'),
          limit(50),
        ),
        (s) => setSales(s.docs.map((d) => ({ ...d.data(), id: d.id }) as Receipt).filter((r) => r.receiptNumber)),
        () => setSales(null),
      ),
    [owner, uid],
  );
  return (
    <Dialog title={owner ? 'Recent transactions' : 'My transactions'} close={close}>
      {!sales
        ? sales === null
          ? 'Transactions unavailable.'
          : 'Loading…'
        : !sales.length
          ? 'No sales yet.'
          : sales.map((s) => (
              <button key={s.id} className="flex w-full justify-between gap-3 border-t py-2 text-left" onClick={() => open(s.id)}>
                <span>
                  <strong className="text-[#174A24]">{s.receiptNumber}</strong>
                  <span className="block text-[#667069]">
                    {s.createdAt?.toDate().toLocaleString()} · {s.cashierName} · {s.paymentMethod}
                  </span>
                </span>
                <span className="shrink-0 font-semibold tabular-nums">{money(s.total.minor, s.total.currency)}</span>
              </button>
            ))}
    </Dialog>
  );
}

export default function Pos({ uid, owner }: { uid: string; owner: boolean }) {
  const rows = useRecords<Item>('products');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [cart, setCart] = useState<Line[]>([]);
  const [held, setHeld] = useState<Line[][]>([]);
  const [currency, setCurrency] = useState<'USD' | 'ZiG'>('USD');
  const [online, setOnline] = useState(false);
  const [tendered, setTendered] = useState('');
  const [reference, setReference] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [rate, setRate] = useState<Rate>();
  const [rateError, setRateError] = useState('');
  const [message, setMessage] = useState('');
  const [view, setView] = useState<'expense' | 'history' | { receipt: string }>();
  const scan = useRef<HTMLDivElement>(null);
  const { run, busy, error, setError } = useCommand<{ saleId: string; total: { minor: number; currency: string }; payment: { changeMinor?: number } }>('completeSale');

  const active = useMemo(
    () => (rows ?? []).filter((p) => p.active).sort((a, b) => a.name.localeCompare(b.name)),
    [rows],
  );
  const term = search.trim().toLowerCase();
  const shown = active
    .filter(
      (p) =>
        (!category || p.category === category) &&
        (!term || [p.name, p.sku, p.barcode].some((v) => v?.toLowerCase().includes(term))),
    )
    .slice(0, 60);

  const lines = cart.map((line) => {
    const item = active.find((p) => p.id === line.id);
    let quantityMilli = 0;
    try {
      quantityMilli = parseAmount(line.qty, 'Quantity', 3);
    } catch {
      /* Shown as invalid below */
    }
    const problem = !item
      ? 'No longer available'
      : !quantityMilli
        ? 'Enter a quantity'
        : quantityMilli > item.quantityMilli
          ? `Only ${quantity(item.quantityMilli)} left`
          : item.sellingPrice.minor !== line.price.minor || item.sellingPrice.currency !== line.price.currency
            ? 'Price changed'
            : '';
    return { ...line, item, quantityMilli, problem };
  });
  const needsRate = currency === 'ZiG' || lines.some((l) => l.price.currency === 'ZiG');
  const loadRate = useCallback(async () => {
    setRateError('');
    try {
      setRate(await getRate());
    } catch (failure) {
      setRate(undefined);
      setRateError(explain(failure));
    }
  }, []);
  useEffect(() => {
    if (needsRate) queueMicrotask(loadRate);
  }, [needsRate, loadRate]);

  const total = quoteTotal(
    lines.map((l) => ({ ...l.price, quantityMilli: l.quantityMilli })),
    currency,
    needsRate ? rate?.zigPerUsd : undefined,
  );
  let cash = 0;
  try {
    cash = parseAmount(tendered, 'Cash received');
  } catch {
    /* Completing the sale reports it */
  }
  const ready =
    !!cart.length && cart.length <= MAX_LINES && !!total && !lines.some((l) => l.problem) && (online ? confirmed : cash >= total);

  function resetPayment() {
    setTendered('');
    setReference('');
    setConfirmed(false);
    setError('');
  }
  function add(p: Item) {
    setMessage('');
    setConfirmed(false);
    setCart((now) => {
      const line = now.find((l) => l.id === p.id);
      if (!line) return [...now, { id: p.id, qty: '1', price: p.sellingPrice }];
      return now.map((l) => (l === line ? { ...l, qty: quantity(milli(l.qty) + 1000) } : l));
    });
  }
  const milli = (qty: string) => {
    try {
      return parseAmount(qty, 'Quantity', 3);
    } catch {
      return 0;
    }
  };
  function change(id: string, qty: string) {
    setConfirmed(false);
    setCart((now) => now.map((l) => (l.id === id ? { ...l, qty } : l)));
  }
  const remove = (id: string) => {
    setConfirmed(false);
    setCart((now) => now.filter((l) => l.id !== id));
  };

  async function complete() {
    if (!ready || total === null) return;
    const result = await run({
      items: lines.map((l) => ({ productId: l.id, quantityMilli: l.quantityMilli, expectedPrice: { currency: l.price.currency, minor: l.price.minor } })),
      accountId: online ? 'USD_ONLINE' : 'USD_CASH',
      currency,
      ...(needsRate ? { rateVersion: rate!.version } : {}),
      ...(online
        ? { confirmed: true, confirmedMinor: total, ...(reference.trim() ? { reference: reference.trim() } : {}) }
        : { tenderedMinor: cash }),
    });
    if (!result) {
      if (needsRate) void loadRate();
      return;
    }
    setCart([]);
    resetPayment();
    setMessage(
      `Sale complete · ${money(result.total.minor, result.total.currency)}` +
        (result.payment.changeMinor ? ` · Change ${money(result.payment.changeMinor, result.total.currency)}` : ''),
    );
    setView({ receipt: result.saleId });
  }

  return (
    <section className="space-y-3 text-xs">
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="secondary" onClick={() => setView('history')}>
          <ReceiptText size={14} /> {owner ? 'Recent transactions' : 'My transactions'}
        </Button>
        <Button variant="secondary" onClick={() => setView('expense')}>
          <WalletCards size={14} /> Record expense
        </Button>
      </div>
      {message && (
        <p role="status" className="rounded-lg bg-[#e9f6e7] p-3 font-semibold text-[#174A24]">
          {message}
        </p>
      )}
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 space-y-3">
          <div
            ref={scan}
            onKeyDown={(e) => {
              // Barcode scanners type the code and press Enter.
              if (e.key !== 'Enter' || !term) return;
              e.preventDefault();
              if (!rows) return setMessage('Products are still loading. Press Enter again in a moment.');
              const exact = active.filter((p) => [p.barcode, p.sku].some((v) => v?.toLowerCase() === term));
              const match = exact[0] ?? (shown.length === 1 ? shown[0] : undefined);
              if (match?.quantityMilli) add(match);
              else setMessage(match ? match.name + ' is out of stock.' : 'No product matches that code.');
              setSearch('');
            }}
          >
            <SearchBox value={search} onChange={setSearch} placeholder="Scan barcode or search products" />
          </div>
          <div className="flex flex-wrap gap-1.5">
            {['', ...Array.from(new Set(active.map((p) => p.category)))].map((c) => (
              <button
                key={c}
                aria-pressed={category === c}
                onClick={() => setCategory(c)}
                className={cn(
                  'rounded-lg px-3 py-2 text-[11px] font-semibold',
                  category === c ? 'bg-[#174A24] text-white' : 'bg-white text-[#56625a] hover:bg-[#edf4ea]',
                )}
              >
                {c || 'All categories'}
              </button>
            ))}
          </div>
          {!shown.length && (
            <Card className="p-4">
              {rows === null ? 'Catalogue unavailable.' : !rows ? 'Loading products…' : 'No matching products.'}
            </Card>
          )}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
            {shown.map((p) => (
              <button
                key={p.id}
                disabled={!p.quantityMilli || !p.sellingPrice.minor}
                onClick={() => add(p)}
                className="min-w-0 rounded-xl border border-[#E3E9E0] bg-white p-3 text-left hover:border-[#174A24] disabled:cursor-not-allowed disabled:opacity-50"
              >
                <span className="block font-semibold [overflow-wrap:anywhere]">{p.name}</span>
                <span className="mt-2 block font-bold text-[#174A24] tabular-nums">
                  {money(p.sellingPrice.minor, p.sellingPrice.currency)}
                </span>
                <span className="block text-[10px] text-[#667069]">
                  {p.quantityMilli ? `${quantity(p.quantityMilli)} ${p.unit} left` : 'Out of stock'}
                </span>
              </button>
            ))}
          </div>
        </div>
        <Card title="Current sale" className="lg:sticky lg:top-4">
          <fieldset disabled={busy} className="min-w-0 space-y-3 p-4">
            {!cart.length && <p className="py-4 text-center text-[#667069]">Select or scan a product to start.</p>}
            {lines.map((l) => (
              <div key={l.id} className="border-b pb-2">
                <div className="flex justify-between gap-2">
                  <strong className="[overflow-wrap:anywhere]">{l.item?.name ?? 'Product'}</strong>
                  <button aria-label={'Remove ' + (l.item?.name ?? 'product')} onClick={() => remove(l.id)}>
                    <X size={14} />
                  </button>
                </div>
                <div className="mt-1 flex items-center gap-1">
                  <Button
                    variant="secondary"
                    className="!p-2"
                    onClick={() => (l.quantityMilli > 1000 ? change(l.id, quantity(l.quantityMilli - 1000)) : remove(l.id))}
                  >
                    <Minus size={12} aria-label="Less" />
                  </Button>
                  <input
                    aria-label={'Quantity of ' + (l.item?.name ?? 'product')}
                    className="field !w-16 text-center"
                    inputMode="decimal"
                    value={l.qty}
                    onChange={(e) => change(l.id, e.target.value)}
                  />
                  <Button variant="secondary" className="!p-2" onClick={() => change(l.id, quantity(l.quantityMilli + 1000))}>
                    <Plus size={12} aria-label="More" />
                  </Button>
                  <span className="ml-auto font-semibold tabular-nums">
                    {money(lineTotal(l.price.minor, l.quantityMilli), l.price.currency)}
                  </span>
                </div>
                {l.problem && (
                  <p className="mt-1 text-red-700">
                    {l.problem}{' '}
                    {l.problem === 'Price changed' && (
                      <button
                        className="underline"
                        onClick={() => {
                          setConfirmed(false);
                          setCart((now) => now.map((x) => (x.id === l.id ? { ...x, price: l.item!.sellingPrice } : x)));
                        }}
                      >
                        Use {money(l.item!.sellingPrice.minor, l.item!.sellingPrice.currency)}
                      </button>
                    )}
                  </p>
                )}
              </div>
            ))}
            <div className="grid grid-cols-2 gap-2">
              <label>
                <FieldLabel>Payment method</FieldLabel>
                <select
                  className="field"
                  value={online ? 'online' : 'cash'}
                  onChange={(e) => {
                    setOnline(e.target.value === 'online');
                    resetPayment();
                  }}
                >
                  <option value="cash">Cash</option>
                  <option value="online">Online / EcoCash / Card</option>
                </select>
              </label>
              <label>
                <FieldLabel>Payment currency</FieldLabel>
                <select
                  className="field"
                  value={currency}
                  onChange={(e) => {
                    setCurrency(e.target.value as 'USD' | 'ZiG');
                    resetPayment();
                  }}
                >
                  <option>USD</option>
                  <option>ZiG</option>
                </select>
              </label>
            </div>
            {needsRate && (
              <p className="text-[#56625a]">
                {rate ? `Rate: 1 USD = ${rate.zigPerUsd} ZiG` : rateError || 'Loading rate…'}{' '}
                <button className="underline" onClick={loadRate}>
                  Refresh
                </button>
              </p>
            )}
            <div className="flex justify-between rounded-lg bg-[#f3f7f1] p-3 text-base font-bold">
              <span>Total</span>
              <span className="tabular-nums" data-testid="sale-total">
                {total === null ? '—' : money(total, currency)}
              </span>
            </div>
            {online ? (
              <>
                <label className="block">
                  <FieldLabel>Payment reference (optional)</FieldLabel>
                  <input className="field" maxLength={120} value={reference} onChange={(e) => setReference(e.target.value)} />
                </label>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={confirmed} disabled={!total} onChange={(e) => setConfirmed(e.target.checked)} />
                  I confirm {total ? money(total, currency) : 'the exact amount'} was received
                </label>
              </>
            ) : (
              <>
                <label className="block">
                  <FieldLabel>Cash received</FieldLabel>
                  <input className="field" inputMode="decimal" placeholder="0.00" value={tendered} onChange={(e) => setTendered(e.target.value)} />
                </label>
                {!!total && cash >= total && (
                  <p className="flex justify-between font-semibold">
                    <span>Change</span>
                    <span className="tabular-nums">{money(cash - total, currency)}</span>
                  </p>
                )}
              </>
            )}
            <Failure>{cart.length > MAX_LINES ? `One sale holds up to ${MAX_LINES} different products. Complete this sale, then start another.` : error}</Failure>
            <Button className="w-full py-3" disabled={!ready} onClick={complete}>
              {busy ? 'Completing…' : 'Complete sale'}
            </Button>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="secondary"
                disabled={!cart.length}
                onClick={() => {
                  setHeld([...held, cart]);
                  setCart([]);
                  resetPayment();
                }}
              >
                <Pause size={13} /> Hold sale
              </Button>
              {!!held.length && !cart.length && (
                <Button
                  variant="secondary"
                  onClick={() => {
                    setCart(held[held.length - 1]);
                    setHeld(held.slice(0, -1));
                  }}
                >
                  <RotateCcw size={13} /> Resume held ({held.length})
                </Button>
              )}
              <Button
                variant="ghost"
                disabled={!cart.length}
                onClick={() => {
                  setCart([]);
                  resetPayment();
                }}
              >
                Clear
              </Button>
            </div>
          </fieldset>
        </Card>
      </div>
      {view === 'expense' && (
        <ExpenseForm
          owner={owner}
          close={(m) => {
            setView(undefined);
            if (m) setMessage(m);
          }}
        />
      )}
      {view === 'history' && (
        <History uid={uid} owner={owner} open={(receipt) => setView({ receipt })} close={() => setView(undefined)} />
      )}
      {typeof view === 'object' && <ReceiptView key={view.receipt} id={view.receipt} owner={owner} close={() => setView(undefined)} />}
    </section>
  );
}
