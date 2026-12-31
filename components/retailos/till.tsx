import type { FormEvent } from 'react';
import { Button } from './controls';
import { useCommand } from './commands';
import Dialog from './dialog';
import { Failure, Input } from './fields';
import { money, parseAmount } from './money';

export const tillResult = (differenceMinor: number) =>
  !differenceMinor ? 'Correct' : `${differenceMinor < 0 ? 'Short' : 'Over'} ${money(Math.abs(differenceMinor))}`;

export default function TillForm({ expectedMinor, close }: { expectedMinor: number; close: (message: string) => void }) {
  const { run, busy, error } = useCommand<{ differenceMinor: number }>('countTill');
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const text = (name: string) => String(data.get(name)).trim();
    const done = await run(() => ({
      usdMinor: parseAmount(text('USD cash counted'), 'USD cash counted'),
      zigMinor: parseAmount(text('ZiG cash counted') || '0', 'ZiG cash counted'),
      notes: text('Notes'),
    }));
    if (done) close(`Till count saved. ${tillResult(done.differenceMinor)}.`);
  }
  return (
    <Dialog title="Count Till" busy={busy} close={() => close('')}>
      <p>System shows <strong>{money(expectedMinor)}</strong> in USD Cash.</p>
      <form onSubmit={submit} className="space-y-4">
        <fieldset disabled={busy} className="grid min-w-0 gap-3 sm:grid-cols-2">
          <Input label="USD cash counted" inputMode="decimal" placeholder="Enter 0 if empty" />
          <Input label="ZiG cash counted" inputMode="decimal" placeholder="Leave empty if none" />
          <Input label="Notes" className="min-w-0 sm:col-span-2" maxLength={200} placeholder="Optional" />
        </fieldset>
        <p className="text-[#667069]">
          Count after the last sale of the day, and include any cash float. First record cash you paid out as an expense, and cash you banked as a transfer.
          Missing money is recorded as a loss. ZiG is counted at the current rate. If you make a mistake, count again.
        </p>
        <Failure>{error}</Failure>
        <Button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save till count'}</Button>
      </form>
    </Dialog>
  );
}
