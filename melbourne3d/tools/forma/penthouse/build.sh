#!/bin/bash
# Rebuilds the penthouse furniture (js/penthouse.js) from the Forma scripts beside this file:
#   FORMA=/path/to/forma bash tools/forma/penthouse/build.sh [name ...]
set -e
cd "$(dirname "$0")"
FORMA=${FORMA:-forma}
OUT=../../../assets/penthouse
mkdir -p "$OUT"
names=("$@")
[ ${#names[@]} -eq 0 ] && names=($(ls *.forma | sed 's/\.forma$//'))
for n in "${names[@]}"; do
  "$FORMA" eval --scene --out "$OUT/$n.glb" ${PREVIEW:+--render "$PREVIEW/$n.png" --view iso} "$n.forma" > /tmp/forma-$n.log 2>&1 || { echo "FAIL $n"; cat /tmp/forma-$n.log; exit 1; }
  echo "ok $n $(stat -c %s "$OUT/$n.glb") bytes"
done
