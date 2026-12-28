# Architecture
Today app/page.tsx mounts StarEnterpriseApp. Its single client component controls eight state-selected screens, seed data from lib/mock-data.ts and star-enterprise-demo LocalStorage. No server trust boundary exists.

Approved direction uses Next.js, TypeScript, Tailwind and existing UI components with Firebase Authentication, Firestore, Cloud Functions, Rules and local emulators. The browser submits intent. Trusted functions validate and atomically commit official changes. Separate worker-safe reads from owner financial data. Online operations require confirmation from the server.

Provisional boundaries include presentation, domain calculations, command validation, Firebase adapters and query models. Keep one application. Collection names, document shapes, branch keys, indexes, API contracts, monetary representation, hosting and migration strategy await approval. No fixture is a production opening balance.
