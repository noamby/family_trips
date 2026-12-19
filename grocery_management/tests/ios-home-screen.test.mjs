import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { homeScreenAuthMessage, invitedWorkspacePayload } from '../src/grocery-home-screen.js';

const root = 'https://example.test/family_trips/grocery_management/';
const params = new URLSearchParams({'firebase-setup':'{"projectId":"fixture-project"}'});
const expected = params.get('firebase-setup');

test('Home Screen invite import only accepts an original app URL and one bounded fragment', () => {
  assert.equal(invitedWorkspacePayload(` ${root}#${params} `,root),expected);
  assert.equal(invitedWorkspacePayload(`${root}index.html#${params}`,`${root}index.html`),expected);
  for (const link of ['', `#${params}`, `${root}setup.html#${params}`,
    `${root.replace('https:','http:')}#${params}`, `${root.replace('example.test','example.test.attacker.test')}#${params}`,
    `${root.replace('example.test','a:b@example.test')}#${params}`, `${root}?${params}`,
    `${root}#${params}&${params}`, `${root}#firebase-setup=`, `${root}#firebase-setup=${'a'.repeat(901)}`]) {
    assert.throws(() => invitedWorkspacePayload(link,root), 'invalid invite accepted');
  }
});

test('install metadata preserves launch scope and serves an opaque 180px touch icon', async () => {
  const manifest = JSON.parse(await readFile(new URL('../manifest.webmanifest',import.meta.url)));
  assert.deepEqual([manifest.id, manifest.start_url, manifest.scope, manifest.display],['./','./','./','standalone']);
  const icon = await readFile(new URL('../apple-touch-icon.png',import.meta.url));
  assert.equal(icon.toString('hex',0,8),'89504e470d0a1a0a');
  assert.equal(icon.readUInt32BE(16),180);
  assert.equal(icon.readUInt32BE(20),180);
  assert.equal(icon[25],2,'opaque RGB PNG');
  assert.ok(homeScreenAuthMessage('auth/popup-blocked').includes('ספארי'));
  assert.ok(homeScreenAuthMessage('auth/popup-closed-by-user').includes('הכניסה לא הושלמה'));
  assert.equal(homeScreenAuthMessage('auth/unauthorized-domain'),'','configuration failures keep their existing specific messages');
});
