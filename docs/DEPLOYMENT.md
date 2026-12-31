# Going live

Project `star-shops-hub` runs on Firebase's free plan. There is no server, no Cloud Functions and no billing.

| Part | Runs on |
|---|---|
| Website | Firebase Hosting, https://star-shops-hub.web.app |
| Login | Firebase Authentication, email and password |
| Database and access control | Cloud Firestore (africa-south1) and `firestore.rules` |

## Publish an update

1. Pass every check: `npm run lint`, `npm run typecheck`, `npm test`, `npm run test:emulators`, then `npm run build` and the browser tests.
2. Put the values below in `.env.hosting`. Git ignores it, and only `build:hosting` reads it, so other builds never reach the live shop.
3. `npm run build:hosting`
4. `npx firebase deploy --only firestore,hosting --project star-shops-hub`

```
NEXT_PUBLIC_USE_EMULATORS=false
NEXT_PUBLIC_FIREBASE_PROJECT_ID=star-shops-hub
NEXT_PUBLIC_FIREBASE_API_KEY=<web API key from the Firebase console>
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=star-shops-hub.firebaseapp.com
```

Publish the rules and the website together. An older website can be refused by newer rules. Ask staff to reload the page after an update.

## Authentication settings

- Email and password sign-in is on. "Enable create (sign-up)" must stay on because adding a worker needs it.
- Anyone can therefore register a login, but a login without a profile created by the owner can read and write nothing. `scripts/rules.test.mjs` checks this.
- Create the first owner in the Firebase console: add the login under Authentication, then add `users/<uid>` in Firestore with `uid`, `name`, `email`, `phone`, `role: owner`, `active: true`, `businessId: star`, `branchId: main`. The app cannot create owners.

## First day in the shop

The owner uses "Forgot password?" to set a password, then sets both opening balances in Accounts, the ZiG rate and receipt details in Settings, adds products, and adds workers in Team.

## Limits to know

- Workers' sales enter the accounts when the owner's app is open. Until then they are stored safely and stock is already correct.
- Firestore's free plan allows 50,000 reads and 20,000 writes a day. Beyond that the shop stops until the next day. A three-product sale uses about 16 writes. Watch the Usage tab in the first weeks.
- The free plan has no automatic database backups. The owner can download a month of records in Settings. It is a copy for safekeeping, and there is no restore screen.
- A sale needs internet. There is no offline mode.
