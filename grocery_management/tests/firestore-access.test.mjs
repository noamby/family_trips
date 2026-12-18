// This suite intentionally never connects to a real Firebase project.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const endpoint = process.env.FIRESTORE_EMULATOR_HOST;
if (endpoint && !/^127\.0\.0\.1:\d{1,5}$/.test(endpoint)) throw new Error('Use a loopback Firestore Emulator (127.0.0.1:port).');
const projectDir = new URL('../', import.meta.url);
const members = 'grocery_access_members';
const policy = `${members}/grocery-policy-v2`;
const member = (email) => `${members}/${email}`;
const shopping = 'grocery_shopping_list';
const legacyShopping = 'supermarket_grocery_v1_shopping_list';
const catalog = 'grocery_product_catalog';
const directory = `grocery_list_groups/${shopping}/lists`;
const produce = `${directory}/list-produce`;
const privateList = `${directory}/list-private`;
const item = `${produce}/items/apple`;
const defaultItem = `${shopping}/bread`;
const ownerEmail = 'owner@example.test';
const readerEmail = 'reader@example.test';
const editorEmail = 'editor@example.test';
const deprecatedEmail = 'deprecated@example.test';
const priorEmail = 'prior@example.test';
const catalogItem = `${catalog}/apple`;
const payload = { name: 'Apple', quantity: '1' };
const deprecated = email => ({ email, role: 'shared', grantVersion: 2, listCollection: shopping, scope: 'all', access: 'write' });
const some = (email, lists) => ({ email, role: 'shared', grantVersion: 2, listCollection: shopping, lists });

