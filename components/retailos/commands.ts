import { useCallback, useRef, useState } from 'react';
import { AppError, type CommandName } from '@/lib/backend';
import { command as send } from '@/lib/firebase';

export const explain = (failure: unknown) =>
  failure instanceof Error && (failure instanceof AppError || !('code' in failure))
    ? failure.message
    : 'Unable to confirm. Check your connection and retry.';

// Retrying unchanged input reuses its request ID, so an interrupted command
// can never post twice. Changed input gets a new ID.
export function useCommand<T = unknown>(name: CommandName) {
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
        const result = await send<T>(name)({ ...command, requestId: attempt.current.id });
        attempt.current = null;
        return result;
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
