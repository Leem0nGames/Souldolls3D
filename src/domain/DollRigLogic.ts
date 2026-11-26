import type { DollWeaponKind } from './types.ts';

export type DollBoneName =
  | 'root'
  | 'hips'
  | 'spine'
  | 'chest'
  | 'neck'
  | 'head'
  | 'clavicle_L'
  | 'upperArm_L'
  | 'forearm_L'
  | 'hand_L'
  | 'clavicle_R'
  | 'upperArm_R'
  | 'forearm_R'
  | 'hand_R'
  | 'thigh_L'
  | 'shin_L'
  | 'foot_L'
  | 'thigh_R'
  | 'shin_R'
  | 'foot_R';

export type DollNodeName =
  | 'rightHandNode'
  | 'leftHandNode'
  | 'headNode'
  | 'backNode';

export type DollPoseId = 'rest' | 'idle' | 'walk' | 'attack' | 'guard' | 'cast';

export type DollShieldKind =
  | 'none'
  | 'paladin_shield'
  | 'arcane_buckler'
  | 'obsidian_tower'
  | 'offhand_dagger'
  | 'offhand_grimoire';

export interface BoneSpec {
  name: DollBoneName;
  parent: DollBoneName | null;
  localPos: readonly [number, number, number];
  /** Anatomical min Euler rotation (radians) [x, y, z] */
  minRot: readonly [number, number, number];
  /** Anatomical max Euler rotation (radians) [x, y, z] */
  maxRot: readonly [number, number, number];
}

export interface NodeSocketSpec {
  name: DollNodeName;
  parentBone: DollBoneName;
  localPos: readonly [number, number, number];
  localRot: readonly [number, number, number];
}

export interface PoseSample {
  hipsOffsetY: number;
  rotations: Partial<Record<DollBoneName, readonly [number, number, number]>>;
}

/**
 * Canonical 20-bone humanoid SoulDoll skeleton in meters (total height ~1.72m).
 * Right-handed coordinates (+Y up, +Z facing camera, +X character left / viewer right).
 * Every bone sits at its exact anatomical pivot so mesh vertices match rest pose 1:1.
 */
