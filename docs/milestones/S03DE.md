# S03D and S03E approval workflow and integration

Based on a6bee44 on feature/s03-products-approvals. The workspace preview now opens live owner reviews. The sidebar pending count and three status filters share the scoped request feed. Employee names and product descriptions resolve from current profiles and catalogue entries. Server timestamps identify submission and review. Owner-only approvalDetails supplies unit cost and private review notes. Rejection requires a worker-visible reason. All review writes use reviewApproval.

Both roles have a recipient-scoped notification bell. Opening a notification selects the review for an owner or highlights the worker's own Products request. Reading is explicit. Mark all calls markNotificationRead once per unread notification in the current snapshot. Partial success is possible and retrying processes remaining unread items. There is no bulk privileged write. Synthetic FIXTURE rows without request links are excluded.

## Local reproduction

Use the public demo values in .env.example when building. Run the following at the repository root with Java available. Each emulator invocation starts with fresh synthetic data. The two-user test expects the seeded pending count, no previous decisions and an unused CIN-S03 SKU.

```sh
npm --prefix functions run build
npm --prefix functions run typecheck
npm run typecheck
npm test
npm run lint
npm run build
node_modules/.bin/firebase emulators:exec --project demo-star-enterprise --only auth,firestore,functions 'npm run seed && node --test scripts/approvals.test.mjs && node --test scripts/products.test.mjs && npm run test:security'
node_modules/.bin/firebase emulators:exec --project demo-star-enterprise --only auth,firestore,functions 'npm run seed && npm run test:e2e'
```

## Review and boundaries

Independent QA, Security and Finance reviewers examined code or execution logs. The lead ran the tests. QA requested explicit duplicate POST counts, pending badge transitions, rejected detail checks, mobile notification width and private note payload assertions. These checks were added. Security confirmed recipient and submitter isolation and owner-only notes. Finance reviewed transaction and settlement semantics. No backend contract, Rules or accounting changes.

S04 retains account settlement and creditor mapping. A stock approval records inventory and blocked settlement evidence. New product quantity creates opening inventory. An approval never establishes completed payment. Existing dependency findings remain deployment gates. No new dependency audit, production operations, pixel baseline comparison or manual keyboard review.

## Final result

All commands above exited 0. Functions and production builds, both TypeScript checks, ESLint and 3 Vitest tests passed. Fresh emulator runs passed 15 approval and 6 product tests plus all security groups. All 9 Chromium tests passed in 34.2 seconds after the QA additions. Separate owner and worker contexts observed two opening units, four after approval and unchanged history and USD 16.00 valuation after rejection. Backend snapshots independently checked rejection against all official collections. A double click sent one review POST. Read state survived reauthentication. Browser coverage included desktop, 375px and 390px approval workflows and authentication checks at 390, 768, 1024 and 1440px.

Ignored logs are under artifacts/S03E in build.log, final-regression.log and browser.log. The staged scan found only the synthetic emulator test password. S03 passes local acceptance for the tested scope. Deployment gates remain open.
