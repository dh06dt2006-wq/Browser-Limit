#!/usr/bin/env bash
# Browser Limit — hard lock for macOS.
#
# Builds a configuration profile (.mobileconfig) that force-installs the
# extension in Chrome, Edge and Brave (and Firefox if you pass a signed .xpi),
# and closes the side doors: guest mode, new profiles, incognito/InPrivate,
# DevTools on the extension's own pages. Installing or removing the profile
# needs an administrator password.
#
# Usage:
#   ./make-macos-profile.sh --id <chrome-web-store-id> [--firefox-xpi URL] [--keep-incognito] [--out FILE]
# Then double-click the generated file and approve it in
#   System Settings → Privacy & Security → Profiles (or General → Device Management).
# To remove: same place → select "Browser Limit lock" → "−".
#
# Safari: macOS has no policy to lock a Safari extension. Use Screen Time
# (Content & Privacy → web content limits) with a passcode someone else keeps.
set -euo pipefail

ID=""
UPDATE_URL="https://clients2.google.com/service/update2/crx"
FF_XPI=""
FF_ID="browser-limit@example.local"
KEEP_INCOGNITO=0
OUT="BrowserLimit.mobileconfig"

while [ $# -gt 0 ]; do
  case "$1" in
    --id) ID="$2"; shift 2 ;;
    --update-url) UPDATE_URL="$2"; shift 2 ;;
    --firefox-xpi) FF_XPI="$2"; shift 2 ;;
    --firefox-id) FF_ID="$2"; shift 2 ;;
    --keep-incognito) KEEP_INCOGNITO=1; shift ;;
    --out) OUT="$2"; shift 2 ;;
    -h|--help) sed -n '2,20p' "$0"; exit 0 ;;
    *) echo "Unknown option: $1" >&2; exit 1 ;;
  esac
done

if ! [[ "$ID" =~ ^[a-p]{32}$ ]]; then
  echo "Missing or invalid --id (32 letters a-p)." >&2
  exit 1
fi

uuid() {
  if command -v uuidgen >/dev/null; then uuidgen; else cat /proc/sys/kernel/random/uuid | tr a-z A-Z; fi
}

xml_escape() {
  printf '%s' "$1" | sed -e 's/&/\&amp;/g' -e 's/</\&lt;/g' -e 's/>/\&gt;/g'
}

ENTRY=$(xml_escape "$ID;$UPDATE_URL")

# One payload per Chromium-based browser. $1 = preference domain, $2 = private-mode key, $3 = add-profile key.
chromium_payload() {
  local domain="$1" private_key="$2" profile_key="$3" extra=""
  if [ "$KEEP_INCOGNITO" -eq 0 ]; then
    extra="<key>$private_key</key><integer>1</integer>"
    [ "$domain" = "com.brave.Browser" ] && extra="$extra<key>TorDisabled</key><true/>"
  fi
  cat <<XML
    <dict>
      <key>PayloadType</key><string>$domain</string>
      <key>PayloadIdentifier</key><string>local.browserlimit.$domain</string>
      <key>PayloadUUID</key><string>$(uuid)</string>
      <key>PayloadVersion</key><integer>1</integer>
      <key>PayloadDisplayName</key><string>Browser Limit ($domain)</string>
      <key>ExtensionInstallForcelist</key><array><string>$ENTRY</string></array>
      <key>BrowserGuestModeEnabled</key><false/>
      <key>$profile_key</key><false/>
      <key>DeveloperToolsAvailability</key><integer>0</integer>
      $extra
    </dict>
XML
}

firefox_payload() {
  local private=""
  [ "$KEEP_INCOGNITO" -eq 0 ] && private="<key>DisablePrivateBrowsing</key><true/>"
  cat <<XML
    <dict>
      <key>PayloadType</key><string>org.mozilla.firefox</string>
      <key>PayloadIdentifier</key><string>local.browserlimit.org.mozilla.firefox</string>
      <key>PayloadUUID</key><string>$(uuid)</string>
      <key>PayloadVersion</key><integer>1</integer>
      <key>PayloadDisplayName</key><string>Browser Limit (Firefox)</string>
      <key>EnterprisePoliciesEnabled</key><true/>
      <key>ExtensionSettings</key>
      <dict>
        <key>$(xml_escape "$FF_ID")</key>
        <dict>
          <key>installation_mode</key><string>force_installed</string>
          <key>install_url</key><string>$(xml_escape "$FF_XPI")</string>
          <key>private_browsing</key><true/>
        </dict>
      </dict>
      <key>DisableDeveloperTools</key><true/>
      <key>BlockAboutConfig</key><true/>
      <key>BlockAboutProfiles</key><true/>
      $private
    </dict>
XML
}

{
  cat <<XML
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>PayloadType</key><string>Configuration</string>
  <key>PayloadVersion</key><integer>1</integer>
  <key>PayloadIdentifier</key><string>local.browserlimit.lock</string>
  <key>PayloadUUID</key><string>$(uuid)</string>
  <key>PayloadDisplayName</key><string>Browser Limit lock</string>
  <key>PayloadDescription</key><string>Force-installs Browser Limit and blocks guest mode, new profiles, private windows and DevTools on the extension.</string>
  <key>PayloadScope</key><string>System</string>
  <key>PayloadContent</key>
  <array>
XML
  chromium_payload com.google.Chrome IncognitoModeAvailability BrowserAddPersonEnabled
  chromium_payload com.microsoft.Edge InPrivateModeAvailability BrowserAddProfileEnabled
  chromium_payload com.brave.Browser IncognitoModeAvailability BrowserAddPersonEnabled
  if [ -n "$FF_XPI" ]; then firefox_payload; fi
  cat <<XML
  </array>
</dict>
</plist>
XML
} > "$OUT"

if command -v plutil >/dev/null; then plutil -lint "$OUT"; fi
echo "Wrote $OUT"
echo "Double-click it, then approve in System Settings → Privacy & Security → Profiles."
