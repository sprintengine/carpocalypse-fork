#!/bin/bash
# Trains one driver for each vehicle and map, and can be stopped and started again at any time:
#   neural/train.sh <folder> <python> <minutes for each> <map:from:kind>...
# With GAME=hardcore it is practice for that game.
# `from` is the folder whose state.npz it starts from, or `game` for the net that the game has now. Every call works for about nine minutes and says what is left. Call it until it says that all is done.
K=$1; PY=$2; WANT=$3; shift 3
cd "$(dirname "$0")/.."
[ -e node_modules/.neural/gym.mjs ] || node neural/build.mjs gym
end=$((SECONDS + 540))
for job in "$@"; do
  IFS=: read -r m from who <<< "$job"; d=$K/training2-$m-$who; mkdir -p "$d"
  case $who in truck|tanker) o=buggy;; *) o=truck;; esac
  # Only the games with the realistic cars have the nets for those.
  net=; [ "$GAME" = hardcore ] && net=-hardcore
  case ",race,rally,$GAMES," in *",${GAME:-race},"*) [ -n "$OLD" ] || net=-real;; esac
  own=src/learned/brains/$m-$who$net.bin
  [ "$from" = game ] || [ -e "$d/state.npz" ] || cp "$K/$from/state.npz" "$d/"
  did=$(cat "$d/minutes" 2>/dev/null || echo 0)
  while [ "$did" -lt "$WANT" ]; do
    left=$(( (end - SECONDS) / 60 ))
    [ $left -lt 1 ] && echo "goes on with $m $who, $did of $WANT minutes done" && exit
    n=$(( WANT - did < left ? WANT - did : left ))
    "$PY" neural/learn.py --map "$m" --kind "$who,$who,$who,$o" --crowd 2 --each 16 --races 3 --steps 8e7 --minutes $n --game "${GAME:-race}" --gym node_modules/.neural/gym.mjs --keep "$d" --brain "$own" > "/tmp/learn-$m-$who.log" 2>&1 || { tail -5 "/tmp/learn-$m-$who.log"; exit 1; }
    did=$((did + n)); echo $did > "$d/minutes"
  done
  echo "$m $who done: $(tail -1 "$d/log.jsonl" | cut -c1-160)"
done
echo "all done"
