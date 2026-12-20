export const POLICY_DOCUMENT = "grocery-policy-v2";
export const MAX_GRANTED_LISTS = 100;
export const DEFAULT_LIST_ID = "supermarket";
export const isAccessRole = (value) => value === "view" || value === "write";
export const isListId = (key) => typeof key === "string" && (key === DEFAULT_LIST_ID || /^list-[a-zA-Z0-9_.!~*'()%\-]{1,500}$/.test(key));
export const matchingNamespace = (shopping, catalog) => (shopping === "grocery_shopping_list" && catalog === "grocery_product_catalog") ||
  (shopping === "supermarket_grocery_v1_shopping_list" && catalog === "supermarket_grocery_v1_catalog");
const grantKeys = ["email", "role", "grantVersion", "listCollection", "lists", "rvAccess"];

export function resolveMembership(member, email, uid, listCollection, policyReady) {
  if (member?.email !== email) return null;
  if (member.role === "owner" && typeof uid === "string" && member.authUid === uid) return { owner: true };
  // Distinct from legacy member so older restrictive rules cannot give v2 recipients broad access.
  if (!["shared", "admin"].includes(member.role) || !policyReady || member.grantVersion !== 2 || member.listCollection !== listCollection) return null;
  if (Object.keys(member).some(key => !grantKeys.includes(key)) ||
      (Object.hasOwn(member, "rvAccess") && typeof member.rvAccess !== "boolean") || !member.lists || typeof member.lists !== "object" || Array.isArray(member.lists)) return null;
  const entries = Object.entries(member.lists).sort(([a], [b]) => a.localeCompare(b));
  if (entries.length > MAX_GRANTED_LISTS || entries.some(([id, role]) => !isListId(id) || !isAccessRole(role))) return null;
  return { owner: false, admin: member.role === "admin", lists: Object.fromEntries(entries) };
}

export const canManageGrocery = grant => Boolean(grant?.owner || grant?.admin);

// Display status only. It does not grant access to any list.
export function memberStatus(grant) {
  if (!grant) return null;
  if (grant.owner) return "owner";
  if (grant.admin) return "admin";
  return Object.values(grant.lists).includes("write") ? "editor" : "viewer";
}

export function roleForList(grant, id) {
  if (!grant || !isListId(id)) return null;
  if (canManageGrocery(grant)) return "write";
  return Object.hasOwn(grant.lists, id) ? grant.lists[id] : null;
}

export function changeListGrant({ email, listCollection, grant, listId, role }) {
  if (canManageGrocery(grant) || !isListId(listId) || (role !== "none" && !isAccessRole(role))) throw new Error("grant");
  const lists = { ...grant?.lists };
  if (role === "none") delete lists[listId];
  else lists[listId] = role;
  if (Object.keys(lists).length > MAX_GRANTED_LISTS) throw new Error("limit");
  return { email, role: "shared", grantVersion: 2, listCollection, lists };
}

// Grant or remove administrative privileges without destroying the ordinary grants.
export function changeAdminGrant({ email, listCollection, grant, enabled }) {
  if (grant?.owner || (!enabled && !grant?.admin)) throw new Error("grant");
  return { email, role: enabled ? "admin" : "shared", grantVersion: 2, listCollection, lists: { ...grant?.lists } };
}

// Do not derive this flag from Grocery roles or an editable UI field.
export function preserveRvAccess(nextGrant, existing) {
  return typeof existing?.rvAccess === "boolean" ? { ...nextGrant, rvAccess: existing.rvAccess } : nextGrant;
}
