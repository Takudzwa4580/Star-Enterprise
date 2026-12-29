import type { FormEvent } from 'react';
import { Button } from './controls';
import { useCommand } from './commands';
import Dialog from './dialog';
import { accountOptions, currencyOptions, Failure, Input, Select } from './fields';
import { businessDay, parseAmount } from './money';

export default function ExpenseForm({ owner, close }: { owner: boolean; close: (message: string) => void }) {
  const { run, busy, error } = useCommand(owner ? 'recordExpense' : 'submitProductRequest');
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const text = (key: string) => String(data.get(key) ?? '').trim();
    const done = await run(() => {
      const payload = {
        description: text('Description'),
        amountMinor: parseAmount(text('Amount'), 'Amount'),
        currency: text('Currency'),
        accountId: text('Paid from'),
        expenseDate: text('Expense date'),
        notes: text('Notes'),
      };
      if (!payload.description) throw new Error('Enter a description.');
      if (!payload.amountMinor) throw new Error('Enter an amount above zero.');
      return owner ? payload : { type: 'EXPENSE', payload };
    });
    if (done) close(owner ? 'Expense recorded.' : 'Expense submitted for approval.');
  }
  return (
    <Dialog title="Record expense" busy={busy} close={() => close('')}>
      <form onSubmit={submit} className="space-y-4">
        <fieldset disabled={busy} className="grid min-w-0 gap-3 sm:grid-cols-2">
          <Input label="Description" className="sm:col-span-2" placeholder="e.g. Packaging bags" />
          <Input label="Amount" inputMode="decimal" placeholder="0.00" />
          <Select label="Currency" options={currencyOptions} />
          <Select label="Paid from" options={accountOptions} />
          <Input label="Expense date" type="date" defaultValue={businessDay()} max={businessDay()} />
          <Input label="Notes" className="sm:col-span-2" maxLength={500} />
        </fieldset>
        <Failure>{error}</Failure>
        <Button type="submit" disabled={busy}>
          {busy ? 'Saving…' : owner ? 'Record expense' : 'Submit for approval'}
        </Button>
      </form>
    </Dialog>
  );
}
