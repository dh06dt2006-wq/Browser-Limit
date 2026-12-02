/* Dry-runs the policy scripts into a temp dir and checks what they generate. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const DIR = path.join(__dirname, '..', 'policies');
const ID = 'abcdefghijklmnopabcdefghijklmnop';

test('install-linux.sh writes valid policies and uninstalls cleanly', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bl-pol-'));
  const env = { ...process.env, POLICY_ROOT: root };
  execFileSync('bash', [path.join(DIR, 'install-linux.sh'), '--id', ID, '--firefox-xpi', 'https://x.test/a.xpi'], { env });
  const chrome = JSON.parse(fs.readFileSync(path.join(root, 'etc/opt/chrome/policies/managed/browser-limit.json'), 'utf8'));
  assert.deepEqual(chrome.ExtensionInstallForcelist, [ID + ';https://clients2.google.com/service/update2/crx']);
  assert.equal(chrome.IncognitoModeAvailability, 1);
  assert.equal(chrome.BrowserGuestModeEnabled, false);
  assert.equal(chrome.DeveloperToolsAvailability, 0);
  const ff = JSON.parse(fs.readFileSync(path.join(root, 'etc/firefox/policies/policies.json'), 'utf8'));
  assert.equal(ff.policies.ExtensionSettings['browser-limit@example.local'].installation_mode, 'force_installed');
  assert.equal(ff.policies.DisablePrivateBrowsing, true);

  execFileSync('bash', [path.join(DIR, 'install-linux.sh'), '--id', ID, '--keep-incognito'], { env });
  const kept = JSON.parse(fs.readFileSync(path.join(root, 'etc/brave/policies/managed/browser-limit.json'), 'utf8'));
  assert.equal(kept.IncognitoModeAvailability, undefined);

  execFileSync('bash', [path.join(DIR, 'install-linux.sh'), '--uninstall'], { env });
  assert.equal(fs.existsSync(path.join(root, 'etc/opt/chrome/policies/managed/browser-limit.json')), false);
  assert.equal(fs.existsSync(path.join(root, 'etc/firefox/policies/policies.json')), false);

  assert.throws(() => execFileSync('bash', [path.join(DIR, 'install-linux.sh'), '--id', 'BAD'], { env, stdio: 'pipe' }));
});

test('make-macos-profile.sh produces a well-formed profile', () => {
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bl-mac-')), 'p.mobileconfig');
  execFileSync('bash', [path.join(DIR, 'make-macos-profile.sh'), '--id', ID, '--firefox-xpi', 'https://x.test/a.xpi?a=1&b=2', '--out', out]);
  const xml = fs.readFileSync(out, 'utf8');
  for (const domain of ['com.google.Chrome', 'com.microsoft.Edge', 'com.brave.Browser', 'org.mozilla.firefox']) {
    assert.ok(xml.includes('<string>' + domain + '</string>'), domain);
  }
  assert.ok(xml.includes('a.xpi?a=1&amp;b=2'), 'URL is XML-escaped');
  assert.equal((xml.match(/<dict>/g) || []).length, (xml.match(/<\/dict>/g) || []).length);
});
