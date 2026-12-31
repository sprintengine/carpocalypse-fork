#!/bin/bash
# Trains a bot for the rally: alone, only for speed, and in one vehicle on one map. It can be stopped and started again at any time:
#   FIT='{"tyres":"soft"}' neural/rally.sh <folder> <python> <minutes> <map> <vehicle> <state.npz to start from>
# Afterwards `neural/ghosts.ts` finds the fastest race of what it has learned. The nets of every 40th round stay in `brains/`, and one of those may be faster than the last.
K=$1 PY=$2 MIN=$3 m=$4 who=$5 from=$6
cd "$(dirname "$0")/.." || exit 1
d=$K/rally-$m-$who; mkdir -p "$d"
[ -e "$d/state.npz" ] || cp "$from" "$d/state.npz"
GAME=rally "$PY" neural/learn.py --map "$m" --kind "$who" --each 16 --races 3 --steps "${STEPS:-5e7}" --least "${LEAST:--2.2}" --minutes "$MIN" --game rally --gym "${GYM:-node_modules/.neural/gym.mjs}" --keep "$d"
