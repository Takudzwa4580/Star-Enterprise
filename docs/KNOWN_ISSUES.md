# Open prototype issues from M00.0
All rows remain open. Locations are baseline lines of components/retailos/retailos-app.tsx unless marked D for lib/mock-data.ts. Reproduce only with isolated synthetic fixtures. Milestones are proposed.

| ID | Severity | Module and source | Reproduce | Current | Expected | Target | Verify |
|---|---|---|---|---|---|---|---|
| SE01 | Critical | Role 113,138 | Select owner as worker | Owner screens open | Trusted role only | M01 | Role tamper test |
| SE02 | Critical | Storage 123–124 | Inspect worker demo storage | All costs and accounts present | No confidential records | M01 | SDK, payload and cache denials |
| SE03 | Critical | Auth 117 | Open fresh browser | Starts as owner | Require authentication | M01 | Anonymous and suspended tests |
| SE04 | Critical | Persistence 123–124 | Sell on one device and check another | Divergent stock | Shared confirmed data | M00.3–04 | Two browser contexts |
| SE05 | Critical | Commands 127–136 | Trace checkout to setters | Client authoritative | Server checks intent | M04 | Reject forged totals |
| SE06 | Critical | POS 132 | Sell final unit twice from stale snapshots | Negative stock | Reject second sale | M04 | Concurrent checkout test |
| SE07 | High | Held cart 97 | Hold last unit, sell it, resume | Old quantity accepted | Revalidate stock | M04 | Browser conflict test |
| SE08 | Critical | Payment 132 | Pay via EcoCash | Cash credited | Correct settlement account | M04 | Each tender reconciliation |
| SE09 | Critical | FX 97,132 | Select ZiG cash | Same number relabelled | Convert with recorded rate | M04 | FX fixture and snapshot |
| SE10 | Critical | Accounts 106 | Sell two units of one SKU | COGS uses ID count times 1.40 | Quantity times saved cost | M06 | Multi-unit fixture |
| SE11 | High | Profit 69,106 | Compare same completed sales | Different cost methods | One consistent result | M06 | Cross-screen totals |
| SE12 | High | Profit 71,106 | Set expenses above revenue | Zero floor | Display loss | M06 | Negative result test |
| SE13 | High | Overview 73,106 | Change sales and purchases | Static revenue and expenditure | Actual period totals | M07 | Date-range reconciliation |
| SE14 | Critical | Sale D20–32,132 | Receive stock at new price after sale | Prior cost absent, profit shifts | Immutable snapshots | M04 | Compare history before and after |
| SE15 | Critical | Creditors 104,136 | Pay 15 on debt 10 | Debit 15, settle 10 | Reject excess atomically | M05 | Assert unchanged ledger |
| SE16 | High | Approval 128–134 | Replay request with stale state | No durable replay guard | One effect | M03 | Concurrent duplicate test |
| SE17 | High | Purchases 84,127 | Receive with notes and dates | Quantity only plus cost | Complete purchase evidence | M02 | Retrieve purchase and movement |
| SE18 | High | Inventory 92 | Inspect details after receipt | Computed fake activity | Recorded movements | M02 | Compare history with events |
| SE19 | Medium | Receipt 97,132 | Complete checkout | Reference only | Approved receipt output | M04 | Verify lines and total |
| SE20 | Medium | Shift 97 | Open POS without shift | Always open | Accurate status subject to policy | M04 | Verify approved lifecycle |
| SE21 | High | Team 109 | Search or click Add | No effect | Owner-managed accounts | M01 | Provision and suspend worker |
| SE22 | Medium | Settings 110 | Change currency then reload | Save flag only | Persist validated values | M07 | Reload and deny worker |
| SE23 | Medium | Alerts 113,138 | Click bell | No panel or read state | Personal alerts | M03 | Two-worker isolation |
| SE24 | High | Reports 106–107 | Click print or export | Static cards | Actual integrated reports | M06 | Compare period output |
| SE25 | High | Validation 80,84,95,104 | Submit negative values | Truthiness guards only | Trusted validation and automated coverage | M02–08 | Invalid-value suite |
| SE26 | High | Expenses 95,131 | Use mismatched account currency | Raw deduction | Currency-safe posting once | M04 | Ledger reconciliation |
| SE27 | Medium | Products 83,90,92 | Add stock from second item | First preselected, pagination and edit inert | Correct item and controls | M02 | Browser interaction test |
| SE28 | High | Creditor 102–104 | Search and inspect overdue | No filter, literal date | Real filtering and due date | M05 | Clock-driven test |
| SE29 | High | Approval 99,133 | Enter approval note on new stock | Note ignored, seed lookup | Preserve actor and note | M03 | Review new SKU |
| SE30 | Medium | Navigation 59,97,112–114 | Try Scan, Exit, Help, logout, barcode overlay and modal Escape | Inert or incomplete | Functional accessible actions | M08 | Keyboard and browser tests |
| SE31 | High | POS 97 | Inspect inclusive tax breakdown | Fixed 15% of total | Approved tax treatment | M04 | Approved tax fixtures |

M00.1R leaves all 31 issues open. The [verification results](milestones/M00.1R.md) are tracked separately. Unit smoke checks cannot establish financial accuracy or access control.
