import { SEED_CARS } from './data.js';
import { OLD_DETAILS } from './oldDetails.js';
import { syncToRemote } from './sync.js';
import { getCollection, removeCharacterItems } from './tracker.js';

const CUSTOM_KEY    = 'cars_custom_characters';
const OVERRIDES_KEY = 'cars_character_overrides';

function getCustom() {
  try { return JSON.parse(localStorage.getItem(CUSTOM_KEY) || '[]'); }
  catch { return []; }
}

function getOverrides() {
  try { return JSON.parse(localStorage.getItem(OVERRIDES_KEY) || '{}'); }
  catch { return {}; }
}

/** Saved changes to a built-in character, minus any copy of a detail that has since been corrected */
function overrideFor(id, overrides) {
  const { detailsChecked, ...saved } = overrides[id] || {};
  if (detailsChecked) return saved;
  for (const [field, old] of Object.entries(OLD_DETAILS[id] || {})) {
    if (JSON.stringify(saved[field]) === JSON.stringify(old)) delete saved[field];
  }
  return saved;
}

const isEmpty = (c, collection) =>
  !c.profileImage && !(c.images && c.images.length) && !(collection[c.id]?.items?.length);

/** Same name (ignoring a trailing "#63") and same racing number */
function identityKey(c) {
  const name = (c.name || '').toLowerCase().replace(/#\s*\d+\s*$/, '').trim();
  return `${name}|${c.number || ''}`;
}

/**
 * Return all characters: seed (with overrides applied) + custom.
 * A custom entry that shares its id with a seed character is the same character, so the
 * two are combined. Other look-alikes are only left out when they hold no photos and no
 * die-casts: two characters can share a name (Bubba Wheelhouse #84 and #63), and an entry
 * with data in it must never disappear.
 */
export function getAllCharacters() {
  const overrides  = getOverrides();
  const customs    = getCustom();
  const collection = getCollection();
  const customById = new Map(customs.map(c => [c.id, c]));

  const seeds = SEED_CARS.map(seed => {
    const custom = customById.get(seed.id);
    const merged = { ...seed, ...overrideFor(seed.id, overrides) };
    if (custom) {
      if (!merged.images?.length) merged.images = custom.images;
      if (!merged.profileImage) merged.profileImage = custom.profileImage;
    }
    return { ...merged, id: seed.id, isCustom: false, images: [...(merged.images || [])], movies: [...(merged.movies || [])] };
  });

  const seedIds = new Set(SEED_CARS.map(c => c.id));
  const others  = customs.filter(c => !seedIds.has(c.id));
  const kept    = new Set([...seeds, ...others.filter(c => !isEmpty(c, collection))].map(identityKey));
  const visible = others.filter(c => {
    if (!isEmpty(c, collection)) return true;
    const key = identityKey(c);
    if (kept.has(key)) return false;
    kept.add(key);
    return true;
  });
  return [...seeds, ...visible];
}

/** An existing character with the same name and number, if any */
export function findSameCharacter(name, number) {
  const key = identityKey({ name, number });
  return getAllCharacters().find(c => identityKey(c) === key) || null;
}

/** Single character by id */
export function getCharacter(id) {
  return getAllCharacters().find(c => c.id === id) || null;
}

/** Save a character.
 *  - Custom chars (isCustom:true) are stored in the custom list.
 *  - Seed chars have their fields stored as overrides.
 */
export function saveCharacter(char) {
  const isSeed = SEED_CARS.some(c => c.id === char.id);

  if (isSeed) {
    // Store only the editable fields as an override
    const overrides = getOverrides();
    const { id, ...fields } = char;
    overrides[id] = { ...fields, detailsChecked: true };
    localStorage.setItem(OVERRIDES_KEY, JSON.stringify(overrides));
    syncToRemote(OVERRIDES_KEY);
  } else {
    const customs = getCustom().filter(c => c.id !== char.id);
    customs.push({ ...char, isCustom: true });
    localStorage.setItem(CUSTOM_KEY, JSON.stringify(customs));
    syncToRemote(CUSTOM_KEY);
  }
}

/** Delete a custom character and its tracked die-casts (seed chars cannot be deleted). */
export function deleteCharacter(id) {
  const isSeed = SEED_CARS.some(c => c.id === id);
  if (isSeed) return false;
  const customs = getCustom().filter(c => c.id !== id);
  localStorage.setItem(CUSTOM_KEY, JSON.stringify(customs));
  syncToRemote(CUSTOM_KEY);
  removeCharacterItems(id);
  return true;
}

/** Generate a URL-safe slug from a name, avoiding collisions */
export function slugify(name) {
  let base = name.toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  const all = [...SEED_CARS, ...getCustom()].map(c => c.id);
  if (!all.includes(base)) return base;
  let i = 2;
  while (all.includes(`${base}-${i}`)) i++;
  return `${base}-${i}`;
}

/** Resolve the primary display image src for a character.
 *  Priority: profileImage > first gallery image > legacy image field (only if URL) > null */
export function resolveImage(char) {
  // Explicit profile picture selection
  if (char.profileImage) return char.profileImage;
  // Check gallery images first (Supabase URLs)
  if (char.images && char.images.length > 0) return char.images[0];
  // Legacy image field — only use if it's a data URI or remote URL
  if (char.image && (char.image.startsWith('data:') || char.image.startsWith('http'))) {
    return char.image;
  }
  return null;
}

/** Return all gallery image URLs for a character (Supabase + legacy combined) */
export function resolveGallery(char) {
  const urls = [];
  // Add Supabase gallery images
  if (char.images && char.images.length > 0) {
    urls.push(...char.images);
  }
  // Add legacy image only if it's a data URI or remote URL (skip local filenames)
  if (char.image && (char.image.startsWith('data:') || char.image.startsWith('http'))) {
    if (!urls.includes(char.image)) urls.push(char.image);
  }
  return urls;
}
