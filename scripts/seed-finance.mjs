// Fixed loopback URLs and demo-only identities. Never initialize live balances.
import assert from 'node:assert/strict';
const login = await fetch(
  'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-only',
  {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'owner@example.test',
      password: 'Demo-only-937!',
      returnSecureToken: true,
    }),
  },
);
assert.ok(login.ok, 'Auth emulator sign-in failed');
const { idToken } = await login.json();
for (const data of [
  { action: 'initialize', requestId: 'seed-accounts' },
  ...['USD_CASH', 'USD_ONLINE'].map((accountId) => ({
    action: 'open',
    accountId,
    usdMinor: 100000,
    requestId: 'seed-' + accountId,
  })),
]) {
  const result = await fetch('http://127.0.0.1:5001/demo-star-enterprise/us-central1/manageFinance', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + idToken, 'Content-Type': 'application/json' },
    body: JSON.stringify({ data }),
  });
  assert.ok(result.ok, 'Synthetic finance setup failed: ' + data.action + ' ' + result.status);
}
