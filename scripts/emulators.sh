#!/bin/sh
set -eu
if [ -x /opt/homebrew/opt/openjdk@25/bin/java ]; then
  export PATH="/opt/homebrew/opt/openjdk@25/bin:$PATH"
fi
npm --prefix functions run build
exec node_modules/.bin/firebase emulators:start --only auth,firestore,functions --project demo-star-enterprise
