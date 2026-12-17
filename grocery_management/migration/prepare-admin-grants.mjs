// Pure preview: no credentials, project access, writes, or live effects.
import { matchingNamespace, preserveRvAccess } from '../src/grocery-access.js';

export function prepareExistingAdminGrants({ listCollection, catalogCollection, recipientEmails, memberRecords, ownerEmail, ownerUid }) {
  if (!matchingNamespace(listCollection, catalogCollection)) throw new Error('Unrecognized namespace');
  const normalizedEmail = email => typeof email === 'string' && email.length <= 254 && email === email.toLowerCase() && /^[^\s/@]+@[^\s/@]+[.][^\s/@]+$/.test(email);
  if (!(memberRecords instanceof Map) || !Array.isArray(recipientEmails) || recipientEmails.length !== 2 ||
      new Set(recipientEmails).size !== 2 || recipientEmails.some(email => !normalizedEmail(email) || email === ownerEmail)) {
    throw new Error('Expected two distinct, verified recipient IDs separate from the owner');
  }
  const owner = memberRecords.get(ownerEmail);
  if (!normalizedEmail(ownerEmail) || typeof ownerUid !== 'string' || !ownerUid || !owner ||
      owner.email !== ownerEmail || owner.authUid !== ownerUid || owner.role !== 'owner') throw new Error('Owner record does not match verified owner identity');
  const legacy = [...memberRecords].filter(([, data]) => data?.role === 'member');
  if (legacy.length !== 2 || legacy.some(([id, data]) => !recipientEmails.includes(id) || data.email !== id ||
      Object.keys(data).some(key => !['email', 'role', 'access', 'listCollection', 'rvAccess'].includes(key)) ||
      (Object.hasOwn(data, 'rvAccess') && typeof data.rvAccess !== 'boolean') ||
      (Object.hasOwn(data, 'listCollection') && data.listCollection !== listCollection))) {
    throw new Error('Live legacy roster does not match the approved migration');
  }
  return recipientEmails.map(email => ({
    path: `grocery_access_members/${email}`,
    before: { ...memberRecords.get(email) },
    grant: preserveRvAccess({ email, role: 'admin', grantVersion: 2, listCollection, lists: {} }, memberRecords.get(email)),
  }));
}
