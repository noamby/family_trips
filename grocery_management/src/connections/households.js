import { DEFAULT_LIST_ID, isListId, matchingNamespace, roleForList } from '../sharing/access.js';
import { cleanDisplayText } from '../grocery-text.js';

export const MAX_HOUSEHOLDS = 8;
export const projectIdValid = value => typeof value === 'string' && /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(value);
export const householdLabel = project => cleanDisplayText(project?.label).slice(0, 60) || project?.id || '';

export function householdEntries(project, grant, lists, accountKey) {
  if (!projectIdValid(project?.id) || !matchingNamespace(project.shopping, project.catalog) || !grant) return [];
  const known = new Set();
  return lists.flatMap(list => {
    if (!isListId(list?.id) || known.has(list.id)) return [];
    const name = list.id === DEFAULT_LIST_ID ? 'סופר' : cleanDisplayText(list.name).slice(0, 100);
    const role = roleForList(grant, list.id);
    if (!name || !role) return [];
    known.add(list.id);
    return [{ projectId: project.id, namespace: project.shopping, listId: list.id, name, role, household: householdLabel(project), sharer: list.sharer || null, count: list.count, accountKey, own: grant.owner === true || grant.admin === true }];
  });
}

// Only independent authorized watches can publish summaries. Closing a project
// invalidates every pending notification for it. Summaries never contain items.
export function createHouseholdDirectory(onChange) {
  const active = new Map();
  const changed = () => onChange([...active.values()].flatMap(value => value.rows));
  return {
    open(project) {
      if (!projectIdValid(project?.id)) throw new Error('Invalid household');
      const current = { rows: [], signature: "[]" };
      active.set(project.id, current);
      changed();
      return {
        update(grant, lists, accountKey) {
          if (active.get(project.id) !== current) return;
          const rows = householdEntries(project, grant, lists, accountKey);
          const signature = JSON.stringify(rows);
          if (signature === current.signature) return;
          current.rows = rows;
          current.signature = signature;
          changed();
        },
        close() {
          if (active.get(project.id) !== current) return;
          active.delete(project.id);
          changed();
        },
      };
    },
    closeAll() { active.clear(); changed(); },
  };
}

// Address labels are local display hints, never identity assertions. Use the
// actual project ID as a secondary label when two household labels collide.
export function renderHouseholdDirectory(container, rows, { currentProject, currentList, onSelect } = {}) {
  const projects = new Map();
  for (const entry of rows) {
    if (!projects.has(entry.projectId)) projects.set(entry.projectId, []);
    projects.get(entry.projectId).push(entry);
  }
  const details = container.closest('details');
  if (details) details.hidden = projects.size < 2;
  const doc = container.ownerDocument;
  const focused = doc.activeElement?.dataset?.householdKey;
  const nodes = [];
  const sorted = [...projects].sort(([idA,a],[idB,b]) => Number(b[0].own)-Number(a[0].own) ||
    a[0].household.localeCompare(b[0].household,'he') || idA.localeCompare(idB));
  for (const [projectId, entries] of sorted) {
    const group = doc.createElement('section');
    const title = doc.createElement('h3');
    const name = doc.createElement('bdi');
    name.textContent = entries[0].household;
    title.append(entries[0].own ? 'שלי · ' : 'שותף איתי · ', name);
    if (entries[0].household !== projectId) {
      const project = doc.createElement('bdi');
      project.className = 'grocery-household-project';
      project.textContent = projectId;
      title.append(project);
    }
    group.append(title);
    const list = doc.createElement('ul');
    for (const entry of entries) {
      const item = doc.createElement('li');
      const button = doc.createElement('button');
      button.type = 'button';
      button.dataset.householdKey = `${projectId}:${entry.listId}`;
      button.className = 'grocery-household-list';
      const label = doc.createElement('bdi');
      label.textContent = entry.name;
      const status = doc.createElement('span');
      status.textContent = entry.role === 'write' ? 'צפייה ועריכה' : 'צפייה בלבד';
      if (projectId === currentProject && entry.listId === currentList) button.setAttribute('aria-current', 'true');
      button.append(label, status);
      button.addEventListener('click', () => onSelect?.(entry));
      item.append(button);
      list.append(item);
    }
    group.append(list);
    nodes.push(group);
  }
  container.replaceChildren(...nodes);
  if (focused) [...container.querySelectorAll('button')].find(node => node.dataset.householdKey === focused)?.focus({ preventScroll: true });
}

