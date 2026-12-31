import { useEffect, useState, type FormEvent } from 'react';
import { collection, limit, onSnapshot, orderBy, query, where, type Timestamp } from 'firebase/firestore';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { db } from '@/lib/firebase';
import type { Money } from '@/lib/backend/contracts';
import { Badge, Button, Card, FieldLabel, cn } from './controls';
import { useCommand } from './commands';
import Dialog from './dialog';
import ExpenseForm from './expense';
import { accountOptions, Failure, Input, Select, Stat } from './fields';
import { accountName, businessDay, money, parseAmount } from './money';
import { quantity, useRecords } from './products';
import { useReport, type Report } from './report';
import TillForm, { tillResult } from './till';

type Account = { id: string; accountId: 'USD_CASH' | 'USD_ONLINE'; balanceMinor: number; opened: boolean };
type Entry = { id: string; accountId: string; direction: string; type: string; amount: Money; usdMinor: number; balanceAfterMinor: number; createdAt: Timestamp };
type Expense = { id: string; description: string; notes: string; amount: Money; usdMinor: number; accountId: string; expenseDate: string };
type TillCount = { id: string; usdMinor: number; zigMinor: number; countedMinor: number; expectedMinor: number; differenceMinor: number; notes: string; createdAt: Timestamp };
const labels: Record<string, string> = {
  OPENING_BALANCE: 'Opening balance',
  POS_SALE: 'Sale',
  SALE_REFUND: 'Refund',
  INVENTORY_PURCHASE: 'Stock purchase',
  OPERATING_EXPENSE: 'Expense',
  CREDITOR_REPAYMENT: 'Creditor repayment',
  INTERNAL_TRANSFER: 'Transfer',
  TILL_DIFFERENCE: 'Till difference',
};

function useLatest<T>(name: string, field: string) {
  const [rows, setRows] = useState<T[] | null>();
  useEffect(
    () =>
      onSnapshot(
        query(collection(db, name), where('businessId', '==', 'star'), where('branchId', '==', 'main'), orderBy(field, 'desc'), limit(100)),
        (s) => setRows(s.docs.map((d) => ({ ...d.data(), id: d.id }) as T)),
        () => setRows(null),
      ),
    [name, field],
  );
  return rows;
}

function OpenAccount({ account }: { account: Account }) {
  const { run, busy, error } = useCommand('manageFinance');
  const label = 'Opening balance for ' + accountName(account.accountId);
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const value = String(new FormData(e.currentTarget).get(label));
    void run(() => ({ action: 'open', accountId: account.accountId, usdMinor: parseAmount(value, 'Opening balance') }));
  }
  return (
    <form onSubmit={submit} className="space-y-2">
      <Input label={label} inputMode="decimal" placeholder="USD, enter 0 if empty" />
      <Failure>{error}</Failure>
      <Button type="submit" disabled={busy}>Set opening balance</Button>
      <p className="text-[10px] text-[#667069]">This can only be set once. Count carefully.</p>
    </form>
  );
}

function Transfer({ close }: { close: (m: string) => void }) {
  const { run, busy, error } = useCommand('manageFinance');
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const from = String(data.get('From'));
    const done = await run(() => {
      const usdMinor = parseAmount(String(data.get('Amount in USD')), 'Amount');
      if (!usdMinor) throw new Error('Enter an amount above zero.');
      return { action: 'transfer', accountId: from, destinationId: from === 'USD_CASH' ? 'USD_ONLINE' : 'USD_CASH', usdMinor };
    });
    if (done) close('Transfer posted.');
  }
  return (
    <Dialog title="Transfer between accounts" busy={busy} close={() => close('')}>
      <form onSubmit={submit} className="space-y-3">
        <Select label="From" options={accountOptions} />
        <p>The money moves to the other account. It is not income or an expense.</p>
        <Input label="Amount in USD" inputMode="decimal" />
        <Failure>{error}</Failure>
        <Button type="submit" disabled={busy}>{busy ? 'Posting…' : 'Transfer'}</Button>
      </form>
    </Dialog>
  );
}

