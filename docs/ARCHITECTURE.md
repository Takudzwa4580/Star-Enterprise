# Star Enterprise architecture
Next renders an authentication boundary and one role-specific shell. Auth stays in memory. Firestore listeners wait for server-confirmed membership and Team records. Team, Products, Approvals and recipient notifications are operational. No mock financial data enters the signed-in application.

Single scope is businessId star and branchId main. Top-level documents carry both fields. Rules deny all browser writes. Users read their own profile for suspension status. Active members read products. Workers read sales via actorUid and approvalRequests via submittedByUid. Notifications are private to recipientUid for both roles. See [S03B](milestones/S03B.md) for current product writers and review transactions. Proposals retain submitted input only. Keep historical costs and owner review details outside those documents. Owners also read scoped users and private collections. All other access defaults to denied.

Identity writers are trusted Admin bootstrap, local seed and manageWorker. Auth cannot join Firestore transactions. A server-only workerProvisioning reservation assigns a random UID per owner/request. Retry the same request after interruption. A matching profile and immutable auditLogs entry commit together after a second membership check. Orphan Auth identities have no access. Status commits before Auth synchronization so suspension immediately blocks data and commands even with a cached token.

## S04A financial boundary

The owner-only manageFinance callable accepts an action and requestId. Commands use a scoped, authenticated audit record for replay. Initialization creates only financialAccounts/USD_CASH and financialAccounts/USD_ONLINE for star/main. Each begins unopened at zero. Opening posts a single immutable credit, including an explicit zero opening. Transfers post two opposite financialTransactions with the same audit reference. Immutable entries are created inside the transaction that updates balances. Only POSTED rows participate in reconciliation. Sum credits minus debits including the opening entry once.

manageProduct and reviewApproval share postStock and settle. The server derives purchase amounts and reads rate, stock and account documents in the transaction. No client balance, cost total or FX override has authority. Account selections, creditor identity, proposed buying prices and owner notes are stored separately in approvalDetails. Browser clients have no authoritative writes. Existing owner-only Rules cover all financial collections.

exchangeRates/current points to the active version by storing its snapshot. exchangeRates/{version} retains each configuration. Paid purchases link to a ledger transaction. Credit purchases link to an OPEN creditors obligation with original outstanding money. Legacy blocked rows remain immutable evidence. Check the linked purchase settlementStatus before treating a legacy block as unresolved. See [S04A](milestones/S04A.md) for commands and verification.

[Contracts](../functions/src/contracts.ts) use checked integer minor amounts, thousandths of units and string-encoded millionths of currency per unit. Use exact integer intermediates, round half away from zero at posting and allocate final residual to inventory depletion. Preserve source currency, rational exchange rate and historical cost. Recognize inventory cost on sale, keep repayments separate from expenses and retain losses.

## S04B checkout

An active cashier calls getCheckoutRate when ZiG is involved. This operation returns only zigPerUsd and version. The exchangeRates collection stays owner-only. completeSale validates an operational command, rechecks membership in the transaction, reads the actor-scoped audit entry, catalogue and cost snapshots, any required rate and the selected account, then commits the following together.

- sales holds the scoped cashier receipt. The immutable receipt number uses the full Firestore sale document ID prefixed with SE-. This gives unique, nonsequential numbers without exposing a business-wide counter.
- saleFinancials holds account, ledger and movement references, idempotency reference, native and USD cost evidence, conversion snapshot, revenue, COGS and signed gross profit. The document ID equals the sale ID.
- products and productFinancials decrease together, with a SALE stockMovements document per product. financialTransactions records one POS_SALE credit linked by referenceId through the existing S04A posting helper.
- auditLogs stores the command fingerprint and replay response. A retry requires the same UID, scope, key and normalized command. Active membership is required even on replay.

Existing Rules restrict receipt reads to the active scoped actor or owner. Financial, movement and audit reads remain owner-only. All client writes are denied. See [S04B](milestones/S04B.md).
