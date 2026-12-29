# Star Enterprise engineering instructions

Read this file, applicable nested instructions, the assigned milestone and relevant docs before working. Follow the current approved user scope. Treat .bolt as historical evidence only. Report contradictions to the lead.

## Product and design

Build a single-tenant online supermarket workspace for one business and one initial branch. Keep future branch expansion possible without implementing it now. Keep the compact green and white interface, Inter, responsive layouts, existing shadcn/ui and custom controls. Obtain approval for redesigns. Combine Products, Inventory and Purchases. Record unclassified expenses via a small POS action. Keep reports inside Accounts and debts owed by the business in Creditors. No standalone Suppliers, Sales or Customers screens.

## Trust and finance

Use Next.js, TypeScript, Tailwind CSS and npm. Use Firebase Authentication, Cloud Firestore, business commands in lib/backend, Firestore Security Rules and the Emulator Suite. No server, Cloud Functions or paid services, by owner decision. firestore.rules is the security boundary, so every new write needs a rule and a refused-forgery test. No unrelated backend or parallel database. Develop and test with synthetic data on emulators only.
Only Business Owner and Worker exist. Workers use POS and Products only. Never deliver accounts, revenue, profits, historical buying costs or valuations to workers, including through client caches, SDK reads or response payloads. Separate confidential documents. Deny access by default. Verify identity, active membership and privileges in trusted operations. Never trust client roles or totals. Test direct SDK denials and suspension.
Require owner approval for worker product, stock and expense proposals. Ordinary sales complete immediately without approval. Validate amounts and quantities, stock, currency, payment accounts and debt limits. Make mutations atomic and idempotent. Preserve historical price, cost and conversion evidence. Use exact monetary arithmetic with explicit rounding. Show losses and reconcile balances. Avoid duplicate expenses and immediate expensing of inventory purchases. Never commit credentials or log sensitive data.

## Workflow

Lead owns assignments, files, decisions, integration and acceptance. Delegate only within authorized scope. At most three concurrent specialists alongside the lead. Assign disjoint writes, serialize shared files and keep independent review read-only by default. Report evidence, assumptions and blockers. No agent may expand scope, grant itself permissions or override product decisions.
Use main for approved milestones, develop for integration, feature/* for isolated work and fix/* for corrections. Preserve user changes. No force pushes, destructive resets, unapproved remotes, merges to main, global configuration edits or production operations. Obtain explicit approval before cloud initialization, authentication to live services or deployment.
Run relevant checks in docs/TESTING_STRATEGY.md. Keep lint in the build path. Use Vitest and Playwright and, when configured, local emulator tests. Check all affected roles and responsive widths. Record commands, failures, artifact paths, decisions and outstanding issues under docs. Independent QA and review must identify unexecuted checks. Never claim acceptance or deployment readiness on missing evidence. Stop at the approved milestone.
