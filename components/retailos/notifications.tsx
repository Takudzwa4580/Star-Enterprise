import { useEffect, useRef, useState } from 'react';
import { Bell } from 'lucide-react';
import { collection, query, where, onSnapshot, orderBy, type Timestamp } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { db, functions } from '@/lib/firebase';
import { Button, Badge } from './controls';

type Notice = {
  id: string;
  requestId: string;
  requestType: string;
  type: string;
  createdAt: Timestamp;
  readAt: Timestamp | null;
};
const mark = httpsCallable(functions, 'markNotificationRead');

export default function Notifications({ uid, navigate }: { uid: string; navigate: (id: string) => void }) {
  const [items, setItems] = useState<Notice[] | null>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(
    () =>
      onSnapshot(
        query(
          collection(db, 'notifications'),
          where('businessId', '==', 'star'),
          where('branchId', '==', 'main'),
          where('recipientUid', '==', uid),
          orderBy('createdAt', 'desc'),
        ),
        { includeMetadataChanges: true },
        (s) =>
          setItems(
            s.metadata.fromCache
              ? undefined
              : s.docs.map((d) => ({ ...d.data(), id: d.id }) as Notice).filter((n) => n.requestId),
          ),
        () => setItems(null),
      ),
    [uid],
  );
  const unread = items?.filter((n) => !n.readAt) ?? [];
  async function read(list: Notice[]) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      for (const n of list) await mark({ notificationId: n.id });
    } catch {
      setError('Unable to update all selected notifications. Retry unread items.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button
        aria-label={'Notifications, ' + unread.length + ' unread'}
        className="relative p-2 text-[#174A24]"
        onClick={() => dialog.current?.showModal()}
      >
        <Bell size={18} />
        {!!unread.length && (
          <span className="absolute -right-1 top-0 rounded-full bg-[#174A24] px-1 text-[10px] text-white">
            {unread.length}
          </span>
        )}
      </button>
      <dialog
        ref={dialog}
        aria-label="Notifications"
        className="m-auto max-h-[85dvh] w-[min(420px,94vw)] rounded-xl p-4 text-xs backdrop:bg-black/30"
      >
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">Notifications</h2>
          <Button variant="ghost" onClick={() => dialog.current?.close()}>
            Close
          </Button>
        </div>
        {!!unread.length && (
          <Button disabled={busy} variant="secondary" onClick={() => read(unread)}>
            Mark all as read
          </Button>
        )}
        {error && <p role="alert">{error}</p>}
        {items === null
          ? 'Notifications unavailable.'
          : !items
            ? 'Loading…'
            : !items.length
              ? 'No notifications yet.'
              : items.map((n) => (
                  <article key={n.id} className="mt-3 space-y-2 border-t pt-3">
                    <button
                      className="block text-left font-semibold text-[#174A24]"
                      onClick={() => {
                        dialog.current?.close();
                        navigate(n.requestId);
                      }}
                    >
                      {n.requestType === 'NEW_PRODUCT'
                        ? 'New product'
                        : n.requestType === 'EXPENSE'
                          ? 'Expense'
                          : 'Stock addition'} ·{' '}
                      {n.type === 'REQUEST_SUBMITTED'
                        ? 'Submitted'
                        : n.type === 'REQUEST_APPROVED'
                          ? 'Approved'
                          : 'Rejected'}
                      <span className="block font-normal text-[#56625a]">
                        {n.createdAt.toDate().toLocaleString()}
                      </span>
                    </button>
                    <Badge tone={n.readAt ? 'neutral' : 'green'}>{n.readAt ? 'Read' : 'Unread'}</Badge>
                    {!n.readAt && (
                      <Button disabled={busy} variant="ghost" onClick={() => read([n])}>
                        Mark as read
                      </Button>
                    )}
                  </article>
                ))}
      </dialog>
    </>
  );
}
