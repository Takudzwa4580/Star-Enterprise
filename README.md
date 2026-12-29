# Star Enterprise
Supermarket workspace with point of sale, stock, creditors, accounts, approvals and team. Going live: [deployment](docs/DEPLOYMENT.md). See [architecture](docs/ARCHITECTURE.md) and [sprint](docs/DEVELOPMENT_ROADMAP.md).

Use Node 22, npm and JDK 25. Run `npm ci` and copy `.env.example` to `.env.local`. Start `npm run emulators`. In another terminal run `npm run seed`, then `npm run dev`, and open http://127.0.0.1:3000. Emulator accounts are owner@example.test, worker1@example.test and worker2@example.test with the synthetic password `Demo-only-937!`. Reloading requires a fresh login.

## Checks

```sh
npm run lint && npm run typecheck && npm test
npm run test:emulators            # or name suites: npm run test:emulators -- sales rules
npm run build && npm run test:e2e # with emulators running and freshly seeded
```

## Recovery
If working from the M00.1 bundle, restore into a new directory. Keep the original workspace and evidence intact.

```sh
git clone -b feature/engineering-foundation artifacts/M00.1/foundation.bundle ../Star-foundation-review
git -C ../Star-foundation-review fsck
git -C ../Star-foundation-review show --stat v0.1.0-bolt-baseline
```

The clone's origin points to a local bundle. No hosted origin is configured. The bundle excludes local captures and logs. It contains the project-scoped agent files. Verify trust and named discovery in an authorized session before relying on the profiles. See [design](docs/DESIGN_SYSTEM.md), [business rules](docs/BUSINESS_RULES.md), [security](docs/SECURITY_MODEL.md), [decisions](docs/DECISION_LOG.md) and [roadmap](docs/DEVELOPMENT_ROADMAP.md).
