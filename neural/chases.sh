#!/bin/bash
# Plays matches of infected for `chases.py`, round after round: neural/chases.sh <folder> <name> <until, as in 03:15, in UTC>. Several computers can work in one folder, each with a name of its own.
# <folder>/side says which side learns now. One computer alone runs `chases.py` now and then, and changes the side to hunting, hunted or stop.
D=$1; W=$2; cd "$(dirname "$0")/.."
U=$(date -u -d "$3" +%s); [ "$U" -le "$(date +%s)" ] && U=$((U + 86400))
[ -e "$D/keys.json" ] || node node_modules/.neural/chases.mjs start "$D"
T=$(mktemp -d); trap 'rm -r "$T"' EXIT
while [ "$(date +%s)" -lt "$U" ]; do
  S=$(cat "$D/side"); [ "$S" = stop ] && break
  for c in $(seq "${CORES:-4}"); do node node_modules/.neural/chases.mjs "$S" "$D" ${WIDE:-0.35} $((RANDOM * 32768 + RANDOM)) ${FOR:-4} > "$T/$c" & done; wait
  N="$D/data/$S-$W-$(date +%s).jsonl"; cat "$T"/* > "$N"; echo "$(date -u +%T) $S $(wc -l < "$N")"
done
echo all done
