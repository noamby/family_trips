import assert from 'node:assert/strict';
import test from 'node:test';
import { canManageGrocery, changeAdminGrant, changeListGrant, matchingNamespace, memberStatus, preserveRvAccess, resolveMembership, roleForList } from '../src/sharing/access.js';
import { prepareExistingAdminGrants } from '../migration/prepare-admin-grants.mjs';

const email = 'reader@example.test';
const listCollection = 'grocery_shopping_list';
const parse = (member, policy = true, namespace = listCollection) => resolveMembership(member, email, 'test-uid', namespace, policy);
const build = (listId, role, grant) => changeListGrant({ email, listCollection, listId, role, grant });

test('explicit grants require a current policy, matching namespace, and exact record shape', () => {
  const record = build('list-produce', 'view');
  assert.equal(record.role, 'shared');
  assert.equal(roleForList(parse(record), 'list-produce'), 'view');
  assert.equal(roleForList(parse(record), 'list-future'), null);
  assert.equal(parse(record, false), null);
  assert.equal(parse(record, true, 'supermarket_grocery_v1_shopping_list'), null);
  assert.equal(parse({ ...record, role: 'member' }), null);
  assert.equal(parse({ email, role: 'member', access: 'view' }), null);
  assert.equal(parse({ ...record, scope: 'all', access: 'write' }), null);
  assert.equal(parse({ ...record, grantVersion: 3 }), null);
  assert.equal(parse({ ...record, email: 'other@example.test' }), null);
  assert.equal(matchingNamespace(listCollection, 'grocery_product_catalog'), true);
  assert.equal(matchingNamespace(listCollection, 'arbitrary_catalog'), false);
});

test('owner access is UID-bound and works before sharing is activated', () => {
  assert.equal(parse({ email, role: 'owner', authUid: 'wrong-uid' }), null);
  const owner = parse({ email, role: 'owner', authUid: 'test-uid' }, false);
  assert.equal(memberStatus(owner), 'owner');
  assert.equal(roleForList(owner, 'supermarket'), 'write');
});

test('editing and revoking one list preserves independent grants and derives viewer status', () => {
  const view = build('supermarket', 'view');
  const write = build('list-produce', 'write', parse(view));
  const grant = parse(write);
  assert.equal(memberStatus(grant), 'editor');
  assert.equal(roleForList(grant, 'supermarket'), 'view');
  assert.equal(roleForList(grant, 'list-produce'), 'write');
  assert.equal(roleForList(grant, 'list-bakery'), null);
  assert.equal(roleForList(grant, 'constructor'), null);
  assert.equal(parse({ ...write, lists: { 'list-produce': 'admin' } }), null);
  assert.throws(() => build('a/b', 'view'));
  const reduced = build('list-produce', 'none', grant);
  assert.deepEqual(reduced.lists, { supermarket: 'view' });
  assert.equal(memberStatus(parse(reduced)), 'viewer');
  const inactive = build('supermarket', 'none', parse(reduced));
  assert.deepEqual(inactive.lists, {});
  assert.equal(memberStatus(parse(inactive)), 'viewer');
  assert.equal(roleForList(parse(inactive), 'supermarket'), null);
  assert.equal(roleForList(parse(build('list-produce', 'write', parse(inactive))), 'list-produce'), 'write');
});

test('admin is namespace and policy-bound; revocation restores only explicit grants', () => {
  const view = parse(build('list-produce', 'view'));
  const promoted = changeAdminGrant({ email, listCollection, grant: view, enabled: true });
  const admin = parse(promoted);
  assert.equal(memberStatus(admin), 'admin');
  assert.equal(canManageGrocery(admin), true);
  assert.equal(roleForList(admin, 'list-future'), 'write');
  assert.equal(parse(promoted, false), null);
  assert.equal(parse(promoted, true, 'supermarket_grocery_v1_shopping_list'), null);
  assert.throws(() => build('list-future', 'none', admin));
  const demoted = parse(changeAdminGrant({ email, listCollection, grant: admin, enabled: false }));
  assert.equal(memberStatus(demoted), 'viewer');
  assert.equal(roleForList(demoted, 'list-produce'), 'view');
  assert.equal(roleForList(demoted, 'list-future'), null);
  assert.throws(() => changeAdminGrant({ email, listCollection, grant: { owner: true }, enabled: false }));
});

test('migration preview appoints only the two verified recipients and adds no implicit fallback grants', () => {
  const other = 'other@example.test';
  const owner = 'owner@example.test';
  const memberRecords = new Map([[email, { email, role: 'member', access: 'view' }],
    [other, { email: other, role: 'member', rvAccess: true }], [owner, { email: owner, role: 'owner', authUid: 'owner-uid' }]]);
  const preview = { listCollection, catalogCollection: 'grocery_product_catalog', recipientEmails: [email, other], memberRecords, ownerEmail: owner, ownerUid: 'owner-uid' };
  const grants = prepareExistingAdminGrants(preview);
  assert.deepEqual(grants.map(({ grant }) => grant.email), [email, other]);
  for (const { grant } of grants) {
    assert.equal(grant.role, 'admin');
    assert.deepEqual(grant.lists, {});
  }
  assert.equal(roleForList(parse(grants[0].grant), 'list-future'), 'write');
  assert.equal(Object.hasOwn(grants[0].grant, 'rvAccess'), false);
  assert.equal(grants[1].grant.rvAccess, true);
  assert.equal(resolveMembership(grants[1].grant, other, 'uid', listCollection, true).admin, true);
  assert.equal(preserveRvAccess(grants[0].grant, { rvAccess: false }).rvAccess, false);
  assert.equal(parse({ ...grants[0].grant, rvAccess: 'true' }), null);
  assert.equal(grants[0].before.access, 'view');
  assert.equal(memberRecords.get(email).role, 'member');
  assert.equal(memberRecords.get(owner).role, 'owner');
  assert.throws(() => prepareExistingAdminGrants({ ...preview, recipientEmails: [email, owner] }));
  assert.throws(() => prepareExistingAdminGrants({ ...preview, ownerUid: 'incorrect' }));
  assert.throws(() => prepareExistingAdminGrants({ ...preview, memberRecords: new Map([...memberRecords, ['third@example.test', { role: 'member' }]]) }));
  assert.throws(() => prepareExistingAdminGrants({ ...preview, memberRecords: new Map(memberRecords).set(email, { email, role: 'member', listCollection: 'supermarket_grocery_v1_shopping_list' }) }));
});
