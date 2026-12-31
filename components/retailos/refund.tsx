import { useState, type FormEvent } from 'react';
import { Button } from './controls';
import { useCommand } from './commands';
import Dialog from './dialog';
import { accountOptions, Failure, Input, Select } from './fields';
import { parseAmount } from './money';
import { quantity } from './products';

type Sale = { id: string; receiptNumber: string; paymentMethod: string; lines: { productId: string; name: string; unit: string; quantityMilli: number }[] };
export default function RefundForm({ sale, close }: { sale: Sale; close: (message: string) => void }) {
  const { run, busy, error } = useCommand('refundSale');
  const [amounts, setAmounts] = useState(() => sale.lines.map((l) => quantity(l.quantityMilli)));
  const [shelf, setShelf] = useState(() => sale.lines.map(() => true));
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const done = await run(() => {
      const items = sale.lines
        .map((l, i) => ({ productId: l.productId, quantityMilli: parseAmount(amounts[i] || '0', l.name, 3), restock: shelf[i] }))
        .filter((i) => i.quantityMilli);
      const reason = String(data.get('Reason')).trim();
      if (!items.length) throw new Error('Enter a quantity for at least one item.');
      if (!reason) throw new Error('Enter a reason.');
      return { saleId: sale.id, items, accountId: String(data.get('Paid from')), reason };
    });
    if (done) close('Refund recorded.');
  }
  return (
    <Dialog title={'Refund ' + sale.receiptNumber} busy={busy} close={() => close('')}>
      <p>Enter how much of each item is refunded, or 0 to leave it out. A sale can be refunded only once.</p>
      <form onSubmit={submit} className="space-y-4">
        <fieldset disabled={busy} className="min-w-0 space-y-3">
          {sale.lines.map((l, i) => (
            <div key={l.productId} className="flex flex-wrap items-center gap-3 border-b pb-3">
              <span className="min-w-0 flex-1">
                <strong>{l.name}</strong>
                <span className="block text-[#667069]">Sold {quantity(l.quantityMilli)} {l.unit}</span>
              </span>
              <input
                aria-label={'Refund quantity of ' + l.name}
                className="field !w-20 text-center"
                inputMode="decimal"
                value={amounts[i]}
                onChange={(e) => setAmounts(amounts.map((a, n) => (n === i ? e.target.value : a)))}
              />
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  aria-label={l.name + ' back on the shelf'}
                  checked={shelf[i]}
                  onChange={(e) => setShelf(shelf.map((s, n) => (n === i ? e.target.checked : s)))}
                />
                Back on the shelf
              </label>
            </div>
          ))}
          <div className="grid gap-3 sm:grid-cols-2">
            <Select label="Paid from" options={sale.paymentMethod === 'USD Online' ? [...accountOptions].reverse() : accountOptions} />
            <Input label="Reason" maxLength={200} />
          </div>
        </fieldset>
        <p className="text-[#667069]">Untick “Back on the shelf” for damaged goods. Their cost stays as a loss.</p>
        <Failure>{error}</Failure>
        <Button type="submit" variant="danger" disabled={busy}>{busy ? 'Refunding…' : 'Confirm refund'}</Button>
      </form>
    </Dialog>
  );
}
