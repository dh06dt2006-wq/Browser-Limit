#!/usr/bin/env bash
# Browser Limit — hard lock for Linux (run with sudo).
#
# Force-installs the extension in Chrome / Chromium / Edge / Brave / Firefox
# through system policies: the browser hides "Remove" and the on/off switch,
# and only root can undo it. Also closes the usual side doors (guest mode,
# new profiles, incognito, DevTools on the extension's own pages).
#
# Usage:
#   sudo ./install-linux.sh --id <chrome-web-store-id> [options]
#   sudo ./install-linux.sh --uninstall
# Options:
#   --id ID              Extension ID (Chrome Web Store, or your own CRX)
#   --update-url URL     Update URL (default: Chrome Web Store)
#   --firefox-xpi URL    https:// or file:// URL of the signed .xpi (enables Firefox)
#   --firefox-id ID      Gecko ID (default: browser-limit@example.local)
#   --keep-incognito     Don't disable incognito/private windows
#   --uninstall          Remove everything this script installed
set -euo pipefail

ID=""
UPDATE_URL="https://clients2.google.com/service/update2/crx"
FF_XPI=""
FF_ID="browser-limit@example.local"
KEEP_INCOGNITO=0
UNINSTALL=0
FILE_NAME="browser-limit.json"

while [ $# -gt 0 ]; do
  case "$1" in
    --id) ID="$2"; shift 2 ;;
    --update-url) UPDATE_URL="$2"; shift 2 ;;
    --firefox-xpi) FF_XPI="$2"; shift 2 ;;
    --firefox-id) FF_ID="$2"; shift 2 ;;
    --keep-incognito) KEEP_INCOGNITO=1; shift ;;
    --uninstall) UNINSTALL=1; shift ;;
    -h|--help) sed -n '2,20p' "$0"; exit 0 ;;
    *) echo "Unknown option: $1" >&2; exit 1 ;;
  esac
done

# POLICY_ROOT lets you dry-run into another directory (used by tests).
ROOT="${POLICY_ROOT:-}"

if [ -z "$ROOT" ] && [ "$(id -u)" -ne 0 ]; then
  echo "Run with sudo." >&2
  exit 1
fi

# Chromium-family managed policy directories.
CHROMIUM_DIRS=(
  "$ROOT/etc/opt/chrome/policies/managed"
  "$ROOT/etc/chromium/policies/managed"
  "$ROOT/etc/chromium-browser/policies/managed"
  "$ROOT/etc/opt/edge/policies/managed"
  "$ROOT/etc/brave/policies/managed"
)
FIREFOX_DIR="$ROOT/etc/firefox/policies"

if [ "$UNINSTALL" -eq 1 ]; then
  for d in "${CHROMIUM_DIRS[@]}"; do rm -f "$d/$FILE_NAME"; done
  if [ -f "$FIREFOX_DIR/policies.json" ] && grep -q '"_browserLimit"' "$FIREFOX_DIR/policies.json"; then
    rm -f "$FIREFOX_DIR/policies.json"
    [ -f "$FIREFOX_DIR/policies.json.bak" ] && mv "$FIREFOX_DIR/policies.json.bak" "$FIREFOX_DIR/policies.json"
  fi
  echo "Removed. Restart the browsers."
  exit 0
fi

if [ -z "$ID" ]; then
  echo "Missing --id (see --help)." >&2
  exit 1
fi
if ! [[ "$ID" =~ ^[a-p]{32}$ ]]; then
  echo "Invalid Chrome extension ID: $ID" >&2
  exit 1
fi

INCOGNITO_LINE=""
[ "$KEEP_INCOGNITO" -eq 0 ] && INCOGNITO_LINE='"IncognitoModeAvailability": 1,
  "InPrivateModeAvailability": 1,
  "TorDisabled": true,'

for d in "${CHROMIUM_DIRS[@]}"; do
  mkdir -p "$d"
  cat > "$d/$FILE_NAME" <<JSON
{
  "ExtensionInstallForcelist": ["$ID;$UPDATE_URL"],
  $INCOGNITO_LINE
  "BrowserGuestModeEnabled": false,
  "BrowserAddPersonEnabled": false,
  "BrowserAddProfileEnabled": false,
  "DeveloperToolsAvailability": 0
}
JSON
  chmod 644 "$d/$FILE_NAME"
done
echo "Chromium-family policies written to:"
for d in "${CHROMIUM_DIRS[@]}"; do echo "  $d/$FILE_NAME"; done

if [ -n "$FF_XPI" ]; then
  mkdir -p "$FIREFOX_DIR"
  if [ -f "$FIREFOX_DIR/policies.json" ] && ! grep -q '"_browserLimit"' "$FIREFOX_DIR/policies.json"; then
    cp "$FIREFOX_DIR/policies.json" "$FIREFOX_DIR/policies.json.bak"
    echo "Existing Firefox policies.json backed up to policies.json.bak (merge it back by hand if needed)."
  fi
  DISABLE_PRIVATE=false
  [ "$KEEP_INCOGNITO" -eq 0 ] && DISABLE_PRIVATE=true
  cat > "$FIREFOX_DIR/policies.json" <<JSON
{
  "_browserLimit": "installed by Browser Limit policies/install-linux.sh",
  "policies": {
    "ExtensionSettings": {
      "$FF_ID": {
        "installation_mode": "force_installed",
        "install_url": "$FF_XPI",
        "private_browsing": true
      }
    },
    "DisablePrivateBrowsing": $DISABLE_PRIVATE,
    "DisableDeveloperTools": true,
    "BlockAboutConfig": true,
    "BlockAboutProfiles": true
  }
}
JSON
  chmod 644 "$FIREFOX_DIR/policies.json"
  echo "Firefox policy written to $FIREFOX_DIR/policies.json"
fi

echo "Done. Restart the browsers, then check chrome://policy (or about:policies in Firefox)."
