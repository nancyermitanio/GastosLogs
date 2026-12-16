/**
 * Category Module
 * Household-scoped category management backed by Firestore.
 *
 * `households/{householdId}/categories/{categoryId}` is the source of truth.
 * Default categories are seeded once per household, then can be renamed,
 * recolored, archived or deleted from the Category Manager.
 *
 * A small localStorage cache keeps labels/colors available for an instant
 * first paint and to avoid re-reading categories on every dashboard load.
 */

import { db, auth } from "./firebase-config.js";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  writeBatch,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js";
import {
  COLLECTIONS,
  STORAGE_KEYS,
  DEFAULT_CATEGORIES,
  CATEGORY_FALLBACK_COLOR,
  CATEGORY_FALLBACK_ICON,
  CATEGORY_COLOR_CHOICES,
  CATEGORY_ICON_CHOICES,
  TRANSACTION_TYPES
} from "./constants.js";

const CACHE_TTL_MS = 15 * 60 * 1000;
const CACHE_VERSION = 1;

/** Legacy category values that should map onto a seed category */
const LEGACY_ALIASES = {
  healthcare: "health",
  "health care": "health",
  "transport & fuel": "transport",
  "transport and fuel": "transport",
  misc: "other",
  miscellaneous: "other",
  "food and dining": "food-dining"
};

/** In-memory cache of every category for the current household */
let categoryCache = null;
let cacheLoadedAt = 0;
let loadPromise = null;

function getHouseholdId() {
  return localStorage.getItem(STORAGE_KEYS.HOUSEHOLD_ID);
}

function getUid() {
  return auth.currentUser ? auth.currentUser.uid : null;
}

function categoriesRef(householdId) {
  return collection(db, COLLECTIONS.HOUSEHOLDS, householdId, COLLECTIONS.CATEGORIES);
}

function sortCategories(a, b) {
  const typeRank = (a.type === TRANSACTION_TYPES.INCOME ? 1 : 0) - (b.type === TRANSACTION_TYPES.INCOME ? 1 : 0);
  if (typeRank !== 0) return typeRank;
  const orderA = Number(a.order) || 0;
  const orderB = Number(b.order) || 0;
  if (orderA !== orderB) return orderA - orderB;
  return String(a.name).localeCompare(String(b.name));
}

function normalizeCategory(id, data = {}) {
  return {
    id,
    name: String(data.name || id),
    type: data.type === TRANSACTION_TYPES.INCOME ? TRANSACTION_TYPES.INCOME : TRANSACTION_TYPES.EXPENSE,
    icon: data.icon || CATEGORY_FALLBACK_ICON,
    color: data.color || CATEGORY_FALLBACK_COLOR,
    order: Number(data.order) || 0,
    system: Boolean(data.system),
    archived: Boolean(data.archived),
    createdAt: data.createdAt || null,
    createdBy: data.createdBy || null
  };
}

/** Seed definitions used as a render fallback before Firestore responds */
function seedFallback() {
  return DEFAULT_CATEGORIES.map((category, index) => ({
    ...category,
    order: index,
    system: true,
    archived: false
  }));
}

function readCache(householdId) {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.CATEGORY_CACHE);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || parsed.version !== CACHE_VERSION || parsed.householdId !== householdId) return null;
    if (!Array.isArray(parsed.items) || parsed.items.length === 0) return null;
    return parsed.items.map(item => normalizeCategory(item.id, item));
  } catch (error) {
    return null;
  }
}

function writeCache(householdId, items) {
  try {
    localStorage.setItem(STORAGE_KEYS.CATEGORY_CACHE, JSON.stringify({
      version: CACHE_VERSION,
      householdId,
      savedAt: Date.now(),
      items: items.map(({ id, name, type, icon, color, order, system, archived }) => ({
        id, name, type, icon, color, order, system, archived
      }))
    }));
  } catch (error) {
    // Storage can be unavailable (private mode); the app still works in memory.
  }
}

/**
 * Load categories for the current household.
 * Uses cache + TTL to keep Firestore reads low; seeds defaults when empty.
 * @param {Object} [options]
 * @param {boolean} [options.force] - Bypass the TTL and re-read Firestore
 * @returns {Promise<Array>} categories
 */
