import { useState } from 'react';
import { collection, getDocsFromServer, orderBy, query, Timestamp, where } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { Button, Card, FieldLabel } from './controls';
import { Failure } from './fields';
import { businessDay } from './money';

// Current state in full, plus one month of history, so a copy never uses up the free daily reads.
const current = ['products', 'productFinancials', 'financialAccounts', 'creditors', 'users'];
const history = [
  'sales', 'refunds', 'stockAdjustments', 'tillCounts', 'stockPurchases', 'creditorRepayments', 'financialTransactions',
];
const plain = (_: string, value: unknown) => {
  const v = value as { seconds?: number; nanoseconds?: number } | null;
  return v && typeof v === 'object' && typeof v.seconds === 'number' && typeof v.nanoseconds === 'number'
    ? new Timestamp(v.seconds, v.nanoseconds).toDate().toISOString()
    : value;
};
export default function Records() {
  const [month, setMonth] = useState(businessDay().slice(0, 7));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  async function download() {
    setBusy(true);
    setMessage('');
    setError('');
    try {
      const [year, number] = month.split('-').map(Number);
      const next = new Date(Date.UTC(year, number, 1)).toISOString().slice(0, 10);
      // Months follow the Harare calendar (UTC+2).
      const at = (day: string) => Timestamp.fromMillis(Date.parse(day) - 2 * 3600_000);
      const load = async (name: string, field?: string, from?: unknown, to?: unknown) => {
        const rows = await getDocsFromServer(
          query(
            collection(db, name),
            where('businessId', '==', 'star'),
            where('branchId', '==', 'main'),
            ...(field ? [where(field, '>=', from), where(field, '<', to), orderBy(field)] : []),
          ),
        );
        return [name, rows.docs.map((d) => ({ ...d.data(), id: d.id }))] as const;
      };
      const first = month + '-01';
      const parts = await Promise.all([
        ...current.map((name) => load(name)),
        ...history.map((name) => load(name, 'createdAt', at(first), at(next))),
        load('expenses', 'expenseDate', first, next),
        load('dailySummaries', 'date', first, next),
      ]);
      const file = JSON.stringify({ business: 'Star Enterprise', month, savedAt: new Date().toISOString(), ...Object.fromEntries(parts) }, plain, 2);
      const url = URL.createObjectURL(new Blob([file], { type: 'application/json' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `star-enterprise-records-${month}.json`;
      link.click();
      URL.revokeObjectURL(url);
      setMessage(`Saved ${parts.reduce((n, [, rows]) => n + rows.length, 0)} records.`);
    } catch {
      setError('Unable to download the records. Check your connection and retry.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card title="Copy of your records">
      <div className="space-y-3 p-4">
        <p>
          There is no automatic backup. Download each month and keep the file somewhere safe and private: it holds costs, balances and staff details.
        </p>
        <label className="block max-w-xs">
          <FieldLabel>Month</FieldLabel>
          <input type="month" className="field" value={month} max={businessDay().slice(0, 7)} onChange={(e) => e.target.value && setMonth(e.target.value)} />
        </label>
        {message && <p role="status" className="text-[#174A24]">{message}</p>}
        <Failure>{error}</Failure>
        <Button disabled={busy} onClick={download}>{busy ? 'Preparing…' : 'Download records'}</Button>
      </div>
    </Card>
  );
}
