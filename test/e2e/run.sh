#!/usr/bin/env bash
# End-to-end smoke test on Linux/Xvfb: app + simulated Chrome source.
cd "$(dirname "$0")/../.."
export OVERLAY_DEBUG=1 OVERLAY_USER_DATA=$(mktemp -d)
ELECTRON=node_modules/electron/dist/electron
FLAGS="--no-sandbox --disable-gpu --disable-dev-shm-usage"
xvfb-run -a bash -c "
  $ELECTRON $FLAGS . > /tmp/app.log 2>&1 &
  APP=\$!
  sleep 6
  $ELECTRON $FLAGS test/e2e/source-main.js > /tmp/source.log 2>&1 &
  SRC=\$!
  sleep 12
  kill \$SRC \$APP 2>/dev/null; wait 2>/dev/null
"
echo "--- app log"; cat /tmp/app.log | grep -v -E "dbus|GPU|gpu|vaapi" | head -30
echo "--- source log"; grep -E "bridge status|source\]" /tmp/source.log | head
