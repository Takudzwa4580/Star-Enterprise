import { useState, type FormEvent } from 'react';
import type { Timestamp } from 'firebase/firestore';
import type { Money } from '@/functions/src/contracts';
import { Badge, Button, Card, FieldLabel, SearchBox } from './controls';
import { useCommand } from './commands';
import Dialog from './dialog';
import { accountOptions, currencyOptions, Failure, Input, Select, Stat } from './fields';
import { accountName, businessDay, money, parseAmount } from './money';
import { useRecords } from './products';

type Debt = {
  id: string;
  obligationId: string;
  creditorName: string;
  phone?: string;
  description?: string;
  type: string;
  amount: Money;
  outstanding: Money;
  dueDate: string | null;
  status: string;
  createdAt: Timestamp;
};
type Repayment = { id: string; obligationId: string; amount: Money; accountId: string; notes: string; createdAt: Timestamp };

function AddCreditor({ close }: { close: (m: string) => void }) {
  const { run, busy, error } = useCommand('manageCreditor');
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const text = (key: string) => String(data.get(key) ?? '').trim();
    const done = await run(() => {
      const amountMinor = parseAmount(text('Amount owed'), 'Amount owed');
      if (!text('Creditor name') || !text('Reason')) throw new Error('Enter the creditor name and reason.');
      if (!amountMinor) throw new Error('Enter an amount above zero.');
      return {
        action: 'add',
        creditorName: text('Creditor name'),
        phone: text('Phone'),
        description: text('Reason'),
        currency: text('Currency'),
        amountMinor,
        dueDate: text('Due date') || null,
      };
    });
    if (done) close('Creditor added.');
  }
  return (
    <Dialog title="Add creditor" busy={busy} close={() => close('')}>
      <p className="text-[#56625a]">
        For debts that exist outside stock purchases. Buy stock on credit from Products instead.
      </p>
      <form onSubmit={submit} className="space-y-4">
        <fieldset disabled={busy} className="grid min-w-0 gap-3 sm:grid-cols-2">
          <Input label="Creditor name" />
          <Input label="Phone" maxLength={32} placeholder="Optional" />
          <Input label="Amount owed" inputMode="decimal" />
          <Select label="Currency" options={currencyOptions} />
          <Input label="Reason" />
          <Input label="Due date" type="date" />
        </fieldset>
        <Failure>{error}</Failure>
        <Button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save creditor'}</Button>
      </form>
    </Dialog>
  );
}

function Detail({ debt, close }: { debt: Debt; close: (m: string) => void }) {
  const repayments = useRecords<Repayment>('creditorRepayments');
  const { run, busy, error } = useCommand('manageCreditor');
  const mine = (repayments ?? [])
    .filter((r) => r.obligationId === debt.obligationId)
    .sort((a, b) => b.createdAt.toMillis() - a.createdAt.toMillis());
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const text = (key: string) => String(data.get(key) ?? '').trim();
    const done = await run(() => {
      const amountMinor = parseAmount(text('Repayment amount'), 'Repayment amount');
      if (!amountMinor) throw new Error('Enter an amount above zero.');
      if (amountMinor > debt.outstanding.minor) throw new Error('Repayment exceeds the outstanding balance.');
      return { action: 'repay', obligationId: debt.obligationId, amountMinor, accountId: text('Paid from'), notes: text('Notes') };
    });
    if (done) close('Repayment recorded.');
  }
  return (
    <Dialog title={debt.creditorName} busy={busy} close={() => close('')}>
      <p>
        {debt.type === 'INVENTORY_PAYABLE' ? 'Credit stock purchase' : debt.description} · Original{' '}
        {money(debt.amount.minor, debt.amount.currency)}
        {debt.phone && ' · ' + debt.phone}
      </p>
      <p className="text-sm font-semibold">Outstanding {money(debt.outstanding.minor, debt.outstanding.currency)}</p>
      {debt.status === 'OPEN' && (
        <form onSubmit={submit} className="space-y-3 rounded-lg bg-[#f7faf6] p-3">
          <fieldset disabled={busy} className="grid min-w-0 gap-3 sm:grid-cols-2">
            <Input label="Repayment amount" inputMode="decimal" placeholder={debt.amount.currency} />
            <Select label="Paid from" options={accountOptions} />
            <Input label="Notes" className="sm:col-span-2" maxLength={500} />
          </fieldset>
          <Failure>{error}</Failure>
          <Button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Record repayment'}</Button>
        </form>
      )}
      <h3 className="font-semibold">Repayment history</h3>
      {repayments === null ? 'History unavailable.' : !repayments ? 'Loading…' : !mine.length && 'No repayments yet.'}
      {mine.map((r) => (
        <p key={r.id} className="flex justify-between border-t pt-2">
          <span>
            {r.createdAt.toDate().toLocaleString()} · {accountName(r.accountId)} {r.notes && '· ' + r.notes}
          </span>
          <strong>{money(r.amount.minor, r.amount.currency)}</strong>
        </p>
      ))}
    </Dialog>
  );
}

