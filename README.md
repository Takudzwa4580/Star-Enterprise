# Star Enterprise
Supermarket workspace with point of sale, stock, creditors, accounts, approvals and team. Going live: [deployment](docs/DEPLOYMENT.md). See [architecture](docs/ARCHITECTURE.md) and [sprint](docs/DEVELOPMENT_ROADMAP.md).

Use Node 22, npm and JDK 25. Run `npm ci` and `npm --prefix functions ci`. Copy .env.example to .env.local for local use only. Start `npm run emulators` and wait for the API to report that it is listening. In another terminal run `npm run seed`, then `npm run dev`. Open http://127.0.0.1:3000. Emulator accounts are owner@example.test, worker1@example.test and worker2@example.test with synthetic password `Demo-only-937!`. Reload requires fresh login. Seed only a disposable local environment. Emulator reset emails appear in the local Auth emulator output.

With emulators running, run `npm run test:security`, `npm run typecheck`, `npm test`, `npm run build` and `npm run test:e2e`. Browser tests use the built app on 3311. Both integration suites create disposable worker records.

## Owner bootstrap for a future authorized environment
No public bootstrap endpoint. Before pilot, disable end-user signup and deletion at the identity provider, enable email/password and configure approved recovery domains. Verify direct signup denial. With explicit authorization, a trusted operator using temporary restricted Admin credentials verifies the intended project, business and branch and confirms no existing owner. Create a fresh Auth UID for the verified owner email with a random undisclosed password. In one Firestore transaction check the sole owner invariant, create users/{uid} with the UserProfile contract, active true and role owner, and append a server-timestamped audit record. Send a secure reset link to that owner, verify sign-in and revoke bootstrap privileges. Never adopt an existing unverified UID or use emulator fixtures. No production provisioning is authorized.

## Recovery
If working from the M00.1 bundle, restore into a new directory. Keep the original workspace and evidence intact.

```sh
git clone -b feature/engineering-foundation artifacts/M00.1/foundation.bundle ../Star-foundation-review
git -C ../Star-foundation-review fsck
git -C ../Star-foundation-review show --stat v0.1.0-bolt-baseline
```

The clone's origin points to a local bundle. No hosted origin is configured. The bundle excludes local captures and logs. It contains the project-scoped agent files. Verify trust and named discovery in an authorized session before relying on the profiles. See [design](docs/DESIGN_SYSTEM.md), [business rules](docs/BUSINESS_RULES.md), [security](docs/SECURITY_MODEL.md), [decisions](docs/DECISION_LOG.md) and [roadmap](docs/DEVELOPMENT_ROADMAP.md).
