#!/usr/bin/env bash
# Renders app/icon.png (512 x 512) from assets/icon.html in headless Chrome.
set -euo pipefail
cd "$(dirname "$0")/.."
URL="file://$PWD/assets/icon.html" SIZE=512x512 TRANSPARENT=1 FIRST_WAIT=1200 node dev/drive.mjs app/icon.png
