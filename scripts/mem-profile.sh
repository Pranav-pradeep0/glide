#!/usr/bin/env bash
# Memory of one app over time (docs/tv-low-memory.md §6.2). Pick the device with ANDROID_SERIAL.
#   scripts/mem-profile.sh <package> <label> [seconds=60]
# Prints max/last TOTAL PSS and the last App Summary; appends a line to reports/mem-profile.csv.
set -euo pipefail
pkg=$1 label=$2 secs=${3:-60}
max=0 last=0 out=
for ((t = 0; t < secs; t += 2)); do
    out=$(adb shell dumpsys meminfo "$pkg" | tr -d '\r')
    last=$(awk '$1 == "TOTAL" && $2 ~ /^[0-9]+$/ { print $2; exit }' <<<"$out")
    [[ -n $last ]] || { echo "$pkg not running" >&2; exit 1; }
    ((last > max)) && max=$last
    sleep 2
done
row() { awk -v k="$1" 'index($0, k ":") { sub(".*" k ":", ""); print $1; exit }' <<<"$out"; }
java=$(row "Java Heap") native=$(row "Native Heap") gfx=$(row "Graphics")
mb() { echo $(($1 / 1024)); }
echo "$label: max $(mb "$max") MB, last $(mb "$last") MB (Java $(mb "$java"), Native $(mb "$native"), Graphics $(mb "$gfx"))"
adb shell dumpsys meminfo | tr -d '\r' | grep -E "Free RAM|Used RAM|Lost RAM"
mkdir -p reports
echo "$(date +%F\ %T),$(git rev-parse --short HEAD),$label,$(mb "$max"),$(mb "$last"),$(mb "$java"),$(mb "$native"),$(mb "$gfx")" >>reports/mem-profile.csv