// Only fetch the holder's opted-in Google photo, never an arbitrary URL or a
// lookup by another person's email. The host and path are strictly restricted.
export function googleAvatarUrl(value) {
  if (typeof value !== 'string' || value.length > 640) return '';
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.hostname !== 'lh3.googleusercontent.com' || url.port || url.username || url.password ||
        url.search || url.hash || !/^\/(?:a|a-)\/[A-Za-z0-9_=-]+$/.test(url.pathname)) return '';
    return url.href;
  } catch { return ''; }
}

export function createGroceryAvatar(doc, name, photo) {
  const avatar = doc.createElement('span');
  avatar.className = 'grocery-person-avatar';
  avatar.setAttribute('aria-hidden', 'true');
  const fallback = doc.createElement('span');
  fallback.textContent = Array.from(cleanDisplayText(name))[0]?.toUpperCase() || '•';
  avatar.append(fallback);
  const url = googleAvatarUrl(photo);
  if (url) {
    const picture = doc.createElement('img');
    picture.alt = '';
    picture.loading = 'lazy';
    picture.referrerPolicy = 'no-referrer';
    picture.addEventListener('load', () => { fallback.hidden = true; });
    picture.addEventListener('error', () => { picture.remove(); fallback.hidden = false; });
    picture.src = url;
    avatar.append(picture);
  }
  return avatar;
}

// Both clients key the tab by the Firebase project as well as its list ID.
export const cloudListKey = (projectId, listId) => `${projectId}:${listId}`;

export function readListSharer(data) {
  const initial = data?.initial;
  return typeof initial === 'string' && /^[a-zא-ת]$/.test(initial)
    ? { label: initial.toLocaleUpperCase() } : null;
}

export function renderListSharer(slot, entry) {
  if (!entry || entry.own) {
    slot.hidden = true;
    slot.replaceChildren();
    return '';
  }
  const actor = entry.sharer;
  const label = actor?.label ? `שותף על ידי ${actor.label}` : 'רשימה ששותפה איתי';
  slot.hidden = false;
  slot.title = label;
  const key = label + ':' + (actor?.photo || '');
  if (slot.dataset.rendered !== key || !slot.firstElementChild) {
    const avatar = createGroceryAvatar(slot.ownerDocument, actor?.label || '', actor?.photo);
    if (!actor?.label) {
      const svg = slot.ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('viewBox', '0 0 24 24');
      const path = slot.ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d', 'M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21v-2a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v2');
      svg.append(path); avatar.replaceChildren(svg);
    }
    slot.replaceChildren(avatar);
    slot.dataset.rendered = key;
  }
  return label;
}

export function remainingFromTotals(total, checked) {
  if (!Number.isSafeInteger(total) || !Number.isSafeInteger(checked) || checked < 0 || total < checked) return null;
  return total - checked;
}

// The same badge vocabulary in both apps. A real zero is always a number.
export function applyShoppingCount(badge, count) {
  const exact = Number.isSafeInteger(count) && count >= 0;
  const unavailable = count === null;
  badge.textContent = exact ? String(count) : unavailable ? '·' : '…';
  badge.dataset.countState = exact ? 'ready' : unavailable ? 'unavailable' : 'loading';
  const label = exact ? `${count} לקנייה` : unavailable ? 'הספירה אינה זמינה כרגע' : 'טוען ספירה';
  badge.title = label;
  return label;
}
