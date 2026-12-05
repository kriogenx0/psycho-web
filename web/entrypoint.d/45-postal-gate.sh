#!/bin/sh
# Psycho: start the Postal sign-in gate (server/postal-gate.mjs) when /postal/
# signs in with a danceparty.games admin account. nginx asks it about every
# /postal/ request; with it down, /postal/ fails closed. Restarts it if it stops.
GATE=/opt/psycho-relay/postal-gate.mjs
[ -f "$GATE" ] && [ -n "$DPG_ORIGIN" ] && [ -n "$DPG_HANDOFF_SECRET" ] || exit 0
echo "psycho: starting the Postal sign-in gate on port ${POSTAL_GATE_PORT:-8082}"
( while true; do node "$GATE"; echo "psycho: Postal sign-in gate stopped, restarting"; sleep 1; done ) &
