import { matchingNamespace } from '../grocery-access.js';

export const WORKSPACES_KEY = 'grocery_workspaces_v1';
export const LEGACY_CONFIG_KEY = 'grocery_custom_firebase_config';
export const LEGACY_COLLECTIONS_KEY = 'grocery_custom_collections';
export const DEFAULT_COLLECTIONS = Object.freeze({ shopping: 'grocery_shopping_list', catalog: 'grocery_product_catalog' });

export function validateWorkspaceConfig(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('הגדרות הפרויקט אינן תקינות.');
  const { projectId, apiKey, appId } = raw;
  if (typeof projectId !== 'string' || !/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(projectId) ||
      typeof apiKey !== 'string' || !/^[A-Za-z0-9_-]{20,128}$/.test(apiKey) ||
      (appId != null && (typeof appId !== 'string' || !/^1:\d{1,20}:web:[0-9a-f]{4,80}$/i.test(appId)))) {
    throw new Error('נדרשים פרטי פרויקט Firebase תקינים.');
  }
  const authDomain = `${projectId}.firebaseapp.com`;
  if (raw.authDomain != null && raw.authDomain !== authDomain) throw new Error('דומיין ההתחברות אינו הדומיין הרשמי של הפרויקט הזה.');
  return { apiKey, projectId, authDomain, ...(appId == null ? {} : { appId }) };
}

function storedCollections(raw) {
  if (!raw || typeof raw !== 'object') throw new Error('לא ניתן לזהות את נתיבי הרשימה והקטלוג.');
  const name = value => {
    const path = typeof value === 'string' ? value.trim() : '';
    if (!path || path.includes('/') || path === '.' || path === '..' || /^__.*__$/.test(path) || new TextEncoder().encode(path).length > 1500) {
      throw new Error('שם אוסף Firebase אינו תקין.');
    }
    return path;
  };
  const shopping = name(raw.shopping), catalog = name(raw.catalog);
  if (shopping === catalog || [shopping, catalog].some(path => ['grocery_access_members', 'grocery_list_groups'].includes(path))) {
    throw new Error('נתיבי הקניות מתנגשים עם הגדרות החיבור.');
  }
  return { shopping, catalog };
}

export function workspacePresentation(raw) {
  const label = typeof raw?.label === 'string' ? raw.label.trim().replace(/\s+/g, ' ').slice(0, 60) : '';
  const native = raw?.native;
  if (native != null && (typeof native !== 'object' || Array.isArray(native) ||
      typeof native.appId !== 'string' || !/^1:\d{1,20}:android:[0-9a-f]{4,80}$/i.test(native.appId) ||
      typeof native.apiKey !== 'string' || !/^[A-Za-z0-9_-]{20,128}$/.test(native.apiKey))) {
    throw new Error('הגדרות Android של הפרויקט אינן תקינות.');
  }
  return { ...(label ? { label } : {}), ...(native ? { native: { appId: native.appId, apiKey: native.apiKey } } : {}) };
}

function readEntry(entry) {
  if (!['previous', 'manual', 'link'].includes(entry?.source)) throw new Error('החיבור השמור אינו תקין.');
  return { config: validateWorkspaceConfig(entry.config), collections: storedCollections(entry.collections), source: entry.source, ...workspacePresentation(entry) };
}

export function readWorkspaceRegistry(storage) {
  const current = storage.getItem(WORKSPACES_KEY);
  if (current != null) {
    const registry = JSON.parse(current);
    if (registry?.version !== 1 || !Array.isArray(registry.entries)) throw new Error('לא ניתן לקרוא את רשימת החיבורים השמורה.');
    const entries = registry.entries.map(readEntry);
    if (new Set(entries.map(entry => entry.config.projectId)).size !== entries.length ||
        (entries.length ? !entries.some(entry => entry.config.projectId === registry.active) : registry.active !== null)) {
      throw new Error('רשימת החיבורים השמורה אינה תקינה.');
    }
    return { version: 1, active: registry.active, entries };
  }
  const raw = storage.getItem(LEGACY_CONFIG_KEY);
  if (raw === null) return { version: 1, active: null, entries: [] };
  const config = validateWorkspaceConfig(JSON.parse(raw));
  const paths = storage.getItem(LEGACY_COLLECTIONS_KEY);
  const collections = paths == null ? { ...DEFAULT_COLLECTIONS } : storedCollections(JSON.parse(paths));
  return { version: 1, active: config.projectId, entries: [{ config, collections, source: 'previous' }] };
}

export function saveWorkspaceRegistry(storage, registry) {
  storage.setItem(WORKSPACES_KEY, JSON.stringify(registry));
}

export function decodeSetupWorkspace(raw) {
  if (raw?.version === 1) {
    const config = validateWorkspaceConfig(raw.config);
    const collections = storedCollections(raw.collections);
    if (!matchingNamespace(collections.shopping, collections.catalog)) throw new Error('קישור ההגדרה מכיל נתיבים שאינם נתמכים.');
    return { config, collections, ...workspacePresentation(raw) };
  }
  return { config: validateWorkspaceConfig(raw), collections: { ...DEFAULT_COLLECTIONS }, ...workspacePresentation(raw) };
}

export function encodeSetupWorkspace(entry) {
  const config = validateWorkspaceConfig(entry.config);
  const collections = storedCollections(entry.collections);
  if (!matchingNamespace(collections.shopping, collections.catalog)) throw new Error('לא ניתן ליצור קישור עבור נתיבי Firebase אלה.');
  const presentation = workspacePresentation(entry);
  if (collections.shopping === DEFAULT_COLLECTIONS.shopping && !Object.keys(presentation).length) return config;
  return { version: 1, config, collections, ...presentation };
}

export function upsertWorkspace(registry, entry, { replace = false } = {}) {
  const valid = readEntry(entry);
  const id = valid.config.projectId;
  const existing = registry.entries.find(value => value.config.projectId === id);
  if (!existing) return { ...registry, active: id, entries: [...registry.entries, valid] };
  const samePaths = existing.collections.shopping === valid.collections.shopping && existing.collections.catalog === valid.collections.catalog;
  if (!samePaths || (!replace && (existing.config.apiKey !== valid.config.apiKey ||
      (existing.config.appId && valid.config.appId && existing.config.appId !== valid.config.appId)))) {
    throw new Error('החיבור הזה כבר שמור עם הגדרות אחרות. החיבור הקיים לא השתנה.');
  }
  if (!replace) {
    const metadata = workspacePresentation({ native: existing.native ?? valid.native, label: existing.label ?? valid.label });
    return { ...registry, active: id, entries: registry.entries.map(value => value === existing ? { ...value, ...metadata } : value) };
  }
  return { ...registry, active: id, entries: registry.entries.map(value => value === existing ? { ...valid, source: existing.source } : value) };
}
