# Project memory

## Product intent & audience

- RetailOS: a frontend-only prototype of a supermarket management system for Zimbabwe, aimed at stakeholder demonstrations and design approval — not a production system.
- Stack context differs from original note: implemented on a Next.js (App Router) + Tailwind + shadcn/ui + Lucide React foundation rather than Vite; no backend or real database — centralized mock state persisted in LocalStorage, with a Settings "reset demo data" option.
- Intended users (roles surfaced via mock role-switcher, clearly labeled as frontend demo, not production security): cashier, stock clerk, accountant, manager, business owner. Role filters visible modules and hides buying prices/profits from cashiers; stock clerks see products/inventory/purchases/suppliers; accountants see accounts/expenses/sales/reports; owners see all.
- Modules delivered: Dashboard, POS, Products, Inventory, Purchases, Suppliers, Sales, Customers, Accounts, Expenses, Reports, Team, Settings, plus mock auth screens (login, forgot/reset password, accept invitation) in a white + forest-green aesthetic. No public registration, no multi-tenancy, no real payment processing.

## Brand personality & voice

- Premium, operational, information-dense commercial tool — feels like real supermarket software, not a marketing site or generic admin template.
- Serious, precise tone; no emojis in UI, no Lorem Ipsum — realistic Zimbabwean supermarket content (e.g., Mazoe, Dairibord, roller meal; USD and ZiG currency).

## Visual design & UX direction

- White + forest-green aesthetic; compact layouts, minimal rounded corners, no heavy shadows/glassmorphism/strong gradients; consistent card sizes, typography, and spacing.
- Desktop-first (1440/1280/1024) with two-column tablet (768) and mobile (390) adaptations: sidebar collapses to drawer, KPI cards restack, tables scroll horizontally or become compact cards, no horizontal overflow.
- Shared component library: metric + gradient metric cards, page headers, data tables, search inputs, filter toolbars, status indicators, product/currency selectors, date-range pickers, financial displays, form sections, confirmation dialogs, detail drawers, activity feeds, stock alerts, receipt previews, charts, skeletons, empty/error states, pagination.
- Accessibility: labeled inputs, keyboard navigation, visible focus states, adequate touch targets.
- POS optimized for desktop/touch tablets with a simplified mobile layout.

## Decisions, constraints & rationale

- Calculation utilities use decimal-safe arithmetic: net revenue excludes collected tax; COGS uses unit cost recorded at sale time; weighted-average unit cost for inventory value; supplier balances = invoices − payments − credits. Historical buying/selling prices saved per sale so later price edits don't distort past profits; inventory purchases are not expensed immediately.
- Multi-currency: USD + ZiG with admin-defined mock exchange rates; historical sales preserve the exchange rate used at transaction time.
- Connected demo workflow works end-to-end: product creation → purchase → goods received → inventory/avg-cost update → shift open → POS sale → inventory reduction → transaction record → account balances → revenue/COGS/gross-profit recalc → dashboard updates → expense recording → net operating profit → returns reversing financial and inventory effects.
- Mock dataset seeded to match spec: 50+ products across 10 categories, 8 suppliers, 8 employees, 3 POS terminals, 100 sales, 20 purchases, 15 expenses, stock movements, batches/expiry, mixed stock states (normal/low/out/approaching expiry).
- Settings shows a single active branch only; no branch switcher or multi-branch workflow yet.
- Auth is mock/demo only — no real credentials or external auth; no secrets stored in the project. Keep any future auth wiring references free of tokens/passwords.
- Build verification (typecheck + production build) is part of the done criteria; a shared icon type mismatch was previously fixed.

## Open questions & assumptions

- Advanced interactions remain shallow: detailed refunds, supplier payment dialogs, shift closing, and printable receipt previews need deeper coverage.
- Whether to add multi-branch management, a real backend/auth, or payment integrations is deferred until after design approval.
- Exchange rates are hardcoded mock values; source of truth for live rates is unresolved.
- Role-switcher behavior as a preview tool may need refinement based on reviewer feedback.