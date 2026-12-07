/* The per-browser packages must carry the manifest each browser needs. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
execFileSync('bash', [path.join(ROOT, 'scripts/build.sh')], { cwd: ROOT, stdio: 'pipe' });
const manifest = (t) => require(path.join(ROOT, 'dist', t, 'manifest.json'));

test('firefox package runs in private windows (Firefox treats "split" as not_allowed)', () => {
  const m = manifest('firefox');
  assert.equal(m.incognito, 'spanning');
  assert.deepEqual(m.background, { scripts: ['lib.js', 'background.js'] });
  assert.ok(m.browser_specific_settings.gecko.id);
});

test('chromium package: split incognito, service worker only, no Firefox-only keys', () => {
  const m = manifest('chromium');
  assert.equal(m.incognito, 'split');
  assert.deepEqual(m.background, { service_worker: 'background.js' });
  assert.equal(m.browser_specific_settings, undefined);
});

test('safari package: service worker, no incognito key', () => {
  const m = manifest('safari');
  assert.equal(m.incognito, undefined);
  assert.deepEqual(m.background, { service_worker: 'background.js' });
});

test('every package contains all extension files', () => {
  const fs = require('node:fs');
  const files = fs.readdirSync(path.join(ROOT, 'extension')).filter((f) => !f.startsWith('.')).sort();
  for (const t of ['chromium', 'firefox', 'safari']) {
    assert.deepEqual(fs.readdirSync(path.join(ROOT, 'dist', t)).filter((f) => !f.startsWith('.')).sort(), files, t);
  }
});
