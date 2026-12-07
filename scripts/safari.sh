#!/usr/bin/env bash
# Convert the WebExtension into a Safari app extension (macOS + iOS).
# Requires macOS with Xcode installed. Output: safari/Browser Limit/ (Xcode project).
set -euo pipefail
cd "$(dirname "$0")/.."
if ! command -v xcrun >/dev/null; then
  echo "xcrun not found: run this on a Mac with Xcode installed." >&2
  exit 1
fi
scripts/build.sh >/dev/null
xcrun safari-web-extension-converter dist/safari \
  --project-location safari \
  --app-name "Browser Limit" \
  --bundle-identifier "${BUNDLE_ID:-com.example.browserlimit}" \
  --no-open "$@"
echo "Open safari/Browser Limit/Browser Limit.xcodeproj in Xcode, then Product > Run."
echo "iPhone/iPad: see docs/ios.md for signing, Developer Mode and Screen Time setup."
