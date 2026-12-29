# Going live without Cloud Functions

Project `star-shops-hub` stays on Firebase's free plan. Cloud Functions are not used.

| Part | Runs on |
|---|---|
| Website | Firebase Hosting, https://star-shops-hub.web.app |
| Login and database | Firebase Authentication and Firestore (africa-south1) |
| Business logic (`functions/src/server.ts`) | Render web service, defined in `render.yaml` |

The browser never writes to the database. It calls the API, which checks the user's Firebase token and membership on every request.

## Steps

1. Database rules and indexes: `firebase deploy --only firestore --project star-shops-hub`.
2. Firebase console, Project settings, Service accounts: generate a private key. Keep it out of Git and chat.
3. Render: New, Blueprint, select this repository. Add the key as a Secret File named `firebase.json`, then deploy. Open `/health` on the service address and expect `{"ok":true}`.
4. Create the owner once:
   `GOOGLE_APPLICATION_CREDENTIALS=<key file> node functions/scripts/create-owner.mjs star-shops-hub <email> "<name>"`
5. Copy the values below to `.env.production.local`, with the real Render address. Move `.env.local` aside first because it overrides them. Then run `npm run build:hosting` and `firebase deploy --only hosting --project star-shops-hub`.
6. The owner uses "Forgot password?" to set a password, then sets opening balances in Accounts, the ZiG rate and receipt details in Settings, adds products and creates workers in Team.

```
NEXT_PUBLIC_USE_EMULATORS=false
NEXT_PUBLIC_FIREBASE_PROJECT_ID=star-shops-hub
NEXT_PUBLIC_FIREBASE_API_KEY=<web API key from the Firebase console>
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=star-shops-hub.firebaseapp.com
NEXT_PUBLIC_API_URL=https://<service>.onrender.com
```

Use only the address Render shows for your own service. The website sends login tokens there.

## Limits of the free plans

- Render sleeps after about 15 idle minutes. The first request then takes up to a minute. The app wakes it on opening and keeps it awake while a till is open.
- Firestore allows 50,000 reads and 20,000 writes a day. Beyond that the shop stops until the next day. Watch the Usage tab in the first weeks.
- The free plan has no automatic database backups.
- A sale needs internet. There is no offline mode.
