'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { ShoppingBasket } from 'lucide-react';
import {
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
} from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import { auth, db } from '@/lib/firebase';
import type { UserProfile } from '@/lib/backend/contracts';
import { Button, Card, FieldLabel } from './controls';
import Workspace from './workspace';

function Login({ notice }: { notice: string }) {
  const [recover, setRecover] = useState(false);
  const [error, setError] = useState(notice);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const email = String(data.get('email')).trim();
    setBusy(true);
    setError('');
    setSent(false);
    try {
      if (recover) {
        await sendPasswordResetEmail(auth, email);
        setSent(true);
      } else {
        await signInWithEmailAndPassword(auth, email, String(data.get('password')));
      }
    } catch (failure) {
      const code = failure instanceof Error && 'code' in failure ? failure.code : '';
      if (recover && code === 'auth/user-not-found') setSent(true);
      else if (code === 'auth/user-disabled') setError('Account suspended. Contact your business owner.');
      else if (code === 'auth/network-request-failed') setError('Check your connection and try again.');
      else
        setError(
          recover
            ? 'Unable to request a reset. Try again later.'
            : 'Unable to sign in. Check your email and password.',
        );
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="grid min-h-screen place-items-center bg-[#f6f9f4] p-4">
      <Card className="grid w-full max-w-sm overflow-hidden shadow-sm md:max-w-3xl md:grid-cols-2">
        <div className="flex items-center gap-3 px-6 pt-6 sm:px-8 sm:pt-8 md:gap-4 md:border-r md:border-[#e2e9e0] md:bg-[#f3f7f1] md:p-10">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#174A24] text-[#A3E635] md:h-14 md:w-14 md:rounded-2xl">
            <ShoppingBasket className="h-5 w-5 md:h-7 md:w-7" />
          </span>
          <div>
            <div className="text-base font-bold tracking-tight text-[#174A24] md:text-2xl">
              Star <span className="text-[#628e21]">Enterprise</span>
            </div>
            <p className="text-[9px] uppercase tracking-[0.12em] text-[#667069] md:mt-1 md:text-[10px]">Supermarket workspace</p>
          </div>
        </div>
        <div className="p-6 sm:p-8 md:p-10">
          <h1 className="mb-5 text-xl font-semibold tracking-tight">
            {recover ? 'Reset your password' : 'Sign in'}
          </h1>
          <form className="space-y-4" onSubmit={submit}>
            <label className="block">
              <FieldLabel>Email</FieldLabel>
              <input className="field" required type="email" name="email" autoComplete="username" />
            </label>
            {!recover && (
              <label className="block">
                <FieldLabel>Password</FieldLabel>
                <input
                  className="field"
                  required
                  type="password"
                  name="password"
                  autoComplete="current-password"
                />
              </label>
            )}
            {error && (
              <p role="alert" className="text-xs text-red-700">
                {error}
              </p>
            )}
            {sent && (
              <p role="status" className="text-xs text-[#174A24]">
                If this email is registered, check your inbox for a reset link.
              </p>
            )}
            <Button type="submit" disabled={busy} className="w-full py-2.5">
              {busy ? 'Please wait…' : recover ? 'Send reset email' : 'Sign in'}
            </Button>
            <Button
              variant="ghost"
              className="w-full"
              disabled={busy}
              onClick={() => {
                setRecover(!recover);
                setError('');
                setSent(false);
              }}
            >
              {recover ? 'Back to sign in' : 'Forgot password?'}
            </Button>
          </form>
        </div>
      </Card>
    </main>
  );
}

export default function Session() {
  const [profile, setProfile] = useState<UserProfile | null | undefined>();
  const [notice, setNotice] = useState('');
  useEffect(() => {
    let stopProfile: (() => void) | undefined;
    try { window.localStorage.removeItem("star-enterprise-demo"); } catch { /* Storage disabled */ }
    const stopAuth = onAuthStateChanged(auth, (user) => {
      stopProfile?.();
      if (!user) return setProfile(null);
      setProfile(undefined);
      function deny(reason: string) {
        if (auth.currentUser !== user) return;
        setNotice(reason);
        setProfile(undefined);
        void signOut(auth);
      }
      stopProfile = onSnapshot(
        doc(db, 'users', user.uid),
        { includeMetadataChanges: true },
        (snapshot) => {
          if (auth.currentUser !== user) return;
          if (snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites) return setProfile(undefined);
          const record = snapshot.data() as UserProfile | undefined;
          if (
            !record ||
            record.uid !== user.uid ||
            !['owner', 'worker'].includes(record.role) ||
            record.businessId !== 'star' ||
            record.branchId !== 'main'
          ) {
            return deny('No workspace membership. Contact your business owner.');
          }
          if (record.active !== true) return deny('Account suspended. Contact your business owner.');
          setProfile(record);
        },
        () => deny('Access denied. Your account may be suspended. Contact your business owner.'),
      );
    });
    return () => {
      stopAuth();
      stopProfile?.();
    };
  }, []);
  if (profile === undefined)
    return (
      <main className="grid min-h-screen place-items-center text-sm text-[#174A24]" role="status">
        Checking access…
      </main>
    );
  if (!profile) return <Login notice={notice} />;
  return (
    <Workspace
      key={profile.uid + profile.role}
      profile={profile}
      logout={() => {
        setProfile(undefined);
        setNotice('');
        void signOut(auth).finally(() => window.location.reload());
      }}
    />
  );
}
