# Handoff: move to Firebase only

Status: designed, **not implemented**. The code on this branch (4003edf) still needs a Node server. The owner has decided against any server: no Render, no Cloud Functions, no billing. Use Firebase Hosting, Authentication and Firestore on the free plan only. This replaces the server parts of AGENTS.md, DEPLOYMENT.md and ARCHITECTURE.md.

## Design

Port `functions/src/*` to browser modules in `lib/backend/` that use Firestore web transactions. Keep the command names and payloads (`completeSale`, `manageFinance`, ...) so screens and tests keep working, dispatched by one `call(name, data)`. Then delete `functions/`, `render.yaml`, `scripts/with-api.sh` and the `/health` wake-up in `session.tsx`.

Workers must never read buying costs, balances, ledgers or creditors.

**Sales.** A worker's transaction writes only:
- `sales/{requestId}`: immutable, `posted: false`, with an `items` map keyed by product ID, plus lists of line totals per currency.
- Each product's lower `quantityMilli`, with `lastSaleId` naming the sale.

The owner's app then posts each unposted sale in `createdAt` order, in one transaction: account credit, ledger entry, stock movements, weighted-average cost, `saleFinancials`, audit entry, `posted: true`. The existence of `saleFinancials/{saleId}` makes it happen once. Post before showing any report or balance.

**Rules must enforce**
- Product update by a worker: only quantity, `lastSaleId` and `updatedAt` change. The decrease, price and line total match `getAfter(sales/{lastSaleId}).items[productId]`, that sale did not exist before, and stock stays at zero or above.
- Sale create: own uid and name, `request.time`, valid account and currency, total equals the sum of line totals converted at the current rate, cash covers the total. Rules have no loops, so unroll to a fixed cart limit (about 30) and test it against the expression limit of 1000 and the access limits of 10 per operation and 20 per transaction.
- Rules cannot prove every sale line reduced stock. When nothing is unposted, compare `products` with `productFinancials` quantities and show the owner any mismatch.
- Active members may read `exchangeRates/current`. Ledger, audit, movements, purchases, expenses, repayments and `saleFinancials` are create-only and owner-only. No deletes.

**Other points**
- Web transactions cannot run queries. Drop the legacy `resolve` action and the legacy cost recovery in `carryingUsd`; the live database is empty.
- Workers cannot list owners. Address owner notifications to a shared `owners` inbox.
- Workers may create `approvalRequests` and `approvalDetails` together, but never read the details.
- Add worker: create the login through a second Firebase app instance so the owner stays signed in, then the profile, then send the reset email. This needs public sign-up enabled again in Authentication (`client.permissions.disabledUserSignup`, currently true). A login without a profile has no access.
- Reports run in the owner's browser with the logic from `getReport`.

## Verification

Keep every scenario in `scripts/*.test.mjs` and `tests/browser`, except the legacy ones. Tests that said clients cannot write become tests that forged writes fail: wrong price, wrong total, stock change without a sale, reused sale, another cashier's uid, self-promotion to owner, reading costs. Run on emulators, never the live project.

## Live project `star-shops-hub`

Rules from 4003edf are published, 15 indexes were building, email login is on, and the owner profile exists. The website is not published. Deploy new rules together with the website, only after all tests pass and with an authorized login.
