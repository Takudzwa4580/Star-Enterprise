# Progress: moving Star Enterprise to Firebase only

Saved 29 December 2026 on `feature/s05-operations`, part-way through the work.

**This commit does not build.** The last working version is `4003edf`, which needs a
separate server. Nothing in the new code has been compiled, linted or tested yet.

## Decision

Firebase Hosting, Authentication and Firestore on the free plan. No Render, no server,
no Cloud Functions, no billing. Keep the existing design. The full design is in
`docs/HANDOFF.md`; where it differs from the code in `lib/backend/`, follow the code.

## Done

- `lib/backend/` written: core, money, finance, products, sales, posting, operations,
  approvals, workers, index. Business commands now run in the browser as Firestore transactions.
- `lib/firebase.ts` rewritten. It exports `auth`, `db` and `command(name)(data)`.
  It no longer exports `functions` or `apiUrl`.
- `contracts.ts` moved to `lib/backend/`, `seed.mjs` to `scripts/`, and
  `scripts/security.mjs` renamed to `scripts/rules.test.mjs`.
- `functions/`, `render.yaml` and `scripts/with-api.sh` removed.
- `firebase-admin` added as a root development dependency.

How sales work now: the cashier's app writes the receipt (`posted: false`) and lowers the
stock. The owner's app later runs `postSales`, which writes costs, balances, the ledger and
`dailySummaries`. Workers never read costs or balances. A sale holds up to 25 products.

## Left

1. **Rules.** `firestore.rules` is still the old version and refuses the new writes. Write the
   new rules, which must check every sale line, price, total and stock decrease. Confirm that a
   25-line sale fits the rule limits.
2. **Indexes.** Add `sales` (businessId, branchId, posted, createdAt) and `dailySummaries`
   (businessId, branchId, date). Remove unused ones.
3. **Screens.** Replace `httpsCallable(functions, X)` with `command(X)` in products,
   notifications, approvals, team, pos, report and commands (`components/retailos/`).
   - Change `@/functions/src/contracts` imports to `@/lib/backend/contracts`.
   - Error codes no longer start with `functions/`; show messages only for `AppError`.
   - Remove the `/health` call in `session.tsx`.
   - Owners' notifications must also query `recipientUid == 'owners'`.
   - Have the owner's workspace run `postSales` when unposted sales appear.
   - Show `waiting` and `needsReview` from reports, and stock that differs from its cost pool.
4. **Scripts and config.** Fix the seed path in `scripts/seed.sh`, and references to `functions/`
   in `package.json`, scripts and config. Remove `NEXT_PUBLIC_API_URL`.
5. **Tests.** Port the emulator, unit and browser tests to the new commands, and add tests that
   forged writes are refused. `tests/browser/approvals.spec.ts` counts calls to an HTTP
   endpoint that no longer exists.
6. **Checks.** Lint, type check, all test suites and `npm run build:hosting`.
7. **Docs.** Update DEPLOYMENT, ARCHITECTURE, SECURITY_MODEL, S05, README, AGENTS and
   DECISION_LOG. Then remove `docs/HANDOFF.md` and this file.
8. **Go live**, after the checks pass: publish rules and indexes, turn email sign-up back on in
   Authentication (adding a worker needs it; it is off now), then publish Hosting.

## Live project now

The website is not published. The live Firestore rules are those from `4003edf`.
Nothing from this commit has been deployed.
