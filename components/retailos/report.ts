import { useCallback, useEffect, useState } from 'react';
import { command } from '@/lib/firebase';
import { explain } from './commands';
import type { Report } from '@/lib/backend';
export type { Report };
const call = command<Report>('getReport');
export function useReport(from: string, to: string) {
  const [state, setState] = useState<{ key: string; report?: Report; error?: string }>();
  const [version, setVersion] = useState(0);
  const key = `${from}:${to}:${version}`;
  useEffect(() => {
    let live = true;
    call({ from, to }).then(
      (report) => live && setState({ key, report }),
      (failure) => live && setState({ key, error: explain(failure) }),
    );
    return () => { live = false; };
  }, [from, to, key]);
  const refresh = useCallback(() => setVersion((n) => n + 1), []);
  const current = state?.key === key ? state : undefined;
  return { report: current?.report, error: current?.error, loading: !current, refresh };
}
