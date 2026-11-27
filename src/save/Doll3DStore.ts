import { SPECIES_3D_MODEL_REGISTRY } from '../data/models3d.ts';
import {
  getAll3DSpeciesIds,
  parseMetaIndex,
  resolveEffective3DMeta,
  sanitizeModelScale,
  serializeMetaIndex,
  staticEntryToMeta,
  type SoulDoll3DAssignmentMeta,
  type SoulDoll3DRecord,
} from '../domain/Doll3DAssignmentLogic.ts';

const DB_NAME = 'souldolls_3d_models_v1';
const DB_VERSION = 1;
const STORE_NAME = 'species_models';
const META_INDEX_KEY = 'souldolls_3d_meta_index_v1';

const recordCache = new Map<number, SoulDoll3DRecord>();
let userMetaMap: Record<number, SoulDoll3DAssignmentMeta> = loadMetaIndexFromStorage();
const listeners = new Set<() => void>();
let initPromise: Promise<void> | null = null;

function loadMetaIndexFromStorage(): Record<number, SoulDoll3DAssignmentMeta> {
  if (typeof localStorage === 'undefined') return {};
  try {
    return parseMetaIndex(localStorage.getItem(META_INDEX_KEY));
  } catch {
    return {};
  }
}

function persistMetaIndexToStorage(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(META_INDEX_KEY, serializeMetaIndex(userMetaMap));
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

function cloneBuffer(buf?: ArrayBuffer): ArrayBuffer | undefined {
  return buf ? buf.slice(0) : undefined;
}

function cloneRecord(record: SoulDoll3DRecord): SoulDoll3DRecord {
  return {
    ...record,
    modelBytes: cloneBuffer(record.modelBytes),
    textureBytes: cloneBuffer(record.textureBytes),
    wizardMarkers: record.wizardMarkers
      ? JSON.parse(JSON.stringify(record.wizardMarkers))
      : undefined,
  };
}

function toMetaOnly(record: SoulDoll3DRecord): SoulDoll3DAssignmentMeta {
  return {
    speciesId: record.speciesId,
    source: record.source,
    format: record.format,
    modelName: record.modelName,
    containerId: record.containerId,
    weapon: record.weapon,
    shield: record.shield,
    scale: sanitizeModelScale(record.scale),
    flipFacing: Boolean(record.flipFacing),
    flipTextureY: Boolean(record.flipTextureY),
    hasCustomTexture: Boolean(record.hasCustomTexture),
    textureName: record.textureName,
    wizardMarkers: record.wizardMarkers
      ? JSON.parse(JSON.stringify(record.wizardMarkers))
      : undefined,
    updatedAt: record.updatedAt,
  };
}

function notifyListeners(): void {
  for (const listener of listeners) {
    try {
      listener();
    } catch {
      // Never abort notification fanout on a single listener failure
    }
  }
}

function openDatabase(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'speciesId' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export function initDoll3DStore(): Promise<void> {
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const db = await openDatabase();
    if (!db) return;

    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const req = store.getAll();
        req.onsuccess = () => {
          const rows = (req.result as SoulDoll3DRecord[] | undefined) ?? [];
          let changed = false;
          for (const row of rows) {
            if (typeof row?.speciesId !== 'number') continue;
            const cloned = cloneRecord(row);
            recordCache.set(cloned.speciesId, cloned);
            if (!userMetaMap[cloned.speciesId]) {
              userMetaMap[cloned.speciesId] = toMetaOnly(cloned);
              changed = true;
            }
          }
          if (changed) {
            persistMetaIndexToStorage();
            notifyListeners();
          }
          resolve();
        };
        req.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  })();

  return initPromise;
}

export function onDoll3DRegistryChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getAssigned3DSpeciesMetaMap(): Record<number, SoulDoll3DAssignmentMeta> {
  const merged: Record<number, SoulDoll3DAssignmentMeta> = {};
  for (const entry of SPECIES_3D_MODEL_REGISTRY) {
    merged[entry.speciesId] = staticEntryToMeta(entry);
  }
  for (const [key, meta] of Object.entries(userMetaMap)) {
    merged[Number(key)] = meta;
  }
  return merged;
}

export function getAllAssigned3DSpeciesIds(): number[] {
  return getAll3DSpeciesIds(userMetaMap, SPECIES_3D_MODEL_REGISTRY);
}

export function hasSpecies3DModel(speciesId: number): boolean {
  return resolveEffective3DMeta(speciesId, userMetaMap, SPECIES_3D_MODEL_REGISTRY) !== null;
}

export async function loadSpecies3DRecord(
  speciesId: number
): Promise<SoulDoll3DRecord | null> {
  await initDoll3DStore();

  const cached = recordCache.get(speciesId);
  if (cached) return cloneRecord(cached);

  const db = await openDatabase();
  if (db) {
    const idbRecord = await new Promise<SoulDoll3DRecord | null>((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(speciesId);
        req.onsuccess = () => resolve((req.result as SoulDoll3DRecord | undefined) ?? null);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
    if (idbRecord) {
      const cloned = cloneRecord(idbRecord);
      recordCache.set(speciesId, cloned);
      return cloneRecord(cloned);
    }
  }

  const staticEntry = SPECIES_3D_MODEL_REGISTRY.find((e) => e.speciesId === speciesId);
  if (!staticEntry) return null;

  const meta = staticEntryToMeta(staticEntry);
  return {
    ...meta,
    modelUrl: staticEntry.modelUrl,
    textureUrl: staticEntry.textureUrl,
  };
}

export type SaveSpecies3DInput = Omit<SoulDoll3DRecord, 'source' | 'updatedAt'>;

export async function saveSpecies3DModel(
  input: SaveSpecies3DInput
): Promise<SoulDoll3DAssignmentMeta> {
  const record: SoulDoll3DRecord = cloneRecord({
    ...input,
    scale: sanitizeModelScale(input.scale),
    source: 'user',
    updatedAt: Date.now(),
  });
  const meta = toMetaOnly(record);

  recordCache.set(record.speciesId, record);
  userMetaMap = { ...userMetaMap, [record.speciesId]: meta };
  persistMetaIndexToStorage();
  notifyListeners();

  const db = await openDatabase();
  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(cloneRecord(record));
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      } catch {
        resolve();
      }
    });
  }

  return meta;
}

export async function removeSpecies3DModel(speciesId: number): Promise<void> {
  recordCache.delete(speciesId);
  if (userMetaMap[speciesId]) {
    const next = { ...userMetaMap };
    delete next[speciesId];
    userMetaMap = next;
    persistMetaIndexToStorage();
  }
  notifyListeners();

  const db = await openDatabase();
  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).delete(speciesId);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      } catch {
        resolve();
      }
    });
  }
}

export function clearDoll3DStoreForTests(): void {
  recordCache.clear();
  userMetaMap = {};
  initPromise = null;
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.removeItem(META_INDEX_KEY);
    } catch {
      // ignore
    }
  }
  notifyListeners();
}
