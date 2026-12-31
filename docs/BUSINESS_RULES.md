# Transaction rules
Ordinary checkout needs no approval. Worker proposals for products, added stock and unclassified expenses wait for owner review. Rejection changes no official stock or money. Record expenses using a small POS action. A creditor is a person or business Star Enterprise owes. Repayments reduce debt and the paying account together and cannot exceed outstanding debt.

Basic accounting must reconcile revenue less historical cost of goods with gross profit, then deduct eligible operating expenses once. Preserve losses. Track purchases separately from expenses and preserve weighted-average inventory costs and sale-time snapshots. Never add unlike currencies without an approved rate. The shop is not VAT registered, so no tax is calculated. There are no cashier shifts. Refunds, stock counts and till counts follow the S06 and S07 rules below.

## S04A accounts and purchases

The only payment choices are USD Cash (USD_CASH, physical USD and ZiG) and USD Online (USD_ONLINE, all electronic methods). Provider and currency never create additional accounts. Both balances use USD cents. An owner sets each opening once. Account transfers move USD equivalent with no net income, expense or change in combined balance.

USD and ZiG use integer hundredths. Product costs remain in the catalogue currency under S03 costing. Purchase currency must match the product. Multiply buying minor units by thousandths of units and round half up to original minor units. The owner supplies a positive decimal string in ZiG per USD with up to six fractional digits. Divide original ZiG minor units by this rate using integer intermediates and round half up to USD cents. No implicit rates. Reject zero-value purchases, conversions below half a cent, unsafe integers and insufficient funds. Posting uses the rate at approval or direct purchase, preserving version, configuration time, original amount and equivalent. Later changes have no retrospective effect.

Opening inventory creates no settlement. Paid additions debit exactly one selected account. Credit is a settlement status with explicit creditor ID, name and optional due date, never a payment option. Recognize one obligation with the original currency amount outstanding and USD equivalent at recognition. Neither transaction is an operating expense or immediate COGS. Historical blocked purchases require an explicit owner decision and matching evidence. No repeat stock movement or costing. Older pending proposals missing terms must be rejected and resubmitted.

## S04B checkout and inventory depletion

Owners and workers may sell immediately. One cart contains 1–25 distinct active products, one payment method and one payment currency. Quantities are positive integer thousandths. The authoritative selling price must match the cashier's displayed amount and currency. Reject prices or line totals of zero, unavailable stock, changed quotes and unsafe integers.

Round each line to original minor units, half up. Sum by catalogue currency. Preserve native amounts and convert only the foreign subtotal once for each target currency. USD revenue equals the USD subtotal plus the USD equivalent of the ZiG subtotal. A ZiG payment equals the ZiG subtotal plus the converted USD subtotal. The payment must convert back to exactly the USD credit. If currency precision prevents reconciliation, require USD payment. Never reprice historical sales. Cash tendered must cover the amount due. Change uses the payment currency and only the net sale is credited. Online requires cashier confirmation of the exact amount. There is no external provider verification.

Maintain native inventory value and its USD acquisition basis as separate weighted pools. New stock adds its posted rounded cost and recognized USD amount, so successive fractional receipts retain all recognized minor units. Preserve the S03 micro-unit average as historical price evidence. Allocate each pool's carrying value times sold quantity divided by available quantity, half up, with exact integer intermediates. Subtract that cost from the pool. Full depletion consumes the residual, including any prior rounding. Historical USD cost uses acquisition values, never the current sales rate. Gross profit equals USD revenue less historical USD COGS and may be negative.

## S06 refunds and stock counts

Only the owner can refund or count stock. Both add history and never change the original records.

- **Refund.** A sale can be refunded once, for some or all of its items, in the currency paid and at the rate of that sale. A full refund returns exactly what was paid. The chosen account must hold enough. Revenue falls on the day of the refund, not the day of the sale. Items returned to the shelf restore their stock and original cost. Items that are not returned keep their cost as a loss.
- **Stock count.** The count replaces both the shelf quantity and the costed quantity. Missing stock is a loss at its carrying cost and reduces net operating profit. Extra stock found is a gain. Waiting sales are entered first.

## S07 till counts

Only the owner counts the till, once at the end of the day (owner decision, 2026-12-31).

- USD Cash holds USD and ZiG notes at their USD value. The count adds USD to ZiG converted at the current rate, so a rate change since the sale shows as a difference.
- Waiting sales are entered first. The count is refused while any cannot be entered.
- The difference is posted to USD Cash on the day of the count. Missing money lowers net operating profit and extra money raises it.
- Counts are permanent. Counting again corrects a mistake, because each count is compared with the balance the last one left.