function exportCsv(r: Report) {
  // Quote every cell and neutralise text a spreadsheet would run as a formula.
  const cell = (v: string | number) => {
    const text = typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? "'" + v : String(v);
    return '"' + text.replace(/"/g, '""') + '"';
  };
  const usd = (n: number) => (n / 100).toFixed(2);
  const rows: (string | number)[][] = [
    ['Star Enterprise report', r.from, r.to],
    [],
    ['Sales', r.salesCount],
    ['Revenue after refunds USD', usd(r.revenueMinor)],
    ['Refunds USD', usd(r.refunds.minor)],
    ['Cost of goods sold USD', usd(r.cogsMinor)],
    ['Gross profit USD', usd(r.grossProfitMinor)],
    ['Expenses USD', usd(r.expensesMinor)],
    ['Stock count losses USD', usd(r.stockLossMinor)],
    ['Till differences USD', usd(r.till.differenceMinor)],
    ['Net operating profit USD', usd(r.netProfitMinor)],
    ['Stock bought, paid USD', usd(r.purchases.paidMinor)],
    ['Stock bought, credit USD', usd(r.purchases.creditMinor)],
    ['Creditor repayments USD', usd(r.repaymentsMinor)],
    ['Exchange difference on debts USD', usd(r.exchangeGainMinor)],
    [],
    ['Date', 'Revenue', 'Cost of goods', 'Expenses', 'Stock losses', 'Till difference', 'Net profit'],
    ...r.daily.map((d) => [d.date, usd(d.revenueMinor), usd(d.cogsMinor), usd(d.expensesMinor), usd(d.stockLossMinor), usd(d.tillDifferenceMinor), usd(d.netProfitMinor)]),
    [],
    ['Product', 'Quantity', 'Unit', 'USD sales', 'ZiG sales'],
    ...r.products.map((p) => [p.name, p.quantityMilli / 1000, p.unit, usd(p.usd), usd(p.zig)]),
    [],
    ['Cashier', 'Sales', 'Revenue USD'],
    ...r.cashiers.map((c) => [c.name, c.sales, usd(c.revenueUsdMinor)]),
  ];
  const url = URL.createObjectURL(new Blob(['\ufeff' + rows.map((x) => x.map(cell).join(',')).join('\r\n')], { type: 'text/csv' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `star-enterprise-${r.from}-to-${r.to}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

const tabs = ['Reports', 'Transactions', 'Expenses', 'Till counts'] as const;
export default function Accounts() {
  const accounts = useRecords<Account>('financialAccounts');
  const entries = useLatest<Entry>('financialTransactions', 'createdAt');
  const expenses = useLatest<Expense>('expenses', 'expenseDate');
  const counts = useLatest<TillCount>('tillCounts', 'createdAt');
  const setup = useCommand('manageFinance');
  const [tab, setTab] = useState<(typeof tabs)[number]>('Reports');
  const [from, setFrom] = useState(businessDay(-6));
  const [to, setTo] = useState(businessDay());
  const [view, setView] = useState<'transfer' | 'expense' | 'till'>();
  const [message, setMessage] = useState('');
  const { report: r, error, loading, refresh } = useReport(from, to);
  const balances = (accounts ?? []).filter((a) => a.accountId);
  const cash = balances.find((a) => a.accountId === 'USD_CASH');
  function close(m: string) {
    setView(undefined);
    setMessage(m);
    if (m) refresh();
  }
  return (
    <section className="space-y-3 text-xs [overflow-wrap:anywhere]">
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="secondary" onClick={() => setView('expense')}>Record expense</Button>
        <Button variant="secondary" disabled={balances.filter((a) => a.opened).length < 2} onClick={() => setView('transfer')}>Transfer</Button>
        <Button disabled={balances.filter((a) => a.opened).length < 2} onClick={() => setView('till')}>Count till</Button>
      </div>
      {message && <p role="status" className="text-[#174A24]">{message}</p>}
      {accounts === null ? <p role="alert">Accounts unavailable.</p> : accounts && balances.length < 2 && (
        <Card className="space-y-2 p-4">
          <p>Set up the USD Cash and USD Online accounts before the first sale.</p>
          <Failure>{setup.error}</Failure>
          <Button disabled={setup.busy} onClick={() => void setup.run({ action: 'initialize' })}>Set up accounts</Button>
        </Card>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        {balances.map((a) => (
          <Card key={a.id} className="p-4">
            <div className="mb-2 text-[#758078]">{accountName(a.accountId)}</div>
            {a.opened ? <div className="text-xl font-semibold tabular-nums">{money(a.balanceMinor)}</div> : <OpenAccount account={a} />}
          </Card>
        ))}
      </div>
      <div role="tablist" className="flex flex-wrap gap-1 border-b">
        {tabs.map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={cn('border-b-2 px-3 py-2 font-semibold', tab === t ? 'border-[#174A24] text-[#174A24]' : 'border-transparent text-[#667069]')}>{t}</button>
        ))}
      </div>
      {tab === 'Reports' && (
        <>
          <div className="flex flex-wrap items-end gap-2">
            <label><FieldLabel>From</FieldLabel><input type="date" className="field" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} /></label>
            <label><FieldLabel>To</FieldLabel><input type="date" className="field" value={to} min={from} max={businessDay()} onChange={(e) => e.target.value && setTo(e.target.value)} /></label>
            {([['Today', 0], ['7 days', -6], ['30 days', -29]] as const).map(([label, offset]) => (
              <Button key={label} variant="secondary" onClick={() => { setFrom(businessDay(offset)); setTo(businessDay()); }}>{label}</Button>
            ))}
            <Button variant="ghost" disabled={loading} onClick={refresh}>Refresh</Button>
            <Button variant="secondary" disabled={!r} onClick={() => r && exportCsv(r)}>Export CSV</Button>
          </div>
          <Failure>{error}</Failure>
          {loading && <p>Calculating report…</p>}
          {r && (
            <>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <Stat label="Revenue" value={money(r.revenueMinor)} detail={`${r.salesCount} sales${r.refunds.count ? `, less ${money(r.refunds.minor)} refunded` : ''}`} />
                <Stat label="Cost of goods sold" value={money(r.cogsMinor)} detail="At historical cost" />
                <Stat label="Gross profit" value={money(r.grossProfitMinor)} detail="Revenue less cost of goods" alert={r.grossProfitMinor < 0} />
                <Stat label="Expenses" value={money(r.expensesMinor)} detail="Approved expenses" />
                <Stat label="Net operating profit" value={money(r.netProfitMinor)} detail={'Gross profit less expenses' + (r.stockLossMinor || r.till.differenceMinor ? ', after stock and till differences' : '')} alert={r.netProfitMinor < 0} />
                <Stat label="Stock purchases" value={money(r.purchases.paidMinor + r.purchases.creditMinor)} detail={`${money(r.purchases.creditMinor)} on credit. Not an expense`} />
                <Stat label="Creditor repayments" value={money(r.repaymentsMinor)} detail="Not an expense" />
                {!!r.stockLossMinor && <Stat label="Stock count losses" value={money(r.stockLossMinor)} detail="Missing stock less extra stock found" alert={r.stockLossMinor > 0} />}
                {!!r.till.count && <Stat label="Till differences" value={money(r.till.differenceMinor)} detail={`${r.till.count} till ${r.till.count === 1 ? 'count' : 'counts'}. Below zero means money is missing`} alert={r.till.differenceMinor < 0} />}
                <Stat label="Exchange difference" value={money(r.exchangeGainMinor)} detail="On ZiG debts, outside operating profit" alert={r.exchangeGainMinor < 0} />
              </div>
              {!!r.waiting && <p role="alert">Some sales are not in this report yet. Set both opening balances to add them.</p>}
              {!!r.needsReview && <p role="alert">{r.needsReview} sales do not match the recorded stock or their own total. Count the stock and check those receipts.</p>}
              <Card title="Daily revenue and net profit (USD)">
                <div className="h-64 p-3">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={r.daily.map((d) => ({ day: d.date.slice(5), Revenue: d.revenueMinor / 100, 'Net profit': d.netProfitMinor / 100 }))}>
                      <CartesianGrid stroke="#edf1eb" vertical={false} />
                      <XAxis dataKey="day" tickLine={false} axisLine={false} tick={{ fontSize: 10 }} />
                      <YAxis tickLine={false} axisLine={false} tick={{ fontSize: 10 }} width={48} />
                      <Tooltip formatter={(v) => 'USD ' + Number(v).toFixed(2)} />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Bar dataKey="Revenue" fill="#174A24" isAnimationActive={false} />
                      <Bar dataKey="Net profit" fill="#7cae2f" isAnimationActive={false} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </Card>
              <div className="grid gap-3 lg:grid-cols-2">
                <Card title={'Products sold' + (r.refunds.count ? ' (before refunds)' : '')}>
                  {!r.products.length && <p className="p-4">No sales in this period.</p>}
                  {r.products.map((p) => (
                    <p key={p.productId} className="flex justify-between gap-3 border-b px-4 py-2 last:border-0">
                      <span>{p.name} · {quantity(p.quantityMilli)} {p.unit}</span>
                      <span className="shrink-0 tabular-nums">{[p.usd && money(p.usd), p.zig && money(p.zig, 'ZiG')].filter(Boolean).join(' + ')}</span>
                    </p>
                  ))}
                </Card>
                <Card title={'Sales by cashier' + (r.refunds.count ? ' (before refunds)' : '')}>
                  {!r.cashiers.length && <p className="p-4">No sales in this period.</p>}
                  {r.cashiers.map((c) => (
                    <p key={c.uid} className="flex justify-between border-b px-4 py-2 last:border-0">
                      <span>{c.name} · {c.sales} sales</span>
                      <span className="tabular-nums">{money(c.revenueUsdMinor)}</span>
                    </p>
                  ))}
                </Card>
              </div>
            </>
          )}
        </>
      )}
      {tab === 'Transactions' && (
        <Card>
          <p className="border-b p-3 text-[#667069]">Latest 100 account entries</p>
          {!entries ? <p className="p-4">{entries === null ? 'Transactions unavailable.' : 'Loading…'}</p> : !entries.length ? <p className="p-4">No entries yet.</p> : entries.map((e) => (
            <div key={e.id} className="flex justify-between gap-3 border-b px-4 py-2 last:border-0">
              <span>
                <Badge tone={e.direction === 'CREDIT' ? 'green' : 'neutral'}>{labels[e.type] ?? e.type}</Badge> {accountName(e.accountId)}
                <span className="block text-[#667069]">{e.createdAt?.toDate().toLocaleString()}</span>
              </span>
              <span className="shrink-0 text-right tabular-nums">
                {e.direction === 'CREDIT' ? '+' : '−'}{money(e.usdMinor)}
                {e.amount.currency !== 'USD' && <span className="block text-[#667069]">{money(e.amount.minor, e.amount.currency)}</span>}
                <span className="block text-[#667069]">Balance {money(e.balanceAfterMinor)}</span>
              </span>
            </div>
          ))}
        </Card>
      )}
      {tab === 'Expenses' && (
        <Card>
          <p className="border-b p-3 text-[#667069]">Latest 100 expenses</p>
          {!expenses ? <p className="p-4">{expenses === null ? 'Expenses unavailable.' : 'Loading…'}</p> : !expenses.length ? <p className="p-4">No expenses yet.</p> : expenses.map((e) => (
            <p key={e.id} className="flex justify-between gap-3 border-b px-4 py-2 last:border-0">
              <span>{e.description}<span className="block text-[#667069]">{e.expenseDate} · {accountName(e.accountId)} {e.notes && '· ' + e.notes}</span></span>
              <span className="shrink-0 tabular-nums">{money(e.amount.minor, e.amount.currency)}</span>
            </p>
          ))}
        </Card>
      )}
      {tab === 'Till counts' && (
        <Card>
          <p className="border-b p-3 text-[#667069]">Latest 100 till counts</p>
          {!counts ? <p className="p-4">{counts === null ? 'Till counts unavailable.' : 'Loading…'}</p> : !counts.length ? <p className="p-4">No till counts yet. Count the cash at the end of each day.</p> : counts.map((c) => (
            <p key={c.id} className="flex justify-between gap-3 border-b px-4 py-2 last:border-0">
              <span>
                <Badge tone={c.differenceMinor < 0 ? 'red' : c.differenceMinor ? 'orange' : 'green'}>{tillResult(c.differenceMinor)}</Badge>
                <span className="block text-[#667069]">{c.createdAt?.toDate().toLocaleString()} {c.notes && '· ' + c.notes}</span>
              </span>
              <span className="shrink-0 text-right tabular-nums">
                {money(c.countedMinor)}
                {!!c.zigMinor && <span className="block text-[#667069]">{money(c.usdMinor)} + {money(c.zigMinor, 'ZiG')}</span>}
                <span className="block text-[#667069]">Expected {money(c.expectedMinor)}</span>
              </span>
            </p>
          ))}
        </Card>
      )}
      {view === 'till' && cash && <TillForm expectedMinor={cash.balanceMinor} close={close} />}
      {view === 'expense' && <ExpenseForm owner close={close} />}
      {view === 'transfer' && <Transfer close={close} />}
    </section>
  );
}
