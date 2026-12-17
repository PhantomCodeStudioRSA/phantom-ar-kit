#!/usr/bin/env bash
# Usage: frame-grid.sh <video> <out.jpg> [frames=12] [cols=4]
# Samples evenly spaced frames across the whole clip into one contact sheet.
set -euo pipefail
in="$1"; out="$2"; n="${3:-12}"; cols="${4:-4}"
rows=$(( (n + cols - 1) / cols ))
dur=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$in")
rate=$(python3 -c "print($n/float('$dur'))")
ffmpeg -v error -y -i "$in" -vf "fps=${rate},scale=300:-1,tile=${cols}x${rows}" -frames:v 1 "$out"
ffprobe -v error -select_streams v -show_entries stream=width,height -of csv=p=0 "$in" | sed "s/^/size: /"
echo "duration: ${dur}s  frames: $n  grid: $out"
