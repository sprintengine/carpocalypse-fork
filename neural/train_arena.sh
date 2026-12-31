#!/bin/bash
# Trains one net for all vehicles on all maps of a game on an arena, and can be stopped and started again at any time:
# With GAME=flags or GAME=hill it is practice for that game, and otherwise for infected.
#   neural/train_arena.sh <folder> <python> <minutes in all> <more for learn.py>...
# Every call works for about nine minutes and says what is left. Call it until it says that all is done.
K=$1; PY=$2; WANT=$3; shift 3
cd "$(dirname "$0")/.."; mkdir -p "$K"
[ -e node_modules/.neural/arenas.mjs ] || node neural/build.mjs arenas
GAME=${GAME:-infected}; export GAME; SEES=238; MAPS=ember,frost,gulch; EACH=5; RACES=6
[ $GAME = infected ] && SEES=189 MAPS=$MAPS,dunes EACH=8 RACES=4
[ $GAME = heist ] && SEES=263 MAPS=scrapyard EACH=10 RACES=3
did=$(cat "$K/minutes" 2>/dev/null || echo 0); n=$(( WANT - did < 9 ? WANT - did : 9 ))
[ $n -lt 1 ] && echo "all done" && exit
"$PY" neural/learn.py --gym node_modules/.neural/arenas.mjs --keep "$K" --map $MAPS --kind trained,hand --game $GAME --sees $SEES --shy 4 --spread -1.2 --least -2 --gyms 4 --races $RACES --each $EACH --long 384 --batch 4096 --minutes $n "$@" > "$K/last.log" 2>&1 || { tail -5 "$K/last.log"; exit 1; }
echo $((did + n)) > "$K/minutes"; echo "$((did + n)) of $WANT minutes done: $(tail -1 "$K/log.jsonl" | cut -c1-400)"