export async function loadCategories({ force = false } = {}) {
  const householdId = getHouseholdId();
  if (!householdId) return [];

  if (!force && categoryCache && Date.now() - cacheLoadedAt < CACHE_TTL_MS) {
    return categoryCache;
  }
  if (loadPromise) return loadPromise;

  loadPromise = (async () => {
    if (!categoryCache) {
      const cached = readCache(householdId);
      if (cached) {
        categoryCache = cached.sort(sortCategories);
        cacheLoadedAt = Date.now();
      }
    }

    try {
      const snapshot = await getDocs(categoriesRef(householdId));
      let items = snapshot.docs.map(d => normalizeCategory(d.id, d.data()));

      if (items.length === 0) {
        items = await seedDefaultCategories(householdId);
      }

      categoryCache = items.sort(sortCategories);
      cacheLoadedAt = Date.now();
      writeCache(householdId, categoryCache);
      return categoryCache;
    } catch (error) {
      // Offline or rules error: fall back to cache, otherwise seed definitions
      // so the UI still renders (without writing the cache).
      if (categoryCache) return categoryCache;
      categoryCache = seedFallback().sort(sortCategories);
      cacheLoadedAt = Date.now();
      return categoryCache;
    } finally {
      loadPromise = null;
    }
  })();

  return loadPromise;
}

/** Ensure categories are available (seeds defaults on first run) */
export async function ensureCategories() {
  return loadCategories();
}

/** Force a fresh read from Firestore */
export async function refreshCategories() {
  return loadCategories({ force: true });
}

/** Seed the default category set with a single batched write */
async function seedDefaultCategories(householdId) {
  const uid = getUid();
  if (!uid) return seedFallback();

  const batch = writeBatch(db);
  const orderByType = { expense: 0, income: 0 };
  const seeds = DEFAULT_CATEGORIES.map(seed => {
    const order = orderByType[seed.type] || 0;
    orderByType[seed.type] = order + 1;
    return { ...seed, order };
  });

  seeds.forEach(seed => {
    batch.set(doc(categoriesRef(householdId), seed.id), {
      name: seed.name,
      type: seed.type,
      icon: seed.icon,
      color: seed.color,
      order: seed.order,
      system: true,
      archived: false,
      createdBy: uid,
      createdAt: serverTimestamp()
    });
  });

  await batch.commit();
  return seeds.map(seed => normalizeCategory(seed.id, { ...seed, system: true, archived: false }));
}

/** Active categories, optionally filtered by type */
export function getCategories(type) {
  const items = categoryCache || seedFallback();
  return items
    .filter(category => !category.archived)
    .filter(category => !type || category.type === type)
    .sort(sortCategories);
}

/** Every category including archived ones */
export function getAllCategories({ includeArchived = false } = {}) {
  const items = categoryCache || seedFallback();
  return items
    .filter(category => includeArchived || !category.archived)
    .sort(sortCategories);
}

/**
 * Resolve a stored value (category id, legacy name or free text) to a
 * category definition. Always returns a usable object so old transactions
 * never render blank.
 */
export function resolveCategory(value) {
  const raw = String(value == null ? "" : value).trim();
  const items = categoryCache || seedFallback();

  if (!raw) {
    return {
      id: "",
      name: "Uncategorized",
      type: TRANSACTION_TYPES.EXPENSE,
      icon: CATEGORY_FALLBACK_ICON,
      color: CATEGORY_FALLBACK_COLOR,
      archived: false
    };
  }

  let found = items.find(category => category.id === raw)
    || items.find(category => category.name.toLowerCase() === raw.toLowerCase());

  if (!found) {
    const alias = LEGACY_ALIASES[raw.toLowerCase()];
    if (alias) found = items.find(category => category.id === alias);
  }

  return found || {
    id: raw,
    name: raw,
    type: TRANSACTION_TYPES.EXPENSE,
    icon: CATEGORY_FALLBACK_ICON,
    color: CATEGORY_FALLBACK_COLOR,
    archived: true
  };
}

export function getCategoryLabel(value) {
  return resolveCategory(value).name;
}

export function getCategoryIcon(value) {
  return resolveCategory(value).icon;
}

export function getCategoryColor(value) {
  return resolveCategory(value).color;
}

/** Slug used as a stable document id */
function slugify(name) {
  const base = String(name)
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return base || "category";
}

function assertValidName(name, type, excludeId = null) {
  const trimmed = String(name || "").trim();
  if (trimmed.length < 2) throw new Error("Category name must be at least 2 characters.");
  if (trimmed.length > 40) throw new Error("Category name must be 40 characters or less.");

  const duplicate = (categoryCache || [])
    .filter(category => category.id !== excludeId)
    .some(category => category.type === type && category.name.toLowerCase() === trimmed.toLowerCase());
  if (duplicate) throw new Error(`A ${type} category named "${trimmed}" already exists.`);
  return trimmed;
}