for (const [variant, filename] of [['shared', 'firestore.sharing-v2.rules.example'], ['dedicated', 'firestore.new-family-sharing-v2.rules.txt']]) {
  test(`grocery sharing rules (${variant})`, { skip: !endpoint, timeout: 30_000 }, async (t) => {
    const { initializeTestEnvironment, assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');
    const { doc, collection, getDoc, getDocs, query: buildQuery, where, setDoc, updateDoc, deleteDoc, writeBatch } = require('firebase/firestore');
    const host = '127.0.0.1';
    const port = Number(endpoint.split(':')[1]);
    const projectId = `demo-grocery-${variant}`;
    const rules = await readFile(new URL(filename, projectDir), 'utf8');
    const env = await initializeTestEnvironment({ projectId, firestore: { host, port, rules } });
    t.after(() => env.cleanup());
    const identity = (email, uid = email, verified = true, provider = 'google.com') => env.authenticatedContext(uid, {
      email, email_verified: verified, firebase: { sign_in_provider: provider },
    }).firestore();
    const owner = identity(ownerEmail, 'owner-uid');
    const reader = identity(readerEmail);
    const editor = identity(editorEmail);
    const obsolete = identity(deprecatedEmail);
    const prior = identity(priorEmail);
    const record = (db, path) => getDoc(doc(db, path));
    const query = (db, path) => getDocs(collection(db, path));
    const save = (db, path, data = payload) => setDoc(doc(db, path), data);
    await env.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      const records = {
        [member(ownerEmail)]: { email: ownerEmail, role: 'owner', authUid: 'owner-uid' },
        [member(readerEmail)]: some(readerEmail, { 'list-produce': 'view' }),
        [member(editorEmail)]: some(editorEmail, { 'list-produce': 'write', supermarket: 'view' }),
        [member(deprecatedEmail)]: deprecated(deprecatedEmail),
        [member(priorEmail)]: { email: priorEmail, role: 'member', access: 'view' },
        [produce]: { name: 'Produce' }, [privateList]: { name: 'Private' }, [item]: payload,
        [`${privateList}/items/hidden`]: payload, [defaultItem]: payload, [catalogItem]: payload,
        [`${legacyShopping}/bread`]: payload,
      };
      const batch = writeBatch(db);
      for (const [path, value] of Object.entries(records)) batch.set(doc(db, path), value);
      await batch.commit();
    });

    await t.test('marker gates recipient grants and never re-enables older broad records', async () => {
      await assertFails(record(reader, item));
      await assertFails(query(owner, members));
      await assertFails(save(owner, policy, { version: 2 }));
      await assertFails(save(prior, defaultItem));
      await env.withSecurityRulesDisabled(async (context) => save(context.firestore(), policy, { version: 2 }));
      assert.equal((await assertSucceeds(record(reader, policy))).data().version, 2);
      await assertSucceeds(query(owner, members));
      await assertFails(query(reader, members));
    });

    await t.test('verified Google email and UID-bound owner checks', async () => {
      await assertSucceeds(record(identity(readerEmail.toUpperCase()), item));
      await assertFails(record(identity(readerEmail, readerEmail, false), item));
      await assertFails(record(identity(readerEmail, readerEmail, true, 'password'), item));
      await assertFails(record(identity(ownerEmail, 'other-uid'), item));
      await assertFails(record(env.unauthenticatedContext().firestore(), item));
      await assertFails(record(reader, member(editorEmail)));
      await assertSucceeds(record(reader, member(readerEmail)));
    });

    await t.test('selected viewer can directly read granted list and items but not list directory, unrelated lists or catalog', async () => {
      await assertSucceeds(record(reader, produce));
      await assertSucceeds(query(reader, `${produce}/items`));
      await assertFails(query(reader, directory));
      await assertFails(record(reader, privateList));
      await assertFails(query(reader, `${privateList}/items`));
      await assertFails(query(reader, shopping));
      await assertFails(query(reader, catalog));
      await assertFails(save(reader, item));
      await assertFails(updateDoc(doc(reader, item), { checked: true }));
      await assertFails(deleteDoc(doc(reader, item)));
    });

    await t.test('selected writer can edit one list; default supermarket has its own independent level', async () => {
      await assertSucceeds(save(editor, `${produce}/items/pear`));
      await assertSucceeds(updateDoc(doc(editor, item), { quantity: '2' }));
      await assertSucceeds(query(editor, shopping));
      await assertFails(save(editor, defaultItem));
      await assertFails(save(editor, produce, { name: 'Renamed' }));
      await assertFails(save(editor, `${privateList}/items/new`));
      await assertFails(query(editor, catalog));
      if (variant === 'shared') await assertFails(record(editor, `${legacyShopping}/bread`));
    });

    await t.test('a verified legacy recipient can be converted to a namespace admin by the Firebase administrator', async () => {
      await assertFails(record(prior, defaultItem));
      await assertFails(record(obsolete, item));
      await assertFails(query(obsolete, catalog));
      await assertFails(save(owner, member('new@example.test'), deprecated('new@example.test')));
      const upgraded = { ...some(priorEmail, {}), role: 'admin' };
      await assertFails(save(owner, member(priorEmail), upgraded));
      await env.withSecurityRulesDisabled(async (context) => save(context.firestore(), member(priorEmail), upgraded));
      await assertSucceeds(save(prior, defaultItem));
      await assertSucceeds(save(prior, item));
      await assertSucceeds(save(prior, catalogItem));
      await assertSucceeds(save(prior, `${directory}/list-future`, { name: 'Future' }));
      await assertSucceeds(save(owner, `${directory}/list-future/items/pear`));
      await assertSucceeds(record(prior, `${directory}/list-future/items/pear`));
      await assertFails(record(editor, `${directory}/list-future/items/pear`));
    });

    await t.test('only the owner manages valid grants; revocation does not delete the recipient', async () => {
      await assertFails(save(owner, member('bad@example.test'), some('bad@example.test', { 'list-produce': 'admin' })));
      const inactiveEmail = 'inactive@example.test';
      await assertSucceeds(save(owner, member(inactiveEmail), some(inactiveEmail, {})));
      const inactive = identity(inactiveEmail);
      await assertSucceeds(record(inactive, member(inactiveEmail)));
      await assertFails(query(inactive, directory));
      await assertFails(record(inactive, item));
      await assertFails(record(inactive, defaultItem));
      await assertFails(record(inactive, catalogItem));
      await assertFails(save(owner, member('UPPER@example.test'), some('UPPER@example.test', { supermarket: 'write' })));
      await assertFails(save(owner, member('bad@example.test'), { ...some('bad@example.test', { supermarket: 'view' }), authUid: 'other' }));
      await assertFails(save(owner, member(ownerEmail), some(ownerEmail, { supermarket: 'view' })));
      await assertFails(deleteDoc(doc(owner, policy)));
      await assertSucceeds(save(owner, member(editorEmail), some(editorEmail, { 'list-produce': 'view' })));
      await assertFails(save(editor, item));
      await assertSucceeds(record(editor, item));
      await assertFails(deleteDoc(doc(owner, member(editorEmail))));
      if (variant === 'shared') await assertFails(save(owner, member(editorEmail), { ...some(editorEmail, {}), listCollection: legacyShopping }));
      await assertSucceeds(save(owner, member(editorEmail), some(editorEmail, {})));
      await assertFails(record(editor, item));
      assert.deepEqual((await assertSucceeds(record(editor, member(editorEmail)))).data().lists, {});
      if (variant === 'shared') await assertSucceeds(save(env.unauthenticatedContext().firestore(), 'unrelated_trip_collection/item'));
      else await assertFails(save(owner, 'unrelated_trip_collection/item'));
    });

    await t.test('admins can manage Grocery and other admins but cannot change the original owner', async () => {
      const adminEmail = 'admin@example.test';
      const secondaryEmail = 'second-admin@example.test';
      const admin = identity(adminEmail);
      const secondary = identity(secondaryEmail);
      const otherEmail = 'other-namespace@example.test';
      const asAdmin = (email, lists = {}) => ({ ...some(email, lists), role: 'admin' });
      await assertFails(save(reader, member(adminEmail), asAdmin(adminEmail)));
      await assertSucceeds(save(owner, member(adminEmail), asAdmin(adminEmail, { 'list-produce': 'view' })));
      await assertSucceeds(query(admin, directory));
      await assertSucceeds(save(admin, `${directory}/list-admin-test`, { name: 'Admin test' }));
      await assertSucceeds(save(admin, item));
      await assertSucceeds(save(admin, catalogItem));
      await assertFails(query(admin, members));
      await assertSucceeds(getDocs(buildQuery(collection(admin, members), where('listCollection', '==', shopping))));
      await assertSucceeds(record(admin, member(secondaryEmail)));
      await assertSucceeds(save(admin, member(secondaryEmail), asAdmin(secondaryEmail)));
      await assertSucceeds(save(secondary, member(readerEmail), some(readerEmail, { 'list-produce': 'view', supermarket: 'view' })));
      await assertFails(save(admin, member(ownerEmail), some(ownerEmail, {})));
      await assertFails(deleteDoc(doc(admin, member(ownerEmail))));
      await assertFails(deleteDoc(doc(admin, member(secondaryEmail))));
      await assertFails(save(admin, policy, { version: 3 }));
      if (variant === 'shared') {
        await assertSucceeds(save(owner, member(otherEmail), { ...some(otherEmail, {}), listCollection: legacyShopping }));
        await assertFails(getDocs(buildQuery(collection(admin, members), where('listCollection', '==', legacyShopping))));
        await assertFails(record(admin, member(otherEmail)));
        await assertFails(record(admin, `${legacyShopping}/bread`));
        await assertFails(save(admin, member(otherEmail), { ...some(otherEmail, {}), listCollection: legacyShopping }));
      }
      await assertSucceeds(save(secondary, member(adminEmail), some(adminEmail, { 'list-produce': 'view' })));
      await assertFails(save(admin, item));
      await assertFails(query(admin, catalog));
      await assertSucceeds(record(admin, item));
      await assertFails(record(admin, `${directory}/list-admin-test`));
    });

    if (variant === 'shared') await t.test('RV stays independent: owner-only boolean, preserved on Grocery updates, no bypass from the fallback', async () => {
      const trip = 'rv_trip_checklists/fixture-trip';
      const malformed = 'rv_trip_checklists/Fixture_trip';
      const guestEmail = 'rv-guest@example.test';
      const guest = identity(guestEmail);
      const groceryAdmin = identity(priorEmail);
      const priorRole = { ...some(priorEmail, {}), role: 'admin' };
      const grant = some(guestEmail, { 'list-produce': 'view' });
      const checklist = { checklist: { example: true } };
      const stranger = env.unauthenticatedContext().firestore();
      await assertSucceeds(save(owner, trip, checklist));
      await assertFails(record(stranger, trip));
      await assertFails(save(stranger, trip, checklist));
      await assertFails(query(owner, 'rv_trip_checklists'));
      await assertFails(save(owner, malformed, checklist));
      await assertFails(save(owner, trip, { checklist: { example: 'bad' } }));
      await assertFails(record(groceryAdmin, trip));
      await assertFails(save(groceryAdmin, member('bad-rv@example.test'), { ...some('bad-rv@example.test', {}), rvAccess: true }));
      await assertSucceeds(save(owner, member(guestEmail), grant));
      await assertFails(updateDoc(doc(groceryAdmin, member(guestEmail)), { rvAccess: true }));
      await assertSucceeds(updateDoc(doc(owner, member(guestEmail)), { rvAccess: true }));
      await assertSucceeds(save(groceryAdmin, member(guestEmail), { ...grant, role: 'admin', rvAccess: true }));
      await assertFails(save(groceryAdmin, member(guestEmail), { ...grant, role: 'admin' }));
      await assertFails(save(groceryAdmin, member(guestEmail), { ...grant, rvAccess: false }));
      await assertSucceeds(record(guest, trip));
      await assertSucceeds(save(guest, trip, checklist));
      await assertFails(updateDoc(doc(guest, member(priorEmail)), { rvAccess: true }));
      await assertFails(updateDoc(doc(owner, member(priorEmail)), { rvAccess: 'true' }));
      await assertFails(updateDoc(doc(owner, member(priorEmail)), { rvAccess: true, authUid: 'incorrect' }));
      await assertSucceeds(updateDoc(doc(owner, member(priorEmail)), { rvAccess: true }));
      await assertSucceeds(record(groceryAdmin, trip));
      await env.withSecurityRulesDisabled(async context => deleteDoc(doc(context.firestore(), policy)));
      await assertSucceeds(record(groceryAdmin, trip));
      await assertFails(save(groceryAdmin, item));
      await env.withSecurityRulesDisabled(async context => save(context.firestore(), policy, { version: 2 }));
      await assertSucceeds(updateDoc(doc(owner, member(priorEmail)), { rvAccess: false }));
      await assertFails(record(groceryAdmin, trip));
      await assertSucceeds(save(groceryAdmin, item));
      assert.deepEqual((await assertSucceeds(record(groceryAdmin, member(priorEmail)))).data(), { ...priorRole, rvAccess: false });
    });

    await t.test('previous restrictive policy cannot grant a converted v2 record broad access', async () => {
      const previous = await readFile(new URL(variant === 'shared' ? 'firestore.rules.example' : 'firestore.new-family.rules.txt', projectDir), 'utf8');
      await fetch(`http://${host}:${port}/emulator/v1/projects/${projectId}:securityRules`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rules: { files: [{ name: 'firestore.rules', content: previous }] } }),
      }).then((result) => assert.equal(result.ok, true));
      await assertFails(record(reader, item));
      await assertFails(record(prior, defaultItem));
    });
  });
}
