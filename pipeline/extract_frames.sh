#!/usr/bin/env bash
# Runs in: WSL2 / Linux / macOS. Needs ffmpeg + ffprobe.
# Pulls evenly spaced JPEG frames out of a walk-around video for COLMAP.
#   ./extract_frames.sh backyard.mp4 backyard/images 300
set -euo pipefail
VIDEO="${1:?usage: extract_frames.sh <video> <out_dir> [frames=300] [max_width=1920]}"
OUT="${2:?usage: extract_frames.sh <video> <out_dir> [frames=300] [max_width=1920]}"
FRAMES="${3:-300}"
MAX_WIDTH="${4:-1920}"
DURATION=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$VIDEO")
FPS=$(awk -v f="$FRAMES" -v d="$DURATION" 'BEGIN { printf "%.3f", f / d }')
mkdir -p "$OUT"
echo "Video is ${DURATION}s; extracting at ${FPS} fps → ~${FRAMES} frames into ${OUT}"
ffmpeg -hide_banner -loglevel warning -i "$VIDEO" -vf "fps=${FPS},scale='min(${MAX_WIDTH},iw)':-2" -q:v 2 "${OUT}/frame_%04d.jpg"
echo "Done: $(ls "$OUT"/*.jpg | wc -l) frames"
