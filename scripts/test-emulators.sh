#!/bin/sh
# Runs each suite on fresh emulators. Pass names to run some of them: npm run test:emulators -- sales rules
set -eu
. scripts/java.sh
for suite in ${*:-products approvals finance sales operations corrections rules}; do
  balances=0
  if [ "$suite" = finance ]; then balances=1; fi
  node_modules/.bin/firebase emulators:exec --project demo-star-enterprise --only auth,firestore \
    "SKIP_DEMO_BALANCES=$balances npm run seed && node --test scripts/$suite.test.mjs"
done