export const DOLL_BONE_SPECS: readonly BoneSpec[] = [
  {
    name: 'root',
    parent: null,
    localPos: [0, 0, 0],
    minRot: [0, -Math.PI, 0],
    maxRot: [0, Math.PI, 0],
  },
  {
    name: 'hips',
    parent: 'root',
    localPos: [0, 0.88, 0],
    minRot: [-0.45, -0.7, -0.35],
    maxRot: [0.45, 0.7, 0.35],
  },
  {
    name: 'spine',
    parent: 'hips',
    localPos: [0, 0.13, 0],
    minRot: [-0.4, -0.55, -0.35],
    maxRot: [0.45, 0.55, 0.35],
  },
  {
    name: 'chest',
    parent: 'spine',
    localPos: [0, 0.17, 0],
    minRot: [-0.35, -0.5, -0.3],
    maxRot: [0.4, 0.5, 0.3],
  },
  {
    name: 'neck',
    parent: 'chest',
    localPos: [0, 0.21, 0],
    minRot: [-0.4, -0.5, -0.3],
    maxRot: [0.4, 0.5, 0.3],
  },
  {
    name: 'head',
    parent: 'neck',
    localPos: [0, 0.08, 0],
    minRot: [-0.55, -0.9, -0.4],
    maxRot: [0.55, 0.9, 0.4],
  },
  // Left arm chain (+X side)
  {
    name: 'clavicle_L',
    parent: 'chest',
    localPos: [0.06, 0.16, 0],
    minRot: [-0.25, -0.35, -0.25],
    maxRot: [0.25, 0.35, 0.45],
  },
  {
    name: 'upperArm_L',
    parent: 'clavicle_L',
    localPos: [0.13, -0.015, 0],
    minRot: [-2.6, -1.4, -0.45],
    maxRot: [1.1, 1.4, 2.3],
  },
  {
    name: 'forearm_L',
    parent: 'upperArm_L',
    localPos: [0, -0.25, 0],
    minRot: [-2.35, -0.55, -0.35],
    maxRot: [0.08, 0.55, 0.35],
  },
  {
    name: 'hand_L',
    parent: 'forearm_L',
    localPos: [0, -0.23, 0],
    minRot: [-0.95, -0.8, -0.7],
    maxRot: [0.95, 0.8, 0.7],
  },
  // Right arm chain (-X side)
  {
    name: 'clavicle_R',
    parent: 'chest',
    localPos: [-0.06, 0.16, 0],
    minRot: [-0.25, -0.35, -0.45],
    maxRot: [0.25, 0.35, 0.25],
  },
  {
    name: 'upperArm_R',
    parent: 'clavicle_R',
    localPos: [-0.13, -0.015, 0],
    minRot: [-2.6, -1.4, -2.3],
    maxRot: [1.1, 1.4, 0.45],
  },
  {
    name: 'forearm_R',
    parent: 'upperArm_R',
    localPos: [0, -0.25, 0],
    minRot: [-2.35, -0.55, -0.35],
    maxRot: [0.08, 0.55, 0.35],
  },
  {
    name: 'hand_R',
    parent: 'forearm_R',
    localPos: [0, -0.23, 0],
    minRot: [-0.95, -0.8, -0.7],
    maxRot: [0.95, 0.8, 0.7],
  },
  // Left leg chain (+X side)
  {
    name: 'thigh_L',
    parent: 'hips',
    localPos: [0.09, -0.04, 0],
    minRot: [-1.85, -0.6, -0.35],
    maxRot: [0.95, 0.6, 0.85],
  },
  {
    name: 'shin_L',
    parent: 'thigh_L',
    localPos: [0, -0.40, 0],
    minRot: [-0.06, -0.2, -0.15],
    maxRot: [2.25, 0.2, 0.15],
  },
  {
    name: 'foot_L',
    parent: 'shin_L',
    localPos: [0, -0.39, 0],
    minRot: [-0.75, -0.45, -0.35],
    maxRot: [0.85, 0.45, 0.35],
  },
  // Right leg chain (-X side)
  {
    name: 'thigh_R',
    parent: 'hips',
    localPos: [-0.09, -0.04, 0],
    minRot: [-1.85, -0.6, -0.85],
    maxRot: [0.95, 0.6, 0.35],
  },
  {
    name: 'shin_R',
    parent: 'thigh_R',
    localPos: [0, -0.40, 0],
    minRot: [-0.06, -0.2, -0.15],
    maxRot: [2.25, 0.2, 0.15],
  },
  {
    name: 'foot_R',
    parent: 'shin_R',
    localPos: [0, -0.39, 0],
    minRot: [-0.75, -0.45, -0.35],
    maxRot: [0.85, 0.45, 0.35],
  },
];

export const DOLL_BONE_INDEX: Record<DollBoneName, number> = DOLL_BONE_SPECS.reduce(
  (acc, spec, idx) => {
    acc[spec.name] = idx;
    return acc;
  },
  {} as Record<DollBoneName, number>
);

export const DOLL_BONE_SPEC_MAP: Record<DollBoneName, BoneSpec> = DOLL_BONE_SPECS.reduce(
  (acc, spec) => {
    acc[spec.name] = spec;
    return acc;
  },
  {} as Record<DollBoneName, BoneSpec>
);

/**
 * Attachment socket nodes parented directly to the hand, head, and chest bones.
 * - `rightHandNode`: grips main-hand weapons (+Y blade/shaft points forward along thumb/+Z when rotated +90° X).
 * - `leftHandNode`: mounts shields on outer +X forearm/hand face, with shield +Y aligned to thumb/+Z.
 */
