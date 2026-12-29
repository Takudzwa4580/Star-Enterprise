import { useCallback, useEffect, useState } from 'react';
import { httpsCallable } from 'firebase/functions';
import { functions } from '@/lib/firebase';
import { explain } from './commands';
export type Report = {
  from: string; to: string; salesCount: number; revenueMinor: number; cogsMinor: number;
  grossProfitMinor: number; expensesMinor: number; netProfitMinor: number;
  purchases: { paidMinor: number; creditMinor: number; unresolved: number };
  repaymentsMinor: number; exchangeGainMinor: number;
  daily: { date: string; revenueMinor: number; cogsMinor: number; expensesMinor: number; netProfitMinor: number }[];
  products: { productId: string; name: string; unit: string; quantityMilli: number; usd: number; zig: number }[];
  cashiers: { uid: string; name: string; sales: number; revenueUsdMinor: number }[];
};
const call = httpsCallable<{ from: string; to: string }, Report>(functions, 'getReport');
export function useReport(from: string, to: string) {
  const [state, setState] = useState<{ key: string; report?: Report; error?: string }>();
  const [version, setVersion] = useState(0);
  const key = `${from}:${to}:${version}`;
  useEffect(() => {
    let live = true;
    call({ from, to }).then(
      ({ data }) => live && setState({ key, report: data }),
      (failure) => live && setState({ key, error: explain(failure) }),
    );
    return () => { live = false; };
  }, [from, to, key]);
  const refresh = useCallback(() => setVersion((n) => n + 1), []);
  const current = state?.key === key ? state : undefined;
  return { report: current?.report, error: current?.error, loading: !current, refresh };
}
