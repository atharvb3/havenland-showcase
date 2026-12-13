#!/usr/bin/env bash
# Runs in: WSL2 / Linux (apt install colmap, or a CUDA build for speed).
# Solves camera poses for a folder of frames and writes the layout Brush / LichtFeld expect:
#   <scene>/images/*.jpg  →  <scene>/sparse/0/{cameras,images,points3D}.bin
#   ./run_colmap.sh ~/scans/backyard            (expects ~/scans/backyard/images)
# Native Windows alternative: the same commands work with COLMAP.bat from the Windows release.
set -euo pipefail
SCENE="${1:?usage: run_colmap.sh <scene_dir containing images/>}"
MATCHER="${2:-sequential}"   # sequential for video frames; exhaustive for loose photos (<300)
DB="$SCENE/database.db"
[ -d "$SCENE/images" ] || { echo "No $SCENE/images folder"; exit 1; }
rm -f "$DB"
mkdir -p "$SCENE/sparse"

colmap feature_extractor \
  --database_path "$DB" \
  --image_path "$SCENE/images" \
  --ImageReader.camera_model OPENCV \
  --ImageReader.single_camera 1

if [ "$MATCHER" = "exhaustive" ]; then
  colmap exhaustive_matcher --database_path "$DB"
else
  colmap sequential_matcher --database_path "$DB" --SequentialMatching.overlap 15
fi

colmap mapper \
  --database_path "$DB" \
  --image_path "$SCENE/images" \
  --output_path "$SCENE/sparse"

if [ ! -d "$SCENE/sparse/0" ]; then
  echo "COLMAP couldn't register a model. Try more overlap, the exhaustive matcher, or VGGT for poses."
  exit 1
fi
colmap model_analyzer --path "$SCENE/sparse/0" | grep -E "Registered images|Points|Mean reprojection"
echo "Poses ready in $SCENE/sparse/0 — open $SCENE in Brush or LichtFeld Studio to train."