export default function Creditors() {
  const rows = useRecords<Debt>('creditors');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('open');
  const [message, setMessage] = useState('');
  const [view, setView] = useState<string>();
  const today = businessDay();
  const debts = (rows ?? []).filter((d) => d.obligationId && d.outstanding);
  const open = debts.filter((d) => d.status === 'OPEN');
  const overdue = (d: Debt) => d.status === 'OPEN' && !!d.dueDate && d.dueDate < today;
  const owed = (c: string) => open.filter((d) => d.outstanding.currency === c).reduce((n, d) => n + d.outstanding.minor, 0);
  const term = search.trim().toLowerCase();
  const list = debts
    .filter((d) => (filter === 'all' ? true : filter === 'overdue' ? overdue(d) : filter === 'open' ? d.status === 'OPEN' : d.status === 'SETTLED'))
    .filter((d) => !term || [d.creditorName, d.description].some((v) => v?.toLowerCase().includes(term)))
    .sort((a, b) => (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999'));
  const selected = debts.find((d) => d.id === view);
  function close(m: string) {
    setView(undefined);
    setMessage(m);
  }
  if (rows === null) return <p role="alert">Creditors unavailable. Check access.</p>;
  if (!rows) return <p>Loading creditors…</p>;
  return (
    <section className="space-y-3 text-xs [overflow-wrap:anywhere]">
      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label="Outstanding in USD" value={money(owed('USD'))} detail="Owed by the business" />
        <Stat label="Outstanding in ZiG" value={money(owed('ZiG'), 'ZiG')} detail="Owed by the business" />
        <Stat label="Overdue" value={String(debts.filter(overdue).length)} detail={`${open.length} open balances`} alert={debts.some(overdue)} />
      </div>
      <div className="flex flex-wrap gap-2">
        <SearchBox className="basis-full sm:flex-1" value={search} onChange={setSearch} placeholder="Search creditor or reason" />
        <label>
          <span className="sr-only"><FieldLabel>Status</FieldLabel></span>
          <select aria-label="Status filter" className="field" value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="open">Open</option>
            <option value="overdue">Overdue</option>
            <option value="settled">Settled</option>
            <option value="all">All</option>
          </select>
        </label>
        <Button onClick={() => { setMessage(''); setView('add'); }}>Add creditor</Button>
      </div>
      {message && <p role="status" className="text-[#174A24]">{message}</p>}
      <Card className="overflow-hidden">
        {!list.length && <p className="p-4">No matching creditors.</p>}
        {list.map((d) => (
          <button key={d.id} onClick={() => { setMessage(''); setView(d.id); }} className="flex w-full items-center justify-between gap-3 border-b p-3 text-left last:border-0 hover:bg-[#fbfdf9]">
            <span className="min-w-0">
              <strong className="text-[#174A24]">{d.creditorName}</strong>
              <span className="block text-[#667069]">
                {d.type === 'INVENTORY_PAYABLE' ? 'Credit stock purchase' : d.description} · {d.dueDate ? 'Due ' + d.dueDate : 'No due date'}
              </span>
            </span>
            <span className="shrink-0 text-right">
              <span className="block font-semibold tabular-nums">{money(d.outstanding.minor, d.outstanding.currency)}</span>
              <Badge tone={d.status === 'SETTLED' ? 'green' : overdue(d) ? 'red' : 'orange'}>
                {d.status === 'SETTLED' ? 'Fully paid' : overdue(d) ? 'Overdue' : d.outstanding.minor < d.amount.minor ? 'Partially paid' : 'Outstanding'}
              </Badge>
            </span>
          </button>
        ))}
      </Card>
      {view === 'add' && <AddCreditor close={close} />}
      {selected && <Detail debt={selected} close={close} />}
    </section>
  );
}
