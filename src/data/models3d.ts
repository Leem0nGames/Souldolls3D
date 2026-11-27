import type { StaticSoulDoll3DEntry } from '../domain/Doll3DAssignmentLogic.ts';

export const CANONICAL_DOLL_3D_HEIGHT_M = 1.68;

/**
 * Static registry of SoulDolls already bundled with 3D models under /public/assets/models/.
 * Runtime user assignments calibrated in Sprite Studio → Rig 3D live in Doll3DStore (IndexedDB)
 * and automatically override matching speciesId entries here.
 */
export const SPECIES_3D_MODEL_REGISTRY: readonly StaticSoulDoll3DEntry[] = [];

export function getStaticSoulDoll3D(speciesId: number): StaticSoulDoll3DEntry | null {
  return SPECIES_3D_MODEL_REGISTRY.find((entry) => entry.speciesId === speciesId) ?? null;
}

/**
 * Converts a BattleScene 2D sprite billboard height into the uniform scale factor
 * needed for a normalized 1.68m DollRig3D to match the arena silhouette cleanly.
 */
export function computeBattleDoll3DScale(spriteScale: number, customScale = 1): number {
  const safeSpriteScale = Number.isFinite(spriteScale) && spriteScale > 0 ? spriteScale : 1.6;
  const safeCustom = Number.isFinite(customScale)
    ? Math.max(0.25, Math.min(3.0, customScale))
    : 1;
  // Standard 256px sprite sheets occupy ~86% of billboard vertical height.
  const targetHeightM = safeSpriteScale * 0.86;
  return Math.max(0.15, (targetHeightM / CANONICAL_DOLL_3D_HEIGHT_M) * safeCustom);
}

/**
 * Computes world-space Y rotation (radians) so a DollRig3D (local forward +Z)
 * faces directly from `fromPos` toward `toPos`.
 */
export function computeBattleDoll3DFacingYaw(
  fromPos: { x: number; z: number },
  toPos: { x: number; z: number }
): number {
  const dx = toPos.x - fromPos.x;
  const dz = toPos.z - fromPos.z;
  if (dx * dx + dz * dz < 1e-8) return 0;
  return Math.atan2(dx, dz);
}
