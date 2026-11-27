import type { RigWizardMarkers } from '../engine/DollAutoRigger.ts';
import type { DollShieldKind } from './DollRigLogic.ts';
import type { DollWeaponKind } from './types.ts';

export type Model3DFormat = 'glb' | 'gltf' | 'obj' | 'procedural';
export type SoulDoll3DSource = 'user' | 'static';

export interface SoulDoll3DAssignmentMeta {
  speciesId: number;
  source: SoulDoll3DSource;
  format: Model3DFormat;
  modelName: string;
  containerId: string;
  weapon: DollWeaponKind | 'none';
  shield: DollShieldKind;
  scale: number;
  flipFacing: boolean;
  flipTextureY: boolean;
  hasCustomTexture: boolean;
  textureName?: string;
  wizardMarkers?: RigWizardMarkers;
  updatedAt: number;
}

export interface SoulDoll3DRecord extends SoulDoll3DAssignmentMeta {
  modelBytes?: ArrayBuffer;
  textureBytes?: ArrayBuffer;
  textureMimeType?: string;
  modelUrl?: string;
  textureUrl?: string;
}

export interface StaticSoulDoll3DEntry {
  speciesId: number;
  label: string;
  format: Model3DFormat;
  modelUrl?: string;
  textureUrl?: string;
  containerId?: string;
  weapon?: DollWeaponKind | 'none';
  shield?: DollShieldKind;
  scale?: number;
  flipFacing?: boolean;
  flipTextureY?: boolean;
  wizardMarkers?: RigWizardMarkers;
}

export const MIN_3D_SPECIES_SCALE = 0.5;
export const MAX_3D_SPECIES_SCALE = 1.8;

export function sanitizeModelScale(scale: number | undefined): number {
  if (typeof scale !== 'number' || !Number.isFinite(scale)) return 1;
  return Math.max(MIN_3D_SPECIES_SCALE, Math.min(MAX_3D_SPECIES_SCALE, Number(scale.toFixed(2))));
}

export function inferModelFormatFromFilename(fileName: string): 'glb' | 'gltf' | 'obj' {
  const lower = fileName.trim().toLowerCase();
  if (lower.endsWith('.obj')) return 'obj';
  if (lower.endsWith('.gltf')) return 'gltf';
  return 'glb';
}

export function staticEntryToMeta(entry: StaticSoulDoll3DEntry): SoulDoll3DAssignmentMeta {
  return {
    speciesId: entry.speciesId,
    source: 'static',
    format: entry.format,
    modelName: entry.label,
    containerId: entry.containerId ?? 'cuerpo_paladin',
    weapon: entry.weapon ?? 'sword_shield',
    shield: entry.shield ?? 'paladin_shield',
    scale: sanitizeModelScale(entry.scale),
    flipFacing: Boolean(entry.flipFacing),
    flipTextureY: Boolean(entry.flipTextureY),
    hasCustomTexture: Boolean(entry.textureUrl),
    textureName: entry.textureUrl ? entry.textureUrl.split('/').pop() : undefined,
    wizardMarkers: entry.wizardMarkers,
    updatedAt: 0,
  };
}

export function resolveEffective3DMeta(
  speciesId: number,
  userMetaMap: Record<number, SoulDoll3DAssignmentMeta>,
  staticRegistry: readonly StaticSoulDoll3DEntry[]
): SoulDoll3DAssignmentMeta | null {
  const userMeta = userMetaMap[speciesId];
  if (userMeta) return userMeta;

  const staticEntry = staticRegistry.find((e) => e.speciesId === speciesId);
  return staticEntry ? staticEntryToMeta(staticEntry) : null;
}

export function isSpecies3DAssigned(
  speciesId: number,
  userMetaMap: Record<number, SoulDoll3DAssignmentMeta>,
  staticRegistry: readonly StaticSoulDoll3DEntry[]
): boolean {
  return resolveEffective3DMeta(speciesId, userMetaMap, staticRegistry) !== null;
}

export function getAll3DSpeciesIds(
  userMetaMap: Record<number, SoulDoll3DAssignmentMeta>,
  staticRegistry: readonly StaticSoulDoll3DEntry[]
): number[] {
  const ids = new Set<number>();
  for (const key of Object.keys(userMetaMap)) {
    const id = Number(key);
    if (Number.isInteger(id) && id > 0) ids.add(id);
  }
  for (const entry of staticRegistry) {
    ids.add(entry.speciesId);
  }
  return Array.from(ids).sort((a, b) => a - b);
}

export function format3DAssignmentBadge(meta: SoulDoll3DAssignmentMeta): string {
  const fmt = meta.format === 'procedural' ? 'Base' : meta.format.toUpperCase();
  return `3D · ${fmt}`;
}

export function serializeMetaIndex(
  map: Record<number, SoulDoll3DAssignmentMeta>
): string {
  return JSON.stringify(map);
}

export function parseMetaIndex(
  raw: string | null
): Record<number, SoulDoll3DAssignmentMeta> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Record<number, SoulDoll3DAssignmentMeta> = {};
    for (const [k, v] of Object.entries(parsed)) {
      const id = Number(k);
      if (!Number.isInteger(id) || id <= 0 || !v || typeof v !== 'object') continue;
      const item = v as Partial<SoulDoll3DAssignmentMeta>;
      if (typeof item.modelName !== 'string' || typeof item.format !== 'string') continue;
      out[id] = {
        speciesId: id,
        source: item.source === 'static' ? 'static' : 'user',
        format:
          item.format === 'glb' ||
          item.format === 'gltf' ||
          item.format === 'obj' ||
          item.format === 'procedural'
            ? item.format
            : 'procedural',
        modelName: item.modelName,
        containerId: typeof item.containerId === 'string' ? item.containerId : 'cuerpo_paladin',
        weapon: (item.weapon as DollWeaponKind | 'none') ?? 'sword_shield',
        shield: (item.shield as DollShieldKind) ?? 'paladin_shield',
        scale: sanitizeModelScale(item.scale),
        flipFacing: Boolean(item.flipFacing),
        flipTextureY: Boolean(item.flipTextureY),
        hasCustomTexture: Boolean(item.hasCustomTexture),
        textureName: typeof item.textureName === 'string' ? item.textureName : undefined,
        wizardMarkers: item.wizardMarkers,
        updatedAt: typeof item.updatedAt === 'number' ? item.updatedAt : Date.now(),
      };
    }
    return out;
  } catch {
    return {};
  }
}
