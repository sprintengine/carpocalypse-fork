#!/bin/bash
# Teaches one vehicle after another to race on a map with the realistic cars, first alone, for the fastest line, and then with others. It can be stopped and started again at any time:
#   neural/course.sh <folder> <python> <minutes alone> <minutes with others> <map:kind>...
# It starts from <folder>/start-<map>-<kind>/state.npz, or from the net that the game has. With SAVE=<folder> it also keeps everything there, and goes on from that on another machine.
# Every call works for about nine minutes and says what is left. Call it until it says that all is done.
K=$1; PY=$2; ALONE=$3; BOTH=$(($3 + $4)); shift 4
export REAL=1
cd "$(dirname "$0")/.."
end=$((SECONDS + 540))
for job in "$@"; do
  IFS=: read -r m who <<< "$job"; d=$K/course-$m-$who; mkdir -p "$d"
  [ -n "$SAVE" ] && [ ! -e "$d/state.npz" ] && [ -e "$SAVE/course-$m-$who/state.npz" ] && cp "$SAVE/course-$m-$who"/{state.npz,brain.json,log.jsonl,minutes} "$d/"
  [ -e "$d/state.npz" ] || cp "$K/start-$m-$who/state.npz" "$d/" 2>/dev/null
  case $who in truck|tanker) o=buggy;; *) o=truck;; esac
  did=$(cat "$d/minutes" 2>/dev/null || echo 0)
  while [ "$did" -lt "$BOTH" ]; do
    left=$(( (end - SECONDS) / 60 ))
    [ $left -lt 1 ] && echo "goes on with $m $who, $did of $BOTH minutes done" && exit
    if [ "$did" -lt "$ALONE" ]; then to=$ALONE; crowd=0; kinds=$who; else to=$BOTH; crowd=2; kinds=$who,$who,$who,$o; fi
    n=$(( to - did < left ? to - did : left ))
    "$PY" neural/learn.py --sees 248 --map "$m" --kind "$kinds" --crowd $crowd --each 16 --races 3 --steps 8e7 --minutes $n --gym node_modules/.neural/gym.mjs --keep "$d" --brain "src/learned/brains/$m-$who.bin" > "/tmp/learn-$m-$who.log" 2>&1 || { tail -5 "/tmp/learn-$m-$who.log"; exit 1; }
    did=$((did + n)); echo $did > "$d/minutes"
    if [ -n "$SAVE" ]; then mkdir -p "$SAVE/course-$m-$who"; cp "$d"/{state.npz,brain.json,log.jsonl,minutes} "$SAVE/course-$m-$who/"; fi
  done
  echo "$m $who done: $(tail -1 "$d/log.jsonl" | cut -c1-160)"
done
echo "all done"
