# Star Enterprise architecture

A static Next.js site on Firebase Hosting talks to Firebase Authentication and Firestore. There is no server.

- `components/retailos/` holds the screens.
- `lib/backend/` holds the business commands. Each runs in the signed-in user's browser as one Firestore transaction. `lib/firebase.ts` exposes them as `command(name)(data)`.
- `firestore.rules` is the security boundary. Command checks give clear messages, but anyone can bypass the app, so the rules must refuse every write that is not legitimate. See [the access model](SECURITY_MODEL.md).

Every document carries `businessId: star` and `branchId: main`. The session stays in memory, and a server-confirmed `users/{uid}` profile decides the role.

## Commands

Owner commands take a `requestId`. An `auditLogs` entry commits together with the effects, so a retry returns the first result and never posts twice. Money is integer minor units, quantities are thousandths, average costs are millionths held as strings, and rounding is half up using exact integers.

## A sale has two steps

Costs and balances are confidential, so a cashier's browser must never read them. That is why a sale is split.

1. **Selling (cashier or owner), `completeSale`.** One transaction creates `sales/{id}` with `posted: false` and lowers each product's `quantityMilli`. The rules check the cashier, time, prices, line totals, running totals, exchange rate, payment and the exact stock decrease. The receipt cannot be edited or deleted.
2. **Posting (owner's app only), `postSales`.** In order of sale time, one transaction per sale credits the account, writes the ledger entry, takes the cost from `productFinancials`, writes `stockMovements` and `saleFinancials`, adds to `dailySummaries/{date}` and sets `posted: true`. It runs when an unposted sale appears, and before anything that depends on balances or average cost.

So `products.quantityMilli` is what is on the shelf, and `productFinancials.quantityMilli` is what has been costed. They are equal once every sale is posted. Overview warns when they are not, and `countStock` sets both to the physical count. Posting also adds each receipt up again and flags one that does not match with `needsReview`.

Sales wait, without being lost, until both opening balances are set.

## Corrections

`lib/backend/corrections.ts` holds `refundSale`, `countStock` and `countTill`, all owner-only. `refunds/{saleId}` shares the sale's ID and is create-only, which is what stops a second refund. `countTill` posts a `TILL_DIFFERENCE` ledger entry so USD Cash equals the counted cash. Reports include `refunds`, `stockAdjustments` and `tillCounts` on the day they happen. `dailySummaries` holds sales before refunds.

## Limits

- A sale holds at most 25 products and USD 1 billion. The rules have a limit on evaluated expressions and no loops, so each product update proves its own step of the receipt's `running` total.
- Reports read one `dailySummaries` document per day instead of every sale.

## Requests

A worker's proposal is split into `approvalRequests` (visible to them) and `approvalDetails` (costs, account and creditor, which only the owner can read). Owners share one notification inbox, `recipientUid: owners`.

The milestone files describe earlier designs that used Cloud Functions or a Node API.
