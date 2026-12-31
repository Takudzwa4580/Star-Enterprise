import { useEffect, useState, type FormEvent } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { Button, Card } from './controls';
import { useCommand } from './commands';
import { Failure, Input } from './fields';
import Records from './records';

type Business = { businessName: string; address: string; phone: string; receiptFooter: string };
function useDocument<T>(collectionName: string, id: string) {
  const [value, setValue] = useState<T | null>();
  useEffect(() => onSnapshot(doc(db, collectionName, id), (s) => setValue((s.data() as T) ?? null), () => setValue(null)), [collectionName, id]);
  return value;
}
export default function Settings() {
  const business = useDocument<Business>('settings', 'business');
  const rates = useRates();
  const save = useCommand('updateSettings');
  const setRate = useCommand('manageFinance');
  const [message, setMessage] = useState('');
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const text = (key: string) => String(data.get(key) ?? '').trim();
    setMessage('');
    const done = await save.run(() => {
      if (!text('Business name')) throw new Error('Enter the business name.');
      return { businessName: text('Business name'), address: text('Address'), phone: text('Phone'), receiptFooter: text('Receipt message') };
    });
    if (done) setMessage('Business details saved.');
  }
  async function rate(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const zigPerUsd = String(new FormData(form).get('ZiG for 1 USD')).trim();
    setMessage('');
    if (await setRate.run({ action: 'setRate', zigPerUsd })) {
      form.reset();
      setMessage('Exchange rate updated.');
    }
  }
  if (business === undefined) return <p>Loading settings…</p>;
  return (
    <section className="max-w-3xl space-y-4 text-xs">
      {message && <p role="status" className="text-[#174A24]">{message}</p>}
      <Card title="Business details">
        <form onSubmit={submit} className="space-y-3 p-4">
          <p>These appear at the top and bottom of printed receipts.</p>
          <fieldset disabled={save.busy} className="grid min-w-0 gap-3 sm:grid-cols-2">
            <Input label="Business name" defaultValue={business?.businessName ?? 'Star Enterprise'} />
            <Input label="Phone" maxLength={32} defaultValue={business?.phone} />
            <Input label="Address" maxLength={200} defaultValue={business?.address} />
            <Input label="Receipt message" maxLength={200} defaultValue={business?.receiptFooter} />
          </fieldset>
          <Failure>{save.error}</Failure>
          <Button type="submit" disabled={save.busy}>{save.busy ? 'Saving…' : 'Save details'}</Button>
        </form>
      </Card>
      <Card title="Exchange rate">
        <form onSubmit={rate} className="space-y-3 p-4">
          <p>
            {rates ? <>Current rate: <strong>1 USD = {rates.zigPerUsd} ZiG</strong></> : 'No rate set. ZiG sales are unavailable until you set one.'}
          </p>
          <Input label="ZiG for 1 USD" inputMode="decimal" className="block max-w-xs" />
          <p className="text-[#667069]">Applies to new transactions only. Past sales keep their original rate.</p>
          <Failure>{setRate.error}</Failure>
          <Button type="submit" disabled={setRate.busy}>{setRate.busy ? 'Saving…' : 'Update rate'}</Button>
        </form>
      </Card>
      <Records />
    </section>
  );
}
const useRates = () => useDocument<{ zigPerUsd: string }>('exchangeRates', 'current');
