# Homebrew's Java for the Firestore emulator, when present.
if [ -x /opt/homebrew/opt/openjdk@25/bin/java ]; then
  export PATH="/opt/homebrew/opt/openjdk@25/bin:$PATH"
fi
