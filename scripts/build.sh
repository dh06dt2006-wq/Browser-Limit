#!/usr/bin/env bash
# Package the extension with a manifest tuned for each browser family:
#   dist/chromium/  + browser-limit-<v>-chromium.zip  Chrome, Edge, Cốc Cốc, Brave, Opera, Vivaldi
#   dist/firefox/   + browser-limit-<v>-firefox.zip   Firefox 121+
#   dist/safari/                                      input for scripts/safari.sh (macOS + Xcode)
# Why separate manifests:
#   - Firefox does not support "incognito": "split" and treats it as "not_allowed"
#     (the extension would never run in private windows). Firefox gets "spanning".
#   - Chrome needs "split" so the lock screen can open inside incognito tabs.
#   - Chrome warns about Firefox-only keys (background.scripts, browser_specific_settings).
set -euo pipefail
cd "$(dirname "$0")/.."
VERSION=$(node -p "require('./extension/manifest.json').version")
rm -rf dist/chromium dist/firefox dist/safari
mkdir -p dist

for target in chromium firefox safari; do
  out="dist/$target"
  mkdir -p "$out"
  cp -R extension/. "$out/"
  find "$out" -name '.*' -not -path "$out" -exec rm -rf {} +
  node - "$out/manifest.json" "$target" <<'EOF'
const fs = require('fs');
const [file, target] = process.argv.slice(2);
const m = JSON.parse(fs.readFileSync(file, 'utf8'));
if (target === 'chromium') {
  m.background = { service_worker: m.background.service_worker };
  delete m.browser_specific_settings;
  m.incognito = 'split';
} else if (target === 'firefox') {
  m.background = { scripts: m.background.scripts };
  m.incognito = 'spanning';
  m.browser_specific_settings = { gecko: m.browser_specific_settings.gecko };
} else if (target === 'safari') {
  m.background = { service_worker: m.background.service_worker };
  delete m.incognito; // not supported; private browsing is a Safari setting
  m.browser_specific_settings = { safari: m.browser_specific_settings.safari };
}
fs.writeFileSync(file, JSON.stringify(m, null, 2) + '\n');
EOF
  if [ "$target" != safari ]; then
    rm -f "dist/browser-limit-$VERSION-$target.zip"
    (cd "$out" && zip -qr "../browser-limit-$VERSION-$target.zip" .)
  fi
  echo "Built $out"
done
echo "Zips: dist/browser-limit-$VERSION-chromium.zip, dist/browser-limit-$VERSION-firefox.zip"
