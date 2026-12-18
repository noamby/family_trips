const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const NONEMPTY = value => typeof value === 'string' && value.trim().length > 0;
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);

function requireValue(condition, field) {
  if (!condition) throw new Error(`Invalid itinerary field: ${field}`);
}

function texts(value, fields, path) {
  requireValue(object(value), path);
  for (const key of fields) requireValue(NONEMPTY(value[key]), `${path}.${key}`);
}

export function safeHttpsUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch (_) {
    return null;
  }
}

function link(value, path) {
  requireValue(typeof value === 'string' && safeHttpsUrl(value), path);
}

function phone(value, path) {
  requireValue(typeof value === 'string' && /^\+?[0-9]{3,20}$/.test(value), path);
}

function coordinates(value, path, optional = false) {
  if (optional && value.lat == null && value.lng == null) return;
  for (const [key, limit] of [['lat', 90], ['lng', 180]]) {
    requireValue(Number.isFinite(value[key]) && Math.abs(value[key]) <= limit, `${path}.${key}`);
  }
}

function stringList(value, path) {
  requireValue(Array.isArray(value) && value.every(NONEMPTY), path);
}

export const OPTION_IDS = ['A', 'B', 'C'];

function checkOption(option, path) {
  texts(option, ['type', 'title', 'desc'], path);
  coordinates(option, path, true);
  if (option.mapLink != null) link(option.mapLink, `${path}.mapLink`);
  if (option.foodNote != null) requireValue(NONEMPTY(option.foodNote), `${path}.foodNote`);
  if (option.places != null) {
    requireValue(Array.isArray(option.places), `${path}.places`);
    option.places.forEach((place, i) => {
      texts(place, ['name'], `${path}.places[${i}]`);
      link(place.mapLink, `${path}.places[${i}].mapLink`);
    });
  }
  for (const field of ['tags', 'wikiTopics']) stringList(option[field], `${path}.${field}`);
  texts(option.logistics, ['travelTime', 'strollerOrCarrier'], `${path}.logistics`);
  for (const key of ['rvAccess', 'clothing']) if (option.logistics[key] != null) requireValue(NONEMPTY(option.logistics[key]), `${path}.logistics.${key}`);
  stringList(option.logistics.packingList, `${path}.logistics.packingList`);
  requireValue(Array.isArray(option.gfEats), `${path}.gfEats`);
  option.gfEats.forEach((eat, i) => {
    const ep = `${path}.gfEats[${i}]`;
    texts(eat, ['name', 'type', 'note'], ep);
    coordinates(eat, ep, true);
    link(eat.mapLink, `${ep}.mapLink`);
  });
}

export function validateTrip(trip, expectedId) {
  requireValue(object(trip) && trip.version === 2 && trip.id === expectedId && typeof expectedId === 'string' && expectedId.length <= 80 && ID.test(expectedId), 'version/id');
  texts(trip, ['title', 'dateLabel'], 'trip');
  requireValue(typeof trip.mediaSync === 'boolean', 'trip.mediaSync');
  for (const key of ['transportMode', 'sourceNote']) if (trip[key] != null) requireValue(NONEMPTY(trip[key]), 'trip.' + key);
  requireValue(Array.isArray(trip.camps) && trip.camps.length > 0, 'camps');
  const seen = new Set();
  trip.camps.forEach((camp, i) => {
    const cp = `camps[${i}]`;
    texts(camp, ['id', 'shortName', 'title'], cp);
    requireValue(!seen.has(camp.id), `${cp}.id`);
    seen.add(camp.id);
    texts(camp.campSite, ['name'], `${cp}.campSite`);
    coordinates(camp.campSite, `${cp}.campSite`);
    link(camp.campSite.mapLink, `${cp}.campSite.mapLink`);
    if (camp.campSite.hospital != null) {
      texts(camp.campSite.hospital, ['name', 'address'], `${cp}.campSite.hospital`);
      link(camp.campSite.hospital.mapLink, `${cp}.campSite.hospital.mapLink`);
    }
    requireValue(Array.isArray(camp.days) && camp.days.length > 0, `${cp}.days`);
    camp.days.forEach((day, j) => {
      const dp = `${cp}.days[${j}]`;
      texts(day, ['dayLabel'], dp);
      if (day.globalIndex != null) requireValue(Number.isInteger(day.globalIndex) && day.globalIndex >= 0, `${dp}.globalIndex`);
      if (day.sharedNotes != null) stringList(day.sharedNotes, `${dp}.sharedNotes`);
      if (day.optionC != null) requireValue(day.optionB != null, `${dp}.optionB`);
      for (const key of ['optionA', 'optionB', 'optionC']) {
        if (key === 'optionA' || day[key] != null) checkOption(day[key], `${dp}.${key}`);
      }
    });
  });
  if (trip.flight != null) {
    texts(trip.flight, ['outbound', 'number', 'from', 'fromTime', 'to', 'toTime', 'mapLabel'], 'flight');
    requireValue(trip.flight.arrivalSuffix == null || typeof trip.flight.arrivalSuffix === 'string', 'flight.arrivalSuffix');
    link(trip.flight.mapLink, 'flight.mapLink');
  }
  if (trip.emergency != null) {
    texts(trip.emergency, ['label'], 'emergency');
    phone(trip.emergency.phone, 'emergency.phone');
  }
  if (trip.rental != null) {
    texts(trip.rental, ['name', 'height', 'width', 'length', 'weight', 'plate', 'fuel', 'water'], 'rental');
    link(trip.rental.mapLink, 'rental.mapLink');
    if (trip.rental.supportPhone != null) {
      texts(trip.rental, ['supportLabel', 'supportDisplay'], 'rental support');
      phone(trip.rental.supportPhone, 'rental.supportPhone');
    }
  }
  return trip;
}

export function validateManifest(manifest) {
  requireValue(object(manifest) && manifest.version === 1, 'trip index version');
  requireValue(Array.isArray(manifest.trips) && manifest.trips.length > 0, 'trip index list');
  const ids = new Set();
  for (const entry of manifest.trips) {
    texts(entry, ['id', 'label'], 'trip index entry');
    requireValue(entry.id.length <= 80 && ID.test(entry.id) && !ids.has(entry.id), 'trip index ID');
    ids.add(entry.id);
  }
  requireValue(ids.has(manifest.defaultTripId), 'default trip');
  return manifest;
}

async function getJson(url, fetchFile) {
  const response = await fetchFile(url);
  if (!response.ok) throw new Error(`Could not load itinerary data (HTTP ${response.status})`);
  return response.json();
}

export async function loadManifest(base, fetchFile = fetch) {
  return validateManifest(await getJson(new URL('trips/index.json', base), fetchFile));
}

export async function loadTrip(base, manifest, id, fetchFile = fetch) {
  if (!manifest.trips.some(entry => entry.id === id)) throw new Error('Trip not found in itinerary list');
  return validateTrip(await getJson(new URL(`trips/${id}.json`, base), fetchFile), id);
}
