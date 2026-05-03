#!/usr/bin/env bash
set -euo pipefail

MODEL_DIR="$(dirname "$0")/../public/models"
mkdir -p "$MODEL_DIR"
cd "$MODEL_DIR"

files=(
  ssd_mobilenetv1_model-weights_manifest.json
  ssd_mobilenetv1_model-shard1
  ssd_mobilenetv1_model-shard2
  face_landmark_68_model-weights_manifest.json
  face_landmark_68_model-shard1
  face_recognition_model-weights_manifest.json
  face_recognition_model-shard1
  face_recognition_model-shard2
)

for f in "${files[@]}"; do
  curl -LO "https://raw.githubusercontent.com/justadudewhohacks/face-api.js/master/weights/$f"
done
