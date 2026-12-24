import { readWorkspaceRegistry, validateWorkspaceConfig } from '../../shared/firebase-workspace-registry.js';

export const SELECTED_TRIP_PROJECT = 'rv_cloud_project';
export const TRIP_CONFIG_KEY = 'rv_family_firebase_config_v1';

function readTripProject(storage) {
  try {
    const raw = storage.getItem(TRIP_CONFIG_KEY);
    return raw === null ? null : validateWorkspaceConfig(JSON.parse(raw));
  } catch (_) { return null; }
}

export function findTripProject(storage, selected = null) {
  const own = readTripProject(storage);
  if (own && (selected === null || own.projectId === selected)) return own;
  try {
    const previous = readWorkspaceRegistry(storage);
    return previous.entries.find(entry => entry.config.projectId === (selected ?? previous.active))?.config ?? null;
  } catch (_) { return null; }
}

export function saveTripProject(storage, json) {
  const doc = JSON.parse(json);
  if (doc?.type === 'service_account' || doc?.private_key || doc?.privateKey || doc?.client_secret) throw Error('Use web app configuration, not credentials.');
  const config = validateWorkspaceConfig(doc);
  storage.setItem(TRIP_CONFIG_KEY, JSON.stringify(config));
  storage.setItem(SELECTED_TRIP_PROJECT, config.projectId);
  return config;
}