/** Find a free document id for a new category */
async function buildUniqueId(householdId, name) {
  const base = slugify(name);
  const taken = new Set((categoryCache || []).map(category => category.id));
  let candidate = base;
  let suffix = 2;

  while (taken.has(candidate) || (await getDoc(doc(categoriesRef(householdId), candidate))).exists()) {
    candidate = `${base}-${suffix}`;
    suffix += 1;
    if (suffix > 50) throw new Error("Could not generate a unique category id.");
  }
  return candidate;
}

/**
 * Create a category
 * @param {Object} payload - { name, type, icon, color }
 * @returns {Promise<Object>} created category
 */
export async function createCategory({ name, type, icon, color }) {
  const householdId = getHouseholdId();
  const uid = getUid();
  if (!householdId || !uid) throw new Error("Not authenticated or no household selected");

  const categoryType = type === TRANSACTION_TYPES.INCOME ? TRANSACTION_TYPES.INCOME : TRANSACTION_TYPES.EXPENSE;
  const safeName = assertValidName(name, categoryType);
  const id = await buildUniqueId(householdId, safeName);
  const order = (categoryCache || [])
    .filter(category => category.type === categoryType)
    .reduce((max, category) => Math.max(max, Number(category.order) || 0), 0) + 1;

  const data = {
    name: safeName,
    type: categoryType,
    icon: CATEGORY_ICON_CHOICES.includes(icon) ? icon : CATEGORY_FALLBACK_ICON,
    color: CATEGORY_COLOR_CHOICES.includes(color) ? color : CATEGORY_FALLBACK_COLOR,
    order,
    system: false,
    archived: false,
    createdBy: uid,
    createdAt: serverTimestamp()
  };

  await setDoc(doc(categoriesRef(householdId), id), data);

  const created = normalizeCategory(id, data);
  categoryCache = [...(categoryCache || []), created].sort(sortCategories);
  cacheLoadedAt = Date.now();
  writeCache(householdId, categoryCache);
  return created;
}

/**
 * Update a category's presentation. Type is intentionally immutable so
 * existing transactions keep a consistent ledger side.
 * @param {string} categoryId
 * @param {Object} updates - { name?, icon?, color? }
 */
export async function updateCategory(categoryId, updates) {
  const householdId = getHouseholdId();
  if (!householdId) throw new Error("No household selected");

  const existing = (categoryCache || []).find(category => category.id === categoryId);
  if (!existing) throw new Error("Category not found");

  const patch = {};

  if (updates.name !== undefined) {
    patch.name = assertValidName(updates.name, existing.type, categoryId);
  }
  if (updates.icon !== undefined) {
    patch.icon = CATEGORY_ICON_CHOICES.includes(updates.icon) ? updates.icon : existing.icon;
  }
  if (updates.color !== undefined) {
    patch.color = CATEGORY_COLOR_CHOICES.includes(updates.color) ? updates.color : existing.color;
  }

  if (Object.keys(patch).length === 0) return existing;

  await updateDoc(doc(categoriesRef(householdId), categoryId), {
    ...patch,
    updatedAt: serverTimestamp()
  });

  categoryCache = categoryCache.map(category =>
    category.id === categoryId ? { ...category, ...patch } : category
  ).sort(sortCategories);
  cacheLoadedAt = Date.now();
  writeCache(householdId, categoryCache);
  return { ...existing, ...patch };
}

/**
 * Archive or restore a category. Archived categories stay resolvable so
 * historical transactions keep their label and color.
 */
export async function setCategoryArchived(categoryId, archived) {
  const householdId = getHouseholdId();
  if (!householdId) throw new Error("No household selected");

  await updateDoc(doc(categoriesRef(householdId), categoryId), {
    archived: Boolean(archived),
    updatedAt: serverTimestamp()
  });

  categoryCache = (categoryCache || []).map(category =>
    category.id === categoryId ? { ...category, archived: Boolean(archived) } : category
  ).sort(sortCategories);
  cacheLoadedAt = Date.now();
  writeCache(householdId, categoryCache);
}

/**
 * Permanently delete an unused category.
 * Callers must block deletion when transactions still reference it; archive
 * is the safe option in that case.
 */
export async function deleteCategory(categoryId) {
  const householdId = getHouseholdId();
  if (!householdId) throw new Error("No household selected");

  await deleteDoc(doc(categoriesRef(householdId), categoryId));

  categoryCache = (categoryCache || []).filter(category => category.id !== categoryId);
  cacheLoadedAt = Date.now();
  writeCache(householdId, categoryCache);
}

/** Drop cached categories (used on sign-out / household switch) */
export function invalidateCategories() {
  categoryCache = null;
  cacheLoadedAt = 0;
  loadPromise = null;
  try {
    localStorage.removeItem(STORAGE_KEYS.CATEGORY_CACHE);
  } catch (error) {
    // ignore
  }
}
