import { useEffect, useState } from 'react';
import type { Money, Product } from '@/lib/backend/contracts';
import { Button, Card } from './controls';
import { Failure, Stat } from './fields';
import { businessDay, money } from './money';
import { quantity, useRecords } from './products';
import { useReport } from './report';
import { tillResult } from './till';

type Item = Product & { id: string; unit: string; minimumStockMilli: number };
type Go = (view: 'pos' | 'products' | 'accounts' | 'approvals' | 'creditors' | 'settings') => void;

// The shelf count must equal the costed count once every sale is in the accounts.
function useMismatches(products: Item[] | null | undefined, unposted: boolean) {
  const pools = useRecords<{ id: string; quantityMilli: number }>('productFinancials');
  const [found, setFound] = useState<Item[]>([]);
  useEffect(() => {
    if (!products || !pools) return;
    // The two lists update separately, so wait for them to settle.
    const timer = window.setTimeout(() => {
      if (unposted) return setFound([]);
      const counted = new Map(pools.map((p) => [p.id, p.quantityMilli]));
      setFound(products.filter((p) => counted.get(p.id) !== p.quantityMilli));
    }, 4000);
    return () => window.clearTimeout(timer);
  }, [products, pools, unposted]);
  return found;
}

export default function Overview({ pending, unposted, go }: { pending: number; unposted: boolean; go: Go }) {
  const today = businessDay();
  const { report: r, error, loading, refresh } = useReport(today, today);
  const products = useRecords<Item>('products');
  const accounts = useRecords<{ id: string; accountId?: string; balanceMinor: number; opened: boolean }>('financialAccounts');
  const debts = useRecords<{ id: string; status?: string; outstanding?: Money; dueDate?: string | null }>('creditors');
  const mismatches = useMismatches(products, unposted);
  const active = products?.filter((p) => p.active) ?? [];
  const low = active.filter((p) => p.quantityMilli <= p.minimumStockMilli).sort((a, b) => a.quantityMilli - b.quantityMilli);
  const open = accounts?.filter((a) => a.opened) ?? [];
  const due = debts?.filter((d) => d.status === 'OPEN' && d.dueDate && d.dueDate < today).length ?? 0;
  return (
    <section className="space-y-3 text-xs [overflow-wrap:anywhere]">
      {accounts && open.length < 2 && (
        <Card className="flex flex-wrap items-center justify-between gap-3 border-[#f0d9a8] bg-[#fffaf0] p-4">
          <span>Set the opening balances for both accounts before selling.</span>
          <Button onClick={() => go('accounts')}>Set up accounts</Button>
        </Card>
      )}
      {!!mismatches.length && (
        <Card className="space-y-1 border-[#f0d9a8] bg-[#fffaf0] p-4">
          <p role="alert" className="font-semibold">Stock does not match the sales records. Check recent sales, then open each product and choose Count Stock.</p>
          {mismatches.slice(0, 5).map((p) => <p key={p.id}>{p.name}</p>)}
          {mismatches.length > 5 && <p>And {mismatches.length - 5} more</p>}
        </Card>
      )}
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold">Today, {today}</h2>
        <Button variant="ghost" disabled={loading} onClick={refresh}>Refresh</Button>
      </div>
      <Failure>{error}</Failure>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Revenue" value={r ? money(r.revenueMinor) : '—'} detail={r ? `${r.salesCount} sales` : 'Loading'} />
        <Stat label="Gross profit" value={r ? money(r.grossProfitMinor) : '—'} detail="Revenue less cost of goods" alert={!!r && r.grossProfitMinor < 0} />
        <Stat label="Expenses" value={r ? money(r.expensesMinor) : '—'} detail="Approved today" />
        <Stat label="Net operating profit" value={r ? money(r.netProfitMinor) : '—'} detail={'Gross profit less expenses' + (r?.stockLossMinor || r?.till.differenceMinor ? ', after stock and till differences' : '')} alert={!!r && r.netProfitMinor < 0} />
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        <Card title="Stock needing attention" action={<Button variant="ghost" onClick={() => go('products')}>View products</Button>}>
          {!products ? <p className="p-4">{products === null ? 'Products unavailable.' : 'Loading…'}</p> : !low.length && <p className="p-4">{active.length ? 'All products are above their minimum.' : 'No products yet. Add the first one.'}</p>}
          {low.slice(0, 8).map((p) => (
            <p key={p.id} className="flex justify-between border-b px-4 py-2 last:border-0">
              <span>{p.name}</span>
              <span className={p.quantityMilli ? 'text-[#a45e0a]' : 'text-[#b42318]'}>{p.quantityMilli ? `${quantity(p.quantityMilli)} ${p.unit} left` : 'Out of stock'}</span>
            </p>
          ))}
          {low.length > 8 && <p className="px-4 py-2">And {low.length - 8} more</p>}
        </Card>
        <Card title="Needs a decision">
          <button className="flex w-full justify-between border-b px-4 py-3 text-left" onClick={() => go('approvals')}><span>Requests awaiting approval</span><strong>{pending}</strong></button>
          <button className="flex w-full justify-between border-b px-4 py-3 text-left" onClick={() => go('creditors')}><span>Overdue creditors</span><strong>{due}</strong></button>
          <button className="flex w-full justify-between border-b px-4 py-3 text-left" onClick={() => go('accounts')}><span>Till count today</span><strong>{!r ? '—' : r.till.count ? tillResult(r.till.differenceMinor) : 'Not done'}</strong></button>
          <button className="flex w-full justify-between px-4 py-3 text-left" onClick={() => go('accounts')}><span>Money in both accounts</span><strong>{accounts ? money(open.reduce((n, a) => n + a.balanceMinor, 0)) : '—'}</strong></button>
        </Card>
      </div>
    </section>
  );
}
