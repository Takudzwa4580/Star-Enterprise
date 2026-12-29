import { useEffect, useRef, useState, type FormEvent } from 'react';
import { UserPlus } from 'lucide-react';
import { sendPasswordResetEmail } from 'firebase/auth';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import type { UserProfile } from '@/functions/src/contracts';
import { auth, db, functions } from '@/lib/firebase';
import { Badge, Button, Card, FieldLabel, SearchBox } from './controls';

const manageWorker = httpsCallable(functions, 'manageWorker');

type Editor = { kind: 'create' } | { kind: 'edit'; worker: UserProfile };

export default function Team() {
  const [members, setMembers] = useState<UserProfile[]>();
  const [search, setSearch] = useState('');
  const [editor, setEditor] = useState<Editor>();
  const pendingCreate = useRef<{ fingerprint: string; requestId: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  useEffect(() => {
    const team = query(
      collection(db, 'users'),
      where('businessId', '==', 'star'),
      where('branchId', '==', 'main'),
    );
    return onSnapshot(
      team,
      { includeMetadataChanges: true },
      (snapshot) => {
        if (snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites) return setMembers(undefined);
        setMembers(
          snapshot.docs
            .map((item) => item.data() as UserProfile)
            .sort((a, b) => a.name.localeCompare(b.name)),
        );
      },
      () => {
        setMembers([]);
        setError('Unable to read team records. Check your access.');
      },
    );
  }, []);

  function open(next?: Editor) {
    setError('');
    setMessage('');
    setEditor(next);
  }

  async function perform(task: () => Promise<void>) {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await task();
    } catch (failure) {
      const code = failure instanceof Error && 'code' in failure ? failure.code : '';
      setError(
        code === 'functions/already-exists'
          ? 'This email is already registered.'
          : code === 'functions/invalid-argument'
            ? 'Check the worker details and try again.'
            : 'Unable to confirm this action. Check the team list and your connection.',
      );
    } finally {
      setBusy(false);
    }
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const profile = {
      name: String(data.get('name')).trim(),
      phone: String(data.get('phone')).trim(),
      requestId: crypto.randomUUID(),
    };
    void perform(async () => {
      if (editor?.kind === 'edit') {
        await manageWorker({ ...profile, action: 'update', uid: editor.worker.uid });
        setMessage('Worker details saved.');
      } else {
        const email = String(data.get('email')).trim();
        const fingerprint = JSON.stringify([profile.name, profile.phone, email]);
        if (pendingCreate.current?.fingerprint !== fingerprint) {
          pendingCreate.current = { fingerprint, requestId: profile.requestId };
        }
        await manageWorker({
          ...profile,
          action: 'create',
          email,
          requestId: pendingCreate.current.requestId,
        });
        pendingCreate.current = null;
        setSearch('');
        try {
          await sendPasswordResetEmail(auth, email);
          setMessage('Worker created. A password setup email was requested.');
        } catch {
          setError('Worker created. Use Reset password to resend the setup email.');
        }
      }
      setEditor(undefined);
    });
  }

  const matches = members?.filter((member) =>
    [member.name, member.email, member.phone].join(' ').toLowerCase().includes(search.trim().toLowerCase()),
  );
  const current = editor?.kind === 'edit' ? editor.worker : undefined;

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#edf1eb] p-3">
        <SearchBox
          value={search}
          onChange={setSearch}
          placeholder="Search workers…"
          className="w-full max-w-sm"
        />
        <Button disabled={busy || !!editor} onClick={() => open({ kind: 'create' })}>
          <UserPlus size={15} />
          Add worker
        </Button>
      </div>
      {editor && (
        <form onSubmit={save} className="space-y-4 border-b p-4">
          <h2 className="text-sm font-semibold">{current ? 'Edit worker' : 'New worker'}</h2>
          <div className="grid gap-4 sm:grid-cols-3">
            <label>
              <FieldLabel>Full name</FieldLabel>
              <input className="field" name="name" required maxLength={100} defaultValue={current?.name} />
            </label>
            <label>
              <FieldLabel>Email</FieldLabel>
              <input
                className="field"
                name="email"
                type="email"
                required
                readOnly={!!current}
                defaultValue={current?.email}
              />
            </label>
            <label>
              <FieldLabel>Phone (optional)</FieldLabel>
              <input className="field" name="phone" type="tel" maxLength={32} defaultValue={current?.phone} />
            </label>
          </div>
          {!current && (
            <p className="text-xs text-[#56625a]">
              Check the email address. The worker will use a private email link to set a password.
            </p>
          )}
          <div className="flex gap-2">
            <Button type="submit" disabled={busy}>
              {current ? 'Save changes' : 'Create worker'}
            </Button>
            <Button variant="secondary" disabled={busy} onClick={() => open()}>
              Cancel
            </Button>
          </div>
        </form>
      )}
      {error && (
        <p className="p-3 text-xs text-red-700" role="alert">
          {error}
        </p>
      )}
      {message && (
        <p className="p-3 text-xs text-[#174A24]" role="status">
          {message}
        </p>
      )}
      {!matches?.length ? (
        <p className="p-4 text-xs">{members ? 'No matches' : 'Loading team…'}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-left">
            <thead>
              <tr className="table-head">
                <th>Name</th>
                <th>Phone</th>
                <th>Email</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {matches.map((member) => (
                <tr className="table-row text-[11px] text-[#56625a]" key={member.uid}>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2.5">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#dcefd6] text-[10px] font-bold text-[#315f3d]">
                        {member.name.slice(0, 2).toUpperCase()}
                      </span>
                      <div>
                        <div className="text-xs font-semibold text-[#243027]">{member.name}</div>
                        {member.role === 'owner' ? 'Business Owner' : 'Worker'}
                      </div>
                    </div>
                  </td>
                  <td className="px-2 py-3">{member.phone || '—'}</td>
                  <td className="px-2 py-3">{member.email}</td>
                  <td className="px-2 py-3">
                    <Badge tone={member.active ? 'green' : 'red'}>
                      {member.active ? 'Active' : 'Suspended'}
                    </Badge>
                  </td>
                  <td className="px-2 py-3">
                    {member.role === 'worker' && (
                      <div className="flex flex-wrap gap-1">
                        <Button
                          disabled={busy || !!editor}
                          variant="ghost"
                          onClick={() => open({ kind: 'edit', worker: member })}
                        >
                          Edit
                        </Button>
                        <Button
                          disabled={busy || !!editor}
                          variant={member.active ? 'danger' : 'secondary'}
                          onClick={() =>
                            perform(async () => {
                              await manageWorker({
                                action: 'status',
                                requestId: crypto.randomUUID(),
                                uid: member.uid,
                                active: !member.active,
                              });
                              setMessage(member.active ? 'Worker suspended.' : 'Worker activated.');
                            })
                          }
                        >
                          {member.active ? 'Suspend' : 'Activate'}
                        </Button>
                        <Button
                          disabled={busy || !!editor || !member.active}
                          variant="ghost"
                          onClick={() =>
                            perform(async () => {
                              await sendPasswordResetEmail(auth, member.email);
                              setMessage('Password reset email requested.');
                            })
                          }
                        >
                          Reset password
                        </Button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
