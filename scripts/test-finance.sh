#!/bin/sh
set -eu
if [ -x /opt/homebrew/opt/openjdk@25/bin/java ]; then
  export PATH="/opt/homebrew/opt/openjdk@25/bin:$PATH"
fi
npm --prefix functions run build
exec node_modules/.bin/firebase emulators:exec --project demo-star-enterprise \
  --only auth,firestore 'sh scripts/with-api.sh "SKIP_DEMO_BALANCES=1 npm run seed && node --test scripts/finance.test.mjs"'
