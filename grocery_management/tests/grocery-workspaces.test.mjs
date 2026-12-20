import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_COLLECTIONS, LEGACY_COLLECTIONS_KEY, LEGACY_CONFIG_KEY, WORKSPACES_KEY, decodeSetupWorkspace,
  encodeSetupWorkspace, readWorkspaceRegistry, saveWorkspaceRegistry, upsertWorkspace, validateWorkspaceConfig } from '../src/connections/workspaces.js';
const settings = (values = {}) => {
  const data = new Map(Object.entries(values));
  return { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) };
};
const config = projectId => ({ projectId, apiKey: 'A_FAKE_CLIENT_KEY_USED_ONLY_BY_TESTS', appId: '1:123456:web:abc123' });
const entry = (id, source = 'manual') => ({ config: config(id), collections: DEFAULT_COLLECTIONS, source });
const legacy = { shopping: 'supermarket_grocery_v1_shopping_list', catalog: 'supermarket_grocery_v1_catalog' };

test('legacy selection keeps its exact project and collection pair when a link adds another project', () => {
  const store = settings({ [LEGACY_CONFIG_KEY]: JSON.stringify(config('owner-project')), [LEGACY_COLLECTIONS_KEY]: JSON.stringify(legacy) });
  const original = readWorkspaceRegistry(store);
  assert.equal(original.active, 'owner-project');
  assert.deepEqual(original.entries[0].collections, legacy);
  const shared = decodeSetupWorkspace(config('shared-project'));
  const next = upsertWorkspace(original, { ...shared, source: 'link' });
  saveWorkspaceRegistry(store, next);
  assert.deepEqual(readWorkspaceRegistry(store), next);
  assert.equal(next.active, 'shared-project');
  assert.deepEqual(next.entries[0], original.entries[0]);
  assert.equal(store.getItem(LEGACY_CONFIG_KEY), JSON.stringify(config('owner-project')));
});

test('invitations never replace a saved connection with a different project config or paths', () => {
  const original = upsertWorkspace(readWorkspaceRegistry(settings()), entry('saved-project'));
  const incoming = entry('saved-project', 'link');
  assert.deepEqual(upsertWorkspace(original, incoming), original);
  const altered = { ...incoming, config: { ...incoming.config, apiKey: 'DIFFERENT_TEST_CLIENT_KEY_STRING' } };
  assert.throws(() => upsertWorkspace(original, altered));
  assert.throws(() => upsertWorkspace(original, { ...incoming, collections: legacy }));
  assert.throws(() => upsertWorkspace(original, { ...incoming, collections: legacy }, { replace: true }));
  const edited = upsertWorkspace(original, altered, { replace: true });
  assert.equal(edited.entries[0].config.apiKey, altered.config.apiKey);
  assert.equal(edited.entries[0].source, 'manual');
});

test('workspace labels and share links accept only recognized sources, domains and shareable collection pairs', () => {
  const raw = entry('family-project');
  assert.deepEqual(decodeSetupWorkspace(encodeSetupWorkspace(raw)).collections, DEFAULT_COLLECTIONS);
  assert.deepEqual(decodeSetupWorkspace(encodeSetupWorkspace({ ...raw, collections: legacy })).collections, legacy);
  for (const bad of [null, [], {}, { ...raw.config, authDomain: 'wrong.invalid' }, { ...raw.config, appId: 'malformed' }])
    assert.throws(() => validateWorkspaceConfig(bad));
  for (const shopping of ['', '../escape', '__reserved__', '..', 'grocery_access_members', 'grocery_list_groups', DEFAULT_COLLECTIONS.catalog])
    assert.throws(() => encodeSetupWorkspace({ ...raw, collections: { ...DEFAULT_COLLECTIONS, shopping } }));
  assert.throws(() => decodeSetupWorkspace({ version: 1, config: raw.config, collections: { shopping: 'custom_list', catalog: 'custom_catalog' } }));
  assert.throws(() => upsertWorkspace(readWorkspaceRegistry(settings()), { ...raw, source: 'unknown' }));
});

test('the registry fails closed for corrupt or ambiguous saved settings', () => {
  assert.throws(() => readWorkspaceRegistry(settings({ [WORKSPACES_KEY]: 'broken' })));
  const bad = [
    { version: 2, active: null, entries: [] },
    { version: 1, active: 'no-such-project', entries: [entry('known-project')] },
    { version: 1, active: 'known-project', entries: [entry('known-project'), entry('known-project')] },
    { version: 1, active: 'absent-project', entries: [] },
  ];
  for (const registry of bad) assert.throws(() => readWorkspaceRegistry(settings({ [WORKSPACES_KEY]: JSON.stringify(registry) })));
});
