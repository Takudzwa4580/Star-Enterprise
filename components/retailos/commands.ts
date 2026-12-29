import { useCallback, useRef, useState } from 'react';
import { httpsCallable } from 'firebase/functions';
import { functions } from '@/lib/firebase';

const shown = ['invalid-argument', 'already-exists', 'failed-precondition'].map((code) => 'functions/' + code);
export const explain = (failure: unknown) =>
  failure instanceof Error && (!('code' in failure) || shown.includes(String(failure.code)))
    ? failure.message
    : 'Unable to confirm. Check your connection and retry.';

// Retrying unchanged input reuses its request ID, so an interrupted command
// can never post twice. Changed input gets a new ID.
export function useCommand<T = unknown>(name: string) {
  const attempt = useRef<{ body: string; id: string } | null>(null);
  const lock = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = useCallback(
    async (data: object | (() => object)): Promise<T | undefined> => {
      if (lock.current) return;
      lock.current = true;
      setBusy(true);
      setError('');
      try {
        const command = typeof data === 'function' ? data() : data;
        const body = JSON.stringify(command);
        if (attempt.current?.body !== body) attempt.current = { body, id: crypto.randomUUID() };
        const result = await httpsCallable(functions, name)({ ...command, requestId: attempt.current.id });
        attempt.current = null;
        return result.data as T;
      } catch (failure) {
        setError(explain(failure));
      } finally {
        lock.current = false;
        setBusy(false);
      }
    },
    [name],
  );
  return { run, busy, error, setError };
}
