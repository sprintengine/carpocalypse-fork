#!/bin/bash
# Plays matches of infected for `chases.py`, round after round: neural/chases.sh <folder> <name> <until, as in 03:15>. Several computers can work in one folder, each with a name of its own.
# <folder>/side says which side learns now. One computer alone runs `chases.py` now and then, and changes the side.
D=$1; W=$2; U=$3; cd "$(dirname "$0")/.."; mkdir -p "$D/data"
until [ "$(date -u +%H:%M)" \> "$U" ]; do
  S=$(cat "$D/side"); [ "$S" = stop ] && break
  for c in $(seq "${CORES:-4}"); do node node_modules/.neural/chases.mjs "$S" "$D" ${WIDE:-0.35} $((RANDOM * 32768 + RANDOM)) ${FOR:-4} > "/tmp/chases-$W-$c" & done; wait
  N="$D/data/$S-$W-$(date +%s).jsonl"; cat /tmp/chases-$W-* > "$N"; echo "$(date -u +%T) $S $(wc -l < "$N")"
done
echo all done
