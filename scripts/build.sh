#!/usr/bin/env bash
# Builds dist/FrigateViewer.wgt from app/ (unsigned: Apps2Samsung signs it while installing).
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT=$PWD
for f in app/*.js; do node --check "$f"; done
rm -rf dist && mkdir -p dist
(cd app && zip -q -X -r "$ROOT/dist/FrigateViewer.wgt" config.xml index.html app.css app.js i18n.js ship.svg icon.png fonts)
unzip -l dist/FrigateViewer.wgt | tail -1
ls -la dist
