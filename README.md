# Star Enterprise
Online supermarket management prototype. Only synthetic fixtures and LocalStorage are present. Anyone can preview owner access. Do not use real records or expose this demo publicly.

Use Node 22.22.1 and npm 10.9.4. Run npm ci then npm run dev and open the loopback address. Run npm run build before npm start. See [testing](docs/TESTING_STRATEGY.md) for checks and [phase evidence](docs/milestones/M00.1.md) for limitations. Future Firebase work requires a compatible CLI and JDK 25+.

The app directory contains the Next.js entry, components/retailos the working prototype, components/ui the design library, hooks shared hooks and lib fixtures and utilities. Read [AGENTS.md](AGENTS.md), [scope](docs/PRODUCT_REQUIREMENTS.md), [architecture](docs/ARCHITECTURE.md), [risks](docs/KNOWN_ISSUES.md) and [agent status](docs/AGENT_TEAM.md) before changes.

## Running checks
Use npm with the checked-in lockfile. Next.js 16.5.3 uses webpack here, React 19.3.1, TypeScript 5.9.3 and Tailwind 3.3.3. The local Inter package avoids a Google Fonts network dependency. Needed for browser testing on a clean workstation, run `npx playwright install chromium` after npm ci. Firebase is not required for prototype checks. No live environment credentials are needed.

| Script | Purpose |
|---|---|
| npm run dev | Loopback development server on port 3000 |
| npm run typecheck | Check TypeScript without emitting JS |
| npm run lint | Run ESLint with Next core web vitals |
| npm run build | Lint and produce a webpack production build |
| npm start | Serve a completed build on loopback |
| npm test | Run Vitest smoke tests |
| npm run test:e2e | Start the built app on port 3311 and run four Chromium viewport scenarios |

## Recovery
If working from the M00.1 bundle, restore into a new directory. Keep the original workspace and evidence intact.

```sh
git clone -b feature/engineering-foundation artifacts/M00.1/foundation.bundle ../Star-foundation-review
git -C ../Star-foundation-review fsck
git -C ../Star-foundation-review show --stat v0.1.0-bolt-baseline
```

The clone's origin points to a local bundle. No hosted origin is configured. The bundle excludes local captures and logs. It contains the project-scoped agent files. Verify trust and named discovery in an authorized session before relying on the profiles. See [design](docs/DESIGN_SYSTEM.md), [business rules](docs/BUSINESS_RULES.md), [security](docs/SECURITY_MODEL.md), [decisions](docs/DECISION_LOG.md) and [roadmap](docs/DEVELOPMENT_ROADMAP.md).

## Foundation remediation
The approved working directory is `/Users/takudzwamumvanga/Desktop/new projects/StarEnterprise`. Preserve the Downloads recovery directory. See [M00.1R](docs/milestones/M00.1R.md) for results and remaining issues. Use `node_modules/.bin/firebase --version` for the pinned CLI. On this Mac, run `export PATH="/opt/homebrew/opt/openjdk@25/bin:$PATH"` in the current shell before using Java.
