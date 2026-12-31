# Access model

`firestore.rules` enforces everything below. Hiding a button is never enough. `scripts/rules.test.mjs` attacks the rules directly.

| Capability | Business Owner | Worker |
|---|---|---|
| Checkout | Yes | Yes |
| Product availability and selling price | Yes | Yes |
| Product, stock or expense changes | Direct or review | Submit only |
| Requests and receipts | All | Own only |
| Accounts, revenue, costs, valuations, profit, creditors, audit | Yes | Deny |
| Refunds, stock counts, till counts and record downloads | Yes | Deny |
| Team and configuration | Yes | Deny |

- Everything is denied unless a rule allows it. Every rule checks an active profile in this business and branch, so suspension takes effect at once.
- A worker can lower stock only by the exact amount on a new receipt in their own name at the current price.
- History (ledger, movements, purchases, expenses, repayments, sale costs, refunds, stock counts, till counts, audit) can be created by an owner and never changed. Nothing can be deleted.
- The app cannot create, promote or edit an owner.
- Registering a login gives no access without a profile created by the owner.

## What the rules cannot stop

- The owner is trusted. An owner with technical skill could write incorrect accounting records directly, though not change existing history.
- A dishonest worker with technical skill could store a receipt without lowering the stock. It appears in the owner's sales, and Overview then warns that the stock does not match.
- Nothing here proves that cash is in the drawer or that an online payment arrived. Count the till and check payments.
