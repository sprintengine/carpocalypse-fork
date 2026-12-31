#!/bin/bash
# Trains one net for all vehicles in a Tanker Heist, and can be stopped and started again at any time:
#   neural/train_heist.sh <folder> <python> <minutes in all> <more for learn.py>...
# Every call works for about nine minutes and says what is left. Call it until it says that all is done.
K=$1; PY=$2; WANT=$3; shift 3
cd "$(dirname "$0")/.."; mkdir -p "$K"
[ -e node_modules/.neural/heists.mjs ] || node neural/build.mjs heists
did=$(cat "$K/minutes" 2>/dev/null || echo 0); n=$(( WANT - did < 9 ? WANT - did : 9 ))
[ $n -lt 1 ] && echo "all done" && exit
"$PY" neural/learn.py --gym node_modules/.neural/heists.mjs --keep "$K" --map scrapyard --kind trained,hand --game heist --sees 263 --shy 4 --spread -1.2 --least -2 --gyms 4 --races 3 --each 10 --long 384 --batch 4096 --minutes $n "$@" > "$K/last.log" 2>&1 || { tail -5 "$K/last.log"; exit 1; }
echo $((did + n)) > "$K/minutes"; echo "$((did + n)) of $WANT minutes done: $(tail -1 "$K/log.jsonl" | cut -c1-400)"
