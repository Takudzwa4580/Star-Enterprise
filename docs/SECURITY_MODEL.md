# Access model
S02 uses Firebase identities and server-confirmed profiles. Use only synthetic records on loopback. The table describes target capabilities, including modules still unavailable.

| Capability | Business Owner | Worker |
|---|---|---|
| Checkout | Yes | Yes |
| Product availability and selling price | Yes | Yes |
| Product, stock or expense changes | Direct or review | Submit only |
| Requests | All | Own only |
| Accounts, revenues, historical costs, valuations, profit and creditors | Yes | Deny |
| Team and configuration | Yes | Deny |

Target default-deny Rules and authenticated function checks for active identities. Never rely on hidden fields. Separate sensitive documents because Firestore reads return entire documents. Test anonymous, suspended, peer-worker and direct SDK read/write attempts, including queries. Revalidate privileges even for Admin SDK operations. Keep secrets out of client bundles and logs. Record actor, time and idempotency evidence. Specific claim and audit designs remain provisional.
