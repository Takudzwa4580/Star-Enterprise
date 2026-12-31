import type { FormEvent } from 'react';
import { Button } from './controls';
import { useCommand } from './commands';
import Dialog from './dialog';
import { Failure, Input } from './fields';
import { parseAmount } from './money';
import { quantity } from './products';

type Item = { id: string; name: string; unit: string; quantityMilli: number };
export default function CountForm({ item, close }: { item: Item; close: (message: string) => void }) {
  const { run, busy, error } = useCommand('countStock');
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const done = await run(() => {
      const reason = String(data.get('Reason')).trim();
      const countedMilli = parseAmount(String(data.get('Counted quantity')), 'Counted quantity', 3);
      if (!reason) throw new Error('Enter a reason.');
      return { productId: item.id, countedMilli, reason };
    });
    if (done) close('Stock count saved.');
  }
  return (
    <Dialog title="Count Stock" busy={busy} close={() => close('')}>
      <p>
        <strong>{item.name}</strong> · System shows {quantity(item.quantityMilli)} {item.unit}
      </p>
      <form onSubmit={submit} className="space-y-4">
        <fieldset disabled={busy} className="grid min-w-0 gap-3 sm:grid-cols-2">
          <Input label="Counted quantity" inputMode="decimal" />
          <Input label="Reason" maxLength={200} placeholder="Damaged, expired, missing…" />
        </fieldset>
        <p className="text-[#667069]">
          Count while nobody is selling this product. Missing stock is recorded as a loss at its cost. For new deliveries, use Add Stock.
        </p>
        <Failure>{error}</Failure>
        <Button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save count'}</Button>
      </form>
    </Dialog>
  );
}
