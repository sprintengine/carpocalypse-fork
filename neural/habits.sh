#!/bin/bash
# Looks for better habits for the bots of a game on an arena: neural/habits.sh <mode> <folder> <python> <rounds> <name>. Several computers can work in one folder, each with a name of its own.
# Each round plays for four minutes on all cores, and then moves the middle.
[ "$1" = infected ] && { echo "In infected each vehicle learns two sides: use chases.sh"; exit 1; }
M=$1; D=$2; PY=$3; N=$4; W=$5; cd "$(dirname "$0")/.."; mkdir -p "$D/data"
[ -e "$D/keys.json" ] || node -e 'const s=require("fs").readFileSync("src/sim/habits.ts","utf8"),q=(r)=>s.match(r)[1].match(/\w+/g);const k=[...q(/DRIVING = \[(.*?)\]/),...q(new RegExp(process.argv[1]+": \\[(.*?)\\]"))];const f=require("fs");f.writeFileSync(process.argv[2]+"/keys.json",JSON.stringify(k));f.writeFileSync(process.argv[2]+"/middle.json",JSON.stringify(k.map(()=>0)))' $M "$D"
for i in $(seq $N); do
  for c in 1 2 3 4; do s=$((RANDOM * 32768 + RANDOM)); node node_modules/.neural/habits.mjs $M "$D/middle.json" ${WIDE:-0.3} $s ${FOR:-4} > "/tmp/habits-$W-$c" & done; wait
  cat /tmp/habits-$W-[1-4] > "$D/data/$W-$(date +%s).jsonl"
  "$PY" neural/habits.py $M "$D" ${WIDE:-0.3} | tee "$D/last-$W.txt"
done