export const DOLL_NODE_SOCKETS: readonly NodeSocketSpec[] = [
  {
    name: 'rightHandNode',
    parentBone: 'hand_R',
    localPos: [0.008, -0.055, 0.012],
    localRot: [Math.PI * 0.5, 0, 0],
  },
  {
    name: 'leftHandNode',
    parentBone: 'hand_L',
    localPos: [0.022, -0.052, 0.01],
    // Maps shield local +Z (front face) -> +X (outer left hand), shield +Y (top) -> +Z (thumb-up)
    localRot: [Math.PI * 0.5, Math.PI * 0.5, 0],
  },
  {
    name: 'headNode',
    parentBone: 'head',
    localPos: [0, 0.15, 0],
    localRot: [0, 0, 0],
  },
  {
    name: 'backNode',
    parentBone: 'chest',
    localPos: [0, 0.10, -0.105],
    localRot: [0, Math.PI, 0],
  },
];

export function computeRestBoneWorldPositions(): Record<DollBoneName, [number, number, number]> {
  const result = {} as Record<DollBoneName, [number, number, number]>;
  for (const spec of DOLL_BONE_SPECS) {
    if (!spec.parent) {
      result[spec.name] = [...spec.localPos];
    } else {
      const p = result[spec.parent];
      result[spec.name] = [
        p[0] + spec.localPos[0],
        p[1] + spec.localPos[1],
        p[2] + spec.localPos[2],
      ];
    }
  }
  return result;
}

export function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

export function clampBoneEuler(
  boneName: DollBoneName,
  rx: number,
  ry: number,
  rz: number
): [number, number, number] {
  const spec = DOLL_BONE_SPEC_MAP[boneName];
  return [
    clamp(rx, spec.minRot[0], spec.maxRot[0]),
    clamp(ry, spec.minRot[1], spec.maxRot[1]),
    clamp(rz, spec.minRot[2], spec.maxRot[2]),
  ];
}

/**
 * Normalizes up to 4 bone influences so weights are strictly non-negative and sum to 1.0.
 * Prevents mesh collapse, skewing, or shrinking from unnormalized skin weights.
 */
export function normalizeSkinWeights(
  i0: number,
  w0: number,
  i1 = 0,
  w1 = 0,
  i2 = 0,
  w2 = 0,
  i3 = 0,
  w3 = 0
): { indices: [number, number, number, number]; weights: [number, number, number, number] } {
  const safeW0 = Math.max(0, Number.isFinite(w0) ? w0 : 0);
  const safeW1 = Math.max(0, Number.isFinite(w1) ? w1 : 0);
  const safeW2 = Math.max(0, Number.isFinite(w2) ? w2 : 0);
  const safeW3 = Math.max(0, Number.isFinite(w3) ? w3 : 0);
  const sum = safeW0 + safeW1 + safeW2 + safeW3;

  if (sum <= 1e-8) {
    return { indices: [i0, 0, 0, 0], weights: [1, 0, 0, 0] };
  }

  return {
    indices: [i0, i1, i2, i3],
    weights: [safeW0 / sum, safeW1 / sum, safeW2 / sum, safeW3 / sum],
  };
}

export function getDefaultShieldForWeapon(weapon: DollWeaponKind): DollShieldKind {
  switch (weapon) {
    case 'sword_shield':
      return 'paladin_shield';
    case 'daggers':
      return 'offhand_dagger';
    case 'grimoire':
      return 'offhand_grimoire';
    case 'orb':
    case 'wand':
      return 'arcane_buckler';
    case 'hammer':
      return 'obsidian_tower';
    default:
      return 'none';
  }
}

export const WEAPON_DISPLAY_OPTIONS: ReadonlyArray<{ id: DollWeaponKind; label: string }> = [
  { id: 'sword_shield', label: 'Espada Rúnica' },
  { id: 'staff', label: 'Báculo Ígneo' },
  { id: 'spear', label: 'Lanza Voltaica' },
  { id: 'scythe', label: 'Guadaña Espectral' },
  { id: 'hammer', label: 'Martillo Rúnico' },
  { id: 'scepter', label: 'Cayado Sagrado' },
  { id: 'trident', label: 'Tridente Abisal' },
  { id: 'daggers', label: 'Dagas Gemelas' },
  { id: 'wand', label: 'Varita Arcana' },
  { id: 'bow', label: 'Arco de Viento' },
  { id: 'grimoire', label: 'Grimorio Vivo' },
  { id: 'orb', label: 'Orbe de Ki' },
];

