#!/usr/bin/env bash
# Package the extension into dist/ for Chrome/Edge/Opera/Brave and Firefox.
# Safari: see scripts/safari.sh (needs macOS + Xcode).
set -euo pipefail
cd "$(dirname "$0")/.."
VERSION=$(node -p "require('./extension/manifest.json').version")
mkdir -p dist
rm -f "dist/browser-limit-$VERSION.zip"
(cd extension && zip -qr "../dist/browser-limit-$VERSION.zip" . -x '.*')
echo "Built dist/browser-limit-$VERSION.zip"