export const SHIELD_DISPLAY_OPTIONS: ReadonlyArray<{ id: DollShieldKind; label: string }> = [
  { id: 'paladin_shield', label: 'Escudo Paladín' },
  { id: 'arcane_buckler', label: 'Broquel Arcano' },
  { id: 'obsidian_tower', label: 'Escudo Coloso' },
  { id: 'offhand_dagger', label: 'Daga Izquierda' },
  { id: 'offhand_grimoire', label: 'Grimorio Izquierdo' },
  { id: 'none', label: 'Mano Libre' },
];

export const POSE_DISPLAY_OPTIONS: ReadonlyArray<{ id: DollPoseId; label: string }> = [
  { id: 'idle', label: 'Guardia Idle' },
  { id: 'attack', label: 'Ataque' },
  { id: 'guard', label: 'Escudo / Bloqueo' },
  { id: 'cast', label: 'Conjuración' },
  { id: 'walk', label: 'Caminata' },
  { id: 'rest', label: 'Pose Base (Bind)' },
];

/**
 * Generates anatomically clamped skeletal pose rotations for a given pose & elapsed time.
 */
export function samplePoseAngles(pose: DollPoseId, time: number): PoseSample {
  if (pose === 'rest') {
    return { hipsOffsetY: 0, rotations: {} };
  }

  const breath = Math.sin(time * 2.1);
  const secondary = Math.sin(time * 2.1 - 0.5);

  if (pose === 'idle') {
    return {
      hipsOffsetY: -0.015 + breath * 0.008,
      rotations: {
        hips: [0.02, -0.12, 0],
        spine: [0.03 + breath * 0.025, 0.06, 0],
        chest: [0.02 + breath * 0.03, 0.06, 0],
        neck: [-0.02 - breath * 0.015, 0.04, 0],
        head: [0.02 + secondary * 0.02, 0.05, 0],
        // Right arm poised comfortably holding main weapon
        clavicle_R: [0, 0, -0.04],
        upperArm_R: [-0.36 + breath * 0.03, 0.14, -0.18],
        forearm_R: [-0.95 + secondary * 0.04, -0.12, 0],
        hand_R: [0.12, 0.08, -0.08],
        // Left arm poised holding shield forward/outward cleanly
        clavicle_L: [0, 0, 0.04],
        upperArm_L: [-0.38 + breath * 0.03, -0.34, 0.24],
        forearm_L: [-1.05 + secondary * 0.04, -0.24, 0],
        hand_L: [0.06, 0.14, -0.06],
        // Grounded heroic stance
        thigh_L: [-0.14, 0.12, 0.06],
        shin_L: [0.22, 0, 0],
        foot_L: [-0.08, 0, 0],
        thigh_R: [0.10, -0.10, -0.06],
        shin_R: [0.14, 0, 0],
        foot_R: [-0.22, 0, 0],
      },
    };
  }

  if (pose === 'walk') {
    const cycle = time * 4.4;
    const s = Math.sin(cycle);
    const c = Math.cos(cycle);
    return {
      hipsOffsetY: -0.028 + Math.abs(c) * 0.024,
      rotations: {
        hips: [0.05, s * 0.12, -c * 0.03],
        spine: [0.06, -s * 0.09, c * 0.02],
        chest: [0.04, -s * 0.08, 0],
        head: [-0.05, s * 0.04, 0],
        upperArm_R: [-0.28 - s * 0.42, 0.1, -0.16],
        forearm_R: [-0.72 - Math.max(0, s) * 0.28, -0.1, 0],
        hand_R: [0.08, 0, -0.05],
        upperArm_L: [-0.32 + s * 0.36, -0.24, 0.22],
        forearm_L: [-0.88 - Math.max(0, -s) * 0.24, -0.16, 0],
        hand_L: [0.05, 0.10, -0.04],
        thigh_L: [-0.12 - s * 0.52, 0.04, 0.03],
        shin_L: [Math.max(0.08, 0.35 + c * 0.48), 0, 0],
        foot_L: [-0.12 - c * 0.18, 0, 0],
        thigh_R: [-0.12 + s * 0.52, -0.04, -0.03],
        shin_R: [Math.max(0.08, 0.35 - c * 0.48), 0, 0],
        foot_R: [-0.12 + c * 0.18, 0, 0],
      },
    };
  }

  if (pose === 'attack') {
    const swing = Math.sin(time * 3.0);
    const slash = 0.5 + 0.5 * swing;
    return {
      hipsOffsetY: -0.06 + slash * 0.015,
      rotations: {
        hips: [0.10, -0.35 + slash * 0.55, 0],
        spine: [0.12, -0.18 + slash * 0.42, 0],
        chest: [0.10, -0.12 + slash * 0.32, 0],
        head: [-0.08, 0.18 - slash * 0.24, 0],
        clavicle_R: [0, -0.15 + slash * 0.25, -0.1],
        upperArm_R: [-1.45 + slash * 1.05, -0.35 + slash * 0.5, -0.45 + slash * 0.25],
        forearm_R: [-0.45 - (1 - slash) * 0.55, -0.2, 0],
        hand_R: [0.35 + slash * 0.25, 0, -0.1],
        clavicle_L: [0, -0.08, 0.08],
        upperArm_L: [-0.55, -0.42, 0.32],
        forearm_L: [-1.10, -0.28, 0],
        hand_L: [0.08, 0.15, -0.06],
        thigh_L: [-0.48, 0.16, 0.08],
        shin_L: [0.68, 0, 0],
        foot_L: [-0.18, 0, 0],
        thigh_R: [0.32, -0.14, -0.1],
        shin_R: [0.24, 0, 0],
        foot_R: [-0.35, 0, 0],
      },
    };
  }

  if (pose === 'guard') {
    return {
      hipsOffsetY: -0.055 + breath * 0.006,
      rotations: {
        hips: [0.08, 0.24, 0],
        spine: [0.08, 0.14, 0],
        chest: [0.06, 0.10, 0],
        head: [-0.06, -0.20, 0],
        // Left arm sweeps shield forward across center line with emblem facing enemy
        clavicle_L: [0, -0.18, 0.08],
        upperArm_L: [-0.74 + breath * 0.02, -0.58, 0.24],
        forearm_L: [-1.12, -0.38, 0],
        hand_L: [0.08, 0.18, -0.05],
        // Right arm tucks weapon ready behind/beside shield
        clavicle_R: [0, -0.08, -0.04],
        upperArm_R: [-0.28, 0.18, -0.32],
        forearm_R: [-1.18, -0.18, 0],
        hand_R: [0.15, 0.12, -0.08],
        thigh_L: [-0.42, 0.16, 0.1],
        shin_L: [0.58, 0, 0],
        foot_L: [-0.16, 0, 0],
        thigh_R: [0.26, -0.18, -0.1],
        shin_R: [0.28, 0, 0],
        foot_R: [-0.36, 0, 0],
      },
    };
  }

  // 'cast'
  const pulse = Math.sin(time * 3.6);
  return {
    hipsOffsetY: -0.02 + pulse * 0.014,
    rotations: {
      hips: [0.02, -0.08, 0],
      spine: [-0.04 + breath * 0.02, 0.06, 0],
      chest: [-0.06 + breath * 0.03, 0.08, 0],
      head: [-0.12 + pulse * 0.03, 0, 0],
      clavicle_R: [0, 0, -0.18],
      upperArm_R: [-1.35 + pulse * 0.08, -0.15, -0.45],
      forearm_R: [-0.62 + pulse * 0.08, -0.1, 0],
      hand_R: [0.22, 0, -0.1],
      clavicle_L: [0, 0, 0.12],
      upperArm_L: [-0.75 + pulse * 0.05, -0.35, 0.34],
      forearm_L: [-0.95, -0.22, 0],
      hand_L: [0.12, 0.12, -0.08],
      thigh_L: [-0.18, 0.1, 0.08],
      shin_L: [0.28, 0, 0],
      foot_L: [-0.1, 0, 0],
      thigh_R: [0.12, -0.1, -0.08],
      shin_R: [0.18, 0, 0],
      foot_R: [-0.24, 0, 0],
    },
  };
}
