import * as THREE from 'three';
import { getBodyContainer } from '../data/containers.ts';
import {
  clampBoneEuler,
  computeRestBoneWorldPositions,
  DOLL_BONE_INDEX,
  DOLL_BONE_SPECS,
  DOLL_NODE_SOCKETS,
  normalizeSkinWeights,
  samplePoseAngles,
  type DollBoneName,
  type DollNodeName,
  type DollPoseId,
  type DollShieldKind,
} from '../domain/DollRigLogic.ts';
import type { DollWeaponKind } from '../domain/types.ts';
import { hexToNumber, PALETTE } from '../gfx/Palette.ts';
import { buildShield3D, buildWeapon3D, type BuiltEquipment3D } from './DollWeapons3D.ts';

export interface SkinGeometryValidationResult {
  valid: boolean;
  vertexCount: number;
  invalidWeightVertices: number;
  invalidIndexVertices: number;
  nonFiniteVertices: number;
  maxWeightError: number;
}

/**
 * Validates that every vertex in a skinned BufferGeometry has finite coordinates,
 * valid bone indices in [0, boneCount - 1], and normalized skin weights summing to 1.0.
 */
export function validateSkinnedGeometry(
  geo: THREE.BufferGeometry,
  boneCount: number
): SkinGeometryValidationResult {
  const pos = geo.getAttribute('position') as THREE.BufferAttribute | undefined;
  const skinIndex = geo.getAttribute('skinIndex') as THREE.BufferAttribute | undefined;
  const skinWeight = geo.getAttribute('skinWeight') as THREE.BufferAttribute | undefined;

  if (!pos || !skinIndex || !skinWeight) {
    return {
      valid: false,
      vertexCount: 0,
      invalidWeightVertices: 0,
      invalidIndexVertices: 0,
      nonFiniteVertices: 0,
      maxWeightError: 1,
    };
  }

  let invalidWeightVertices = 0;
  let invalidIndexVertices = 0;
  let nonFiniteVertices = 0;
  let maxWeightError = 0;

  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i);
    const py = pos.getY(i);
    const pz = pos.getZ(i);
    if (!Number.isFinite(px) || !Number.isFinite(py) || !Number.isFinite(pz)) {
      nonFiniteVertices++;
    }

    const i0 = skinIndex.getX(i);
    const i1 = skinIndex.getY(i);
    const i2 = skinIndex.getZ(i);
    const i3 = skinIndex.getW(i);
    const indices = [i0, i1, i2, i3];
    if (indices.some((idx) => !Number.isInteger(idx) || idx < 0 || idx >= boneCount)) {
      invalidIndexVertices++;
    }

    const w0 = skinWeight.getX(i);
    const w1 = skinWeight.getY(i);
    const w2 = skinWeight.getZ(i);
    const w3 = skinWeight.getW(i);
    const weights = [w0, w1, w2, w3];
    const sum = w0 + w1 + w2 + w3;
    const err = Math.abs(sum - 1);
    if (err > maxWeightError) maxWeightError = err;
    if (weights.some((w) => !Number.isFinite(w) || w < -1e-6) || err > 1e-4) {
      invalidWeightVertices++;
    }
  }

  return {
    valid:
      pos.count > 0 &&
      invalidWeightVertices === 0 &&
      invalidIndexVertices === 0 &&
      nonFiniteVertices === 0,
    vertexCount: pos.count,
    invalidWeightVertices,
    invalidIndexVertices,
    nonFiniteVertices,
    maxWeightError,
  };
}

interface PartAccumulator {
  positions: number[];
  normals: number[];
  uvs: number[];
  indices: number[];
  skinIndices: number[];
  skinWeights: number[];
  groups: Array<{ start: number; count: number; materialIndex: number }>;
}

type WeightResolver = (wx: number, wy: number, wz: number) => {
  indices: [number, number, number, number];
  weights: [number, number, number, number];
};

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(1e-6, edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function appendGeometryPart(
  acc: PartAccumulator,
  geo: THREE.BufferGeometry,
  materialIndex: number,
  resolveWeight: WeightResolver
): void {
  const nonIndexed = geo.index ? geo : geo;
  const posAttr = nonIndexed.getAttribute('position') as THREE.BufferAttribute;
  const normAttr = nonIndexed.getAttribute('normal') as THREE.BufferAttribute | undefined;
  const uvAttr = nonIndexed.getAttribute('uv') as THREE.BufferAttribute | undefined;

  if (!normAttr) {
    nonIndexed.computeVertexNormals();
  }
  const finalNorm = nonIndexed.getAttribute('normal') as THREE.BufferAttribute;
  const vertexOffset = acc.positions.length / 3;

  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const y = posAttr.getY(i);
    const z = posAttr.getZ(i);
    acc.positions.push(x, y, z);
    acc.normals.push(finalNorm.getX(i), finalNorm.getY(i), finalNorm.getZ(i));
    acc.uvs.push(uvAttr ? uvAttr.getX(i) : 0, uvAttr ? uvAttr.getY(i) : 0);

    const w = resolveWeight(x, y, z);
    acc.skinIndices.push(...w.indices);
    acc.skinWeights.push(...w.weights);
  }

  const indexStart = acc.indices.length;
  if (nonIndexed.index) {
    const idxAttr = nonIndexed.index;
    for (let i = 0; i < idxAttr.count; i++) {
      acc.indices.push(vertexOffset + idxAttr.getX(i));
    }
  } else {
    for (let i = 0; i < posAttr.count; i++) {
      acc.indices.push(vertexOffset + i);
    }
  }
  const indexCount = acc.indices.length - indexStart;
  acc.groups.push({ start: indexStart, count: indexCount, materialIndex });
  geo.dispose();
}

function buildRiggedDollGeometry(): THREE.BufferGeometry {
  const rest = computeRestBoneWorldPositions();
  const acc: PartAccumulator = {
    positions: [],
    normals: [],
    uvs: [],
    indices: [],
    skinIndices: [],
    skinWeights: [],
    groups: [],
  };

  // Material indices: 0 = porcelain body, 1 = garment/armor, 2 = bronze joints/trim, 3 = Ki soul core, 4 = dark anime hair
  const MAT_PORCELAIN = 0;
  const MAT_ARMOR = 1;
  const MAT_BRONZE = 2;
  const MAT_KI = 3;
  const MAT_HAIR = 4;

  const B = DOLL_BONE_INDEX;

  // Spine vertical landmarks
  const yHips = rest.hips[1]; // 0.88
  const ySpine = rest.spine[1]; // 1.01
  const yChest = rest.chest[1]; // 1.18
  const yNeck = rest.neck[1]; // 1.39
  const yHead = rest.head[1]; // 1.47

  // Smooth anatomical spine/torso weight resolver (strictly along Y, zero arm/leg cross-bleed)
  const torsoWeight: WeightResolver = (_wx, wy) => {
    if (wy <= yHips + 0.04) {
      return normalizeSkinWeights(B.hips, 1);
    }
    if (wy < ySpine + 0.05) {
      const t = smoothstep(yHips + 0.04, ySpine + 0.05, wy);
      return normalizeSkinWeights(B.hips, 1 - t, B.spine, t);
    }
    if (wy < yChest + 0.03) {
      const t = smoothstep(ySpine + 0.05, yChest + 0.03, wy);
      return normalizeSkinWeights(B.spine, 1 - t, B.chest, t);
    }
    if (wy < yNeck + 0.01) {
      return normalizeSkinWeights(B.chest, 1);
    }
    const tNeck = smoothstep(yNeck + 0.01, yHead, wy);
    return normalizeSkinWeights(B.chest, 1 - tNeck, B.neck, tNeck);
  };

  // 1. Pelvis & Armored Hip Fauld (skirt plates)
  {
    const pelvis = new THREE.CylinderGeometry(0.115, 0.135, 0.14, 16, 4);
    pelvis.scale(1.08, 1, 0.82);
    pelvis.translate(0, yHips + 0.01, 0);
    appendGeometryPart(acc, pelvis, MAT_ARMOR, torsoWeight);

    // Belt & Soul Buckle
    const belt = new THREE.CylinderGeometry(0.125, 0.13, 0.045, 16, 1);
    belt.scale(1.06, 1, 0.86);
    belt.translate(0, yHips + 0.085, 0);
    appendGeometryPart(acc, belt, MAT_BRONZE, () => normalizeSkinWeights(B.hips, 1));

    const buckle = new THREE.OctahedronGeometry(0.03, 0);
    buckle.translate(0, yHips + 0.085, 0.115);
    appendGeometryPart(acc, buckle, MAT_KI, () => normalizeSkinWeights(B.hips, 1));
  }

  // 2. Sculpted Waist, Ribcage, Chest & Bust Silhouette (adult SoulDoll proportions)
  {
    // Tapered waist -> ribcage lathe so vertex rings align smoothly across spine/chest bones
    const torsoPts = [
      new THREE.Vector2(0.108, yHips + 0.07),
      new THREE.Vector2(0.095, ySpine + 0.01),
      new THREE.Vector2(0.105, ySpine + 0.08),
      new THREE.Vector2(0.132, yChest + 0.04),
      new THREE.Vector2(0.146, yChest + 0.12),
      new THREE.Vector2(0.125, yChest + 0.18),
      new THREE.Vector2(0.056, yNeck + 0.01),
    ];
    const torsoGeo = new THREE.LatheGeometry(torsoPts, 18);
    torsoGeo.scale(1.06, 1, 0.76);
    appendGeometryPart(acc, torsoGeo, MAT_ARMOR, torsoWeight);

    // Sculpted chest / bust armor plate (bound strictly to chest bone so it moves with ribcage, never pinches)
    for (const side of [-1, 1] as const) {
      const bust = new THREE.SphereGeometry(0.068, 14, 12);
      bust.scale(1.02, 0.92, 1.05);
      bust.translate(side * 0.062, yChest + 0.075, 0.072);
      appendGeometryPart(acc, bust, MAT_PORCELAIN, () => normalizeSkinWeights(B.chest, 1));
    }

    // Chest Soul Core Gem & Collar Rim
    const chestGem = new THREE.OctahedronGeometry(0.028, 0);
    chestGem.translate(0, yChest + 0.125, 0.105);
    appendGeometryPart(acc, chestGem, MAT_KI, () => normalizeSkinWeights(B.chest, 1));

    const collar = new THREE.TorusGeometry(0.075, 0.015, 8, 16);
    collar.rotateX(Math.PI * 0.5);
    collar.translate(0, yNeck - 0.005, 0.01);
    appendGeometryPart(acc, collar, MAT_BRONZE, () => normalizeSkinWeights(B.chest, 1));
  }

  // 3. Neck, Head, Face & Stylized Anime Hair
  {
    const neckGeo = new THREE.CylinderGeometry(0.044, 0.052, 0.11, 12, 2);
    neckGeo.translate(0, (yNeck + yHead) * 0.5, 0);
    appendGeometryPart(acc, neckGeo, MAT_PORCELAIN, (_wx, wy) => {
      const t = smoothstep(yNeck, yHead, wy);
      return normalizeSkinWeights(B.neck, 1 - t, B.head, t);
    });

    const headCenterY = yHead + 0.095;
    const cranium = new THREE.SphereGeometry(0.112, 18, 14);
    cranium.scale(0.92, 1.06, 0.96);
    cranium.translate(0, headCenterY, 0);
    appendGeometryPart(acc, cranium, MAT_PORCELAIN, () => normalizeSkinWeights(B.head, 1));

    // Anime eyes (protruding slightly outside skull surface on +Z face with dark lash frame)
    for (const side of [-1, 1] as const) {
      const lash = new THREE.BoxGeometry(0.032, 0.01, 0.012);
      lash.translate(side * 0.041, headCenterY + 0.01, 0.104);
      appendGeometryPart(acc, lash, MAT_HAIR, () => normalizeSkinWeights(B.head, 1));

      const eye = new THREE.BoxGeometry(0.025, 0.02, 0.014);
      eye.translate(side * 0.041, headCenterY - 0.004, 0.106);
      appendGeometryPart(acc, eye, MAT_KI, () => normalizeSkinWeights(B.head, 1));
    }

    // Stylized dark-slate anime hair cap + bangs + twin side-locks + back hair silhouette
    const hairCap = new THREE.SphereGeometry(0.123, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.54);
    hairCap.scale(0.98, 1.05, 1.04);
    hairCap.translate(0, headCenterY + 0.02, -0.01);
    appendGeometryPart(acc, hairCap, MAT_HAIR, () => normalizeSkinWeights(B.head, 1));

    const backHair = new THREE.ConeGeometry(0.118, 0.25, 10);
    backHair.rotateX(Math.PI);
    backHair.scale(1.06, 1, 0.56);
    backHair.translate(0, headCenterY - 0.065, -0.078);
    appendGeometryPart(acc, backHair, MAT_HAIR, () => normalizeSkinWeights(B.head, 1));

    for (const side of [-1, 1] as const) {
      const lock = new THREE.ConeGeometry(0.032, 0.22, 8);
      lock.rotateX(Math.PI);
      lock.rotateZ(side * 0.14);
      lock.translate(side * 0.098, headCenterY - 0.075, 0.032);
      appendGeometryPart(acc, lock, MAT_HAIR, () => normalizeSkinWeights(B.head, 1));
    }

    // Gold headband circlet framing the brow
    const circlet = new THREE.TorusGeometry(0.115, 0.01, 8, 20);
    circlet.rotateX(Math.PI * 0.45);
    circlet.translate(0, headCenterY + 0.042, 0);
    appendGeometryPart(acc, circlet, MAT_BRONZE, () => normalizeSkinWeights(B.head, 1));
  }

  // 4. Arms Helper (Left = +X, Right = -X)
  const buildArm = (side: 'L' | 'R') => {
    const sign = side === 'L' ? 1 : -1;
    const bClav = B[`clavicle_${side}`];
    const bUpper = B[`upperArm_${side}`];
    const bFore = B[`forearm_${side}`];
    const bHand = B[`hand_${side}`];

    const pClav = rest[`clavicle_${side}`];
    const pShoulder = rest[`upperArm_${side}`];
    const pElbow = rest[`forearm_${side}`];
    const pWrist = rest[`hand_${side}`];

    // Clavicle bridge + sculpted Pauldron cap
    const clavLen = Math.hypot(pShoulder[0] - pClav[0], pShoulder[1] - pClav[1]);
    const clavBridge = new THREE.CylinderGeometry(0.042, 0.048, clavLen, 10);
    clavBridge.rotateZ(Math.PI * 0.5);
    clavBridge.translate((pClav[0] + pShoulder[0]) * 0.5, pClav[1] - 0.008, 0);
    appendGeometryPart(acc, clavBridge, MAT_ARMOR, () => normalizeSkinWeights(bClav, 0.7, B.chest, 0.3));

    // Shoulder ball joint + armor pauldron
    const shoulderBall = new THREE.SphereGeometry(0.048, 12, 10);
    shoulderBall.translate(pShoulder[0], pShoulder[1], pShoulder[2]);
    appendGeometryPart(acc, shoulderBall, MAT_BRONZE, () =>
      normalizeSkinWeights(bUpper, 0.75, bClav, 0.25)
    );

    const pauldron = new THREE.SphereGeometry(0.064, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.55);
    pauldron.rotateZ(sign * -0.32);
    pauldron.translate(pShoulder[0] + sign * 0.01, pShoulder[1] + 0.018, 0);
    appendGeometryPart(acc, pauldron, MAT_ARMOR, () =>
      normalizeSkinWeights(bUpper, 0.65, bClav, 0.35)
    );

    // Upper Arm cylinder (shortened slightly at ends so joint spheres never z-fight)
    const upperLen = Math.max(0.08, Math.abs(pShoulder[1] - pElbow[1]) - 0.03);
    const upperGeo = new THREE.CylinderGeometry(0.042, 0.036, upperLen, 12, 4);
    upperGeo.translate(pShoulder[0], (pShoulder[1] + pElbow[1]) * 0.5, 0);
    appendGeometryPart(acc, upperGeo, MAT_PORCELAIN, () => normalizeSkinWeights(bUpper, 1));

    // Elbow ball joint (seated cleanly inside gap, zero coplanar clipping)
    const elbowBall = new THREE.SphereGeometry(0.039, 12, 10);
    elbowBall.translate(pElbow[0], pElbow[1], pElbow[2]);
    appendGeometryPart(acc, elbowBall, MAT_BRONZE, () => normalizeSkinWeights(bFore, 1));

    // Forearm + gauntlet cuff
    const foreLen = Math.max(0.08, Math.abs(pElbow[1] - pWrist[1]) - 0.025);
    const foreGeo = new THREE.CylinderGeometry(0.036, 0.030, foreLen, 12, 4);
    foreGeo.translate(pElbow[0], (pElbow[1] + pWrist[1]) * 0.5, 0);
    appendGeometryPart(acc, foreGeo, MAT_PORCELAIN, () => normalizeSkinWeights(bFore, 1));

    const cuff = new THREE.CylinderGeometry(0.039, 0.035, 0.085, 12, 1);
    cuff.translate(pWrist[0], pWrist[1] + 0.062, 0);
    appendGeometryPart(acc, cuff, MAT_ARMOR, () => normalizeSkinWeights(bFore, 1));

    // Wrist joint + Articulated Gripping Hand (palm + curled finger block + thumb)
    const wristBall = new THREE.SphereGeometry(0.029, 10, 8);
    wristBall.translate(pWrist[0], pWrist[1], 0);
    appendGeometryPart(acc, wristBall, MAT_BRONZE, () => normalizeSkinWeights(bHand, 1));

    const palm = new THREE.BoxGeometry(0.036, 0.068, 0.056);
    palm.translate(pWrist[0], pWrist[1] - 0.036, 0.004);
    appendGeometryPart(acc, palm, MAT_PORCELAIN, () => normalizeSkinWeights(bHand, 1));

    // Curled fingers wrapping inward toward the grip axis (where weapon/shield handle sits)
    const fingers = new THREE.BoxGeometry(0.032, 0.042, 0.052);
    fingers.rotateZ(sign * -0.45);
    fingers.translate(pWrist[0] - sign * 0.015, pWrist[1] - 0.072, 0.008);
    appendGeometryPart(acc, fingers, MAT_PORCELAIN, () => normalizeSkinWeights(bHand, 1));

    // Thumb along +Z side of palm
    const thumb = new THREE.BoxGeometry(0.022, 0.034, 0.024);
    thumb.rotateX(0.35);
    thumb.translate(pWrist[0] - sign * 0.012, pWrist[1] - 0.034, 0.036);
    appendGeometryPart(acc, thumb, MAT_PORCELAIN, () => normalizeSkinWeights(bHand, 1));
  };

  buildArm('L');
  buildArm('R');

  // 5. Legs Helper (Left = +X, Right = -X)
  const buildLeg = (side: 'L' | 'R') => {
    const bThigh = B[`thigh_${side}`];
    const bShin = B[`shin_${side}`];
    const bFoot = B[`foot_${side}`];

    const pHip = rest[`thigh_${side}`];
    const pKnee = rest[`shin_${side}`];
    const pAnkle = rest[`foot_${side}`];

    // Hip ball joint (recessed cleanly inside pelvis fauld so no coplanar bleed)
    const hipBall = new THREE.SphereGeometry(0.052, 12, 10);
    hipBall.translate(pHip[0], pHip[1], pHip[2]);
    appendGeometryPart(acc, hipBall, MAT_BRONZE, () => normalizeSkinWeights(bThigh, 1));

    // Thigh cylinder (shortened slightly at knee seam)
    const thighLen = Math.max(0.12, Math.abs(pHip[1] - pKnee[1]) - 0.03);
    const thighGeo = new THREE.CylinderGeometry(0.064, 0.048, thighLen, 14, 4);
    thighGeo.translate(pHip[0], (pHip[1] + pKnee[1]) * 0.5, 0);
    appendGeometryPart(acc, thighGeo, MAT_PORCELAIN, () => normalizeSkinWeights(bThigh, 1));

    // Knee ball joint (proud of thigh/shin seam, zero coplanar z-fighting)
    const kneeBall = new THREE.SphereGeometry(0.050, 12, 10);
    kneeBall.translate(pKnee[0], pKnee[1], pKnee[2]);
    appendGeometryPart(acc, kneeBall, MAT_BRONZE, () => normalizeSkinWeights(bShin, 1));

    // Shin + armored greave
    const shinLen = Math.max(0.12, Math.abs(pKnee[1] - pAnkle[1]) - 0.03);
    const shinGeo = new THREE.CylinderGeometry(0.048, 0.036, shinLen, 14, 4);
    shinGeo.translate(pKnee[0], (pKnee[1] + pAnkle[1]) * 0.5, 0);
    appendGeometryPart(acc, shinGeo, MAT_PORCELAIN, () => normalizeSkinWeights(bShin, 1));

    const greave = new THREE.CylinderGeometry(0.054, 0.044, 0.23, 12, 2);
    greave.translate(pAnkle[0], pAnkle[1] + 0.135, 0.005);
    appendGeometryPart(acc, greave, MAT_ARMOR, () => normalizeSkinWeights(bShin, 1));

    // Ankle ball joint + grounded Boot (bottom flat at y = 0.0)
    const ankleBall = new THREE.SphereGeometry(0.036, 10, 8);
    ankleBall.translate(pAnkle[0], pAnkle[1], 0);
    appendGeometryPart(acc, ankleBall, MAT_BRONZE, () => normalizeSkinWeights(bFoot, 1));

    const bootHeight = Math.max(0.04, pAnkle[1]); // pAnkle.y is 0.05 -> sits flush on y=0!
    const bootUpper = new THREE.BoxGeometry(0.082, bootHeight, 0.165);
    bootUpper.translate(pAnkle[0], bootHeight * 0.5, 0.038);
    appendGeometryPart(acc, bootUpper, MAT_ARMOR, () => normalizeSkinWeights(bFoot, 1));

    const bootToe = new THREE.SphereGeometry(0.041, 10, 8);
    bootToe.scale(1.0, 0.65, 1.15);
    bootToe.translate(pAnkle[0], 0.026, 0.115);
    appendGeometryPart(acc, bootToe, MAT_BRONZE, () => normalizeSkinWeights(bFoot, 1));
  };

  buildLeg('L');
  buildLeg('R');

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(acc.positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(acc.normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(acc.uvs, 2));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(acc.skinIndices, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(acc.skinWeights, 4));
  geo.setIndex(acc.indices);
  for (const g of acc.groups) {
    geo.addGroup(g.start, g.count, g.materialIndex);
  }
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

export interface CustomRigSetup {
  skinnedMeshes: THREE.SkinnedMesh[];
  bonePositions: Record<DollBoneName, readonly [number, number, number]>;
  bindQuaternions: Partial<Record<DollBoneName, THREE.Quaternion>>;
  armOutwardBias?: number;
  handSocketScale?: number;
  hipsOffsetScale?: number;
}

const _tmpEuler = new THREE.Euler(0, 0, 0, 'XYZ');
const _tmpTargetQuat = new THREE.Quaternion();

export class DollRig3D {
  readonly group = new THREE.Group();
  readonly skinnedMesh: THREE.SkinnedMesh;
  readonly extraSkinnedMeshes: THREE.SkinnedMesh[] = [];
  readonly skeleton: THREE.Skeleton;
  readonly bones: Record<DollBoneName, THREE.Bone>;
  readonly nodes: Record<DollNodeName, THREE.Group>;
  readonly skeletonHelper: THREE.SkeletonHelper;
  private readonly nodeGizmos: THREE.Group[] = [];
  private readonly restBonePositions: Record<DollBoneName, THREE.Vector3>;
  private readonly bindBoneQuaternions: Record<DollBoneName, THREE.Quaternion>;
  private readonly armOutwardBias: number;
  private readonly hipsOffsetScale: number;

  private materials: [
    THREE.MeshStandardMaterial,
    THREE.MeshStandardMaterial,
    THREE.MeshStandardMaterial,
    THREE.MeshStandardMaterial,
    THREE.MeshStandardMaterial,
  ];
  private equippedWeapon: BuiltEquipment3D | null = null;
  private equippedShield: BuiltEquipment3D | null = null;
  private currentPose: DollPoseId = 'idle';
  private elapsed = 0;
  private targetAngles: Partial<Record<DollBoneName, [number, number, number]>> = {};
  private targetHipsY = 0;

  constructor(containerId = 'cuerpo_paladin', customSetup?: CustomRigSetup) {
    this.group.name = 'SoulDollRig3D';
    this.armOutwardBias = customSetup?.armOutwardBias ?? 0;
    this.hipsOffsetScale = customSetup?.hipsOffsetScale ?? 1;

    // 1. Build bone hierarchy in exact rest/bind pose
    const boneList: THREE.Bone[] = [];
    const boneMap = {} as Record<DollBoneName, THREE.Bone>;
    const restPosMap = {} as Record<DollBoneName, THREE.Vector3>;
    const bindQuatMap = {} as Record<DollBoneName, THREE.Quaternion>;

    for (const spec of DOLL_BONE_SPECS) {
      const bone = new THREE.Bone();
      bone.name = spec.name;
      const pos = customSetup?.bonePositions[spec.name] ?? spec.localPos;
      bone.position.set(pos[0], pos[1], pos[2]);
      restPosMap[spec.name] = new THREE.Vector3(pos[0], pos[1], pos[2]);

      const bindQ = customSetup?.bindQuaternions[spec.name]?.clone() ?? new THREE.Quaternion();
      bone.quaternion.copy(bindQ);
      bindQuatMap[spec.name] = bindQ;

      boneList.push(bone);
      boneMap[spec.name] = bone;
      if (spec.parent) {
        boneMap[spec.parent].add(bone);
      }
    }
    this.bones = boneMap;
    this.restBonePositions = restPosMap;
    this.bindBoneQuaternions = bindQuatMap;

    // 2. Attach dedicated socket nodes (`rightHandNode`, `leftHandNode`, etc.) directly to hand/head/chest bones
    const handSocketScale = customSetup?.handSocketScale ?? 1;
    const nodeMap = {} as Record<DollNodeName, THREE.Group>;
    for (const sock of DOLL_NODE_SOCKETS) {
      const node = new THREE.Group();
      node.name = sock.name;
      const isHandNode = sock.name === 'rightHandNode' || sock.name === 'leftHandNode';
      const s = isHandNode ? handSocketScale : 1;
      node.position.set(sock.localPos[0] * s, sock.localPos[1] * s, sock.localPos[2] * s);
      node.rotation.set(sock.localRot[0], sock.localRot[1], sock.localRot[2]);
      this.bones[sock.parentBone].add(node);
      nodeMap[sock.name] = node;

      // Optional visual node gizmo (axes + socket marker), hidden by default
      const gizmo = new THREE.Group();
      gizmo.name = `${sock.name}_Gizmo`;
      gizmo.visible = false;
      const axes = new THREE.AxesHelper(0.11);
      axes.renderOrder = 998;
      const axesMats = Array.isArray(axes.material) ? axes.material : [axes.material];
      for (const m of axesMats) {
        m.depthTest = false;
        m.transparent = true;
        m.opacity = 0.92;
      }
      const ring = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.022, 0),
        new THREE.MeshBasicMaterial({
          color: sock.name === 'rightHandNode' ? 0x5fe3d2 : 0xe8b84a,
          wireframe: true,
          depthTest: false,
          transparent: true,
          opacity: 0.92,
        })
      );
      ring.renderOrder = 998;
      gizmo.add(axes, ring);
      node.add(gizmo);
      this.nodeGizmos.push(gizmo);
    }
    this.nodes = nodeMap;

    // 3. Build material palette (used by procedural SoulDoll or kept intact for container state)
    const container = getBodyContainer(containerId);
    this.materials = [
      // 0: Porcelain doll skin
      new THREE.MeshStandardMaterial({
        color: hexToNumber(PALETTE.porcelain),
        roughness: 0.42,
        metalness: 0.05,
      }),
      // 1: Container garment / armor
      new THREE.MeshStandardMaterial({
        color: hexToNumber(container.accentColor),
        roughness: 0.62,
        metalness: 0.22,
      }),
      // 2: Bronze marionette joints & trim
      new THREE.MeshStandardMaterial({
        color: hexToNumber(PALETTE.resonantGold),
        roughness: 0.26,
        metalness: 0.85,
      }),
      // 3: Glowing Ki Soul Core
      new THREE.MeshStandardMaterial({
        color: hexToNumber(PALETTE.kiCyan),
        emissive: hexToNumber(PALETTE.kiCyan),
        emissiveIntensity: 0.65,
        roughness: 0.15,
        metalness: 0.25,
      }),
      // 4: Dark plum-slate anime hair
      new THREE.MeshStandardMaterial({
        color: hexToNumber(PALETTE.ashPurple),
        roughness: 0.52,
        metalness: 0.18,
      }),
    ];

    if (customSetup && customSetup.skinnedMeshes.length > 0) {
      this.skinnedMesh = customSetup.skinnedMeshes[0];
      this.extraSkinnedMeshes.push(...customSetup.skinnedMeshes);

      this.skinnedMesh.add(this.bones.root);
      for (const sm of customSetup.skinnedMeshes) {
        this.group.add(sm);
      }
      this.group.updateMatrixWorld(true);

      this.skeleton = new THREE.Skeleton(boneList);
      for (const sm of customSetup.skinnedMeshes) {
        sm.bind(this.skeleton, new THREE.Matrix4());
      }
      this.skeleton.calculateInverses();
    } else {
      const geo = buildRiggedDollGeometry();
      this.skinnedMesh = new THREE.SkinnedMesh(geo, this.materials);
      this.skinnedMesh.name = 'SoulDollBodySkinnedMesh';
      this.skinnedMesh.castShadow = true;
      this.skinnedMesh.receiveShadow = true;
      this.skinnedMesh.frustumCulled = false;

      // 4. Parent root bone to SkinnedMesh & bind skeleton strictly in rest pose
      this.skinnedMesh.add(this.bones.root);
      this.group.add(this.skinnedMesh);
      this.group.updateMatrixWorld(true);

      this.skeleton = new THREE.Skeleton(boneList);
      this.skinnedMesh.bind(this.skeleton, new THREE.Matrix4());
    }

    // 5. Create SkeletonHelper (hidden until user enables skeleton debug view; depthTest=false so visible over armor)
    this.skeletonHelper = new THREE.SkeletonHelper(this.skinnedMesh);
    this.skeletonHelper.visible = false;
    this.skeletonHelper.renderOrder = 998;
    const helperMats = Array.isArray(this.skeletonHelper.material)
      ? this.skeletonHelper.material
      : [this.skeletonHelper.material];
    for (const m of helperMats) {
      m.depthTest = false;
      m.transparent = true;
      m.opacity = 0.88;
    }
    this.group.add(this.skeletonHelper);

    // Apply initial idle pose cleanly
    this.applyPoseImmediate('idle', 0);
  }

  setContainerFinish(containerId: string): void {
    const container = getBodyContainer(containerId);
    this.materials[1].color.setHex(hexToNumber(container.accentColor));
  }

  setRightHandWeapon(kind: DollWeaponKind | 'none'): void {
    if (this.equippedWeapon) {
      this.nodes.rightHandNode.remove(this.equippedWeapon.group);
      this.equippedWeapon.dispose();
      this.equippedWeapon = null;
    }
    if (kind === 'none') return;
    const built = buildWeapon3D(kind);
    this.nodes.rightHandNode.add(built.group);
    this.equippedWeapon = built;
  }

  setLeftHandShield(kind: DollShieldKind): void {
    if (this.equippedShield) {
      this.nodes.leftHandNode.remove(this.equippedShield.group);
      this.equippedShield.dispose();
      this.equippedShield = null;
    }
    const built = buildShield3D(kind);
    if (!built) return;
    this.nodes.leftHandNode.add(built.group);
    this.equippedShield = built;
  }

  /**
   * Attaches any custom Three.js Object3D directly onto one of the rig's socket nodes.
   */
  attachObjectToNode(nodeName: DollNodeName, obj: THREE.Object3D): void {
    this.nodes[nodeName].add(obj);
  }

  setSkeletonVisible(visible: boolean): void {
    this.skeletonHelper.visible = visible;
    for (const g of this.nodeGizmos) {
      g.visible = visible;
    }
  }

  setPose(pose: DollPoseId): void {
    this.currentPose = pose;
  }

  getPose(): DollPoseId {
    return this.currentPose;
  }

  private resolveTargetBoneQuaternion(
    pose: DollPoseId,
    boneName: DollBoneName,
    rawEuler?: readonly [number, number, number]
  ): THREE.Quaternion {
    if (pose === 'rest') {
      return this.bindBoneQuaternions[boneName];
    }
    const target = rawEuler ?? [0, 0, 0];
    let rx = target[0];
    let ry = target[1];
    let rz = target[2];

    if (this.armOutwardBias > 0) {
      if (boneName === 'upperArm_L') rz += this.armOutwardBias;
      else if (boneName === 'upperArm_R') rz -= this.armOutwardBias;
    }

    const clamped = clampBoneEuler(boneName, rx, ry, rz);
    this.targetAngles[boneName] = clamped;
    _tmpEuler.set(clamped[0], clamped[1], clamped[2], 'XYZ');
    _tmpTargetQuat.setFromEuler(_tmpEuler);
    return _tmpTargetQuat;
  }

  applyPoseImmediate(pose: DollPoseId, time = 0): void {
    this.currentPose = pose;
    this.elapsed = time;
    const sample = samplePoseAngles(pose, time);
    this.bones.hips.position.y =
      this.restBonePositions.hips.y + sample.hipsOffsetY * this.hipsOffsetScale;
    for (const spec of DOLL_BONE_SPECS) {
      const targetQuat = this.resolveTargetBoneQuaternion(
        pose,
        spec.name,
        sample.rotations[spec.name]
      );
      this.bones[spec.name].quaternion.copy(targetQuat);
    }
    this.group.updateMatrixWorld(true);
  }

  update(dt: number): void {
    if (dt <= 0) return;
    this.elapsed += dt;
    const sample = samplePoseAngles(this.currentPose, this.elapsed);
    this.targetHipsY =
      this.restBonePositions.hips.y + sample.hipsOffsetY * this.hipsOffsetScale;
    this.bones.hips.position.y = THREE.MathUtils.damp(
      this.bones.hips.position.y,
      this.targetHipsY,
      12,
      dt
    );

    const lambda = this.currentPose === 'rest' ? 18 : 11;
    const alpha = 1 - Math.exp(-lambda * dt);

    for (const spec of DOLL_BONE_SPECS) {
      const targetQuat = this.resolveTargetBoneQuaternion(
        this.currentPose,
        spec.name,
        sample.rotations[spec.name]
      );
      this.bones[spec.name].quaternion.slerp(targetQuat, alpha);
    }

    this.group.updateMatrixWorld(true);
  }

  getNodeWorldPosition(nodeName: DollNodeName, target = new THREE.Vector3()): THREE.Vector3 {
    this.group.updateMatrixWorld(true);
    return this.nodes[nodeName].getWorldPosition(target);
  }

  dispose(): void {
    this.setRightHandWeapon('none');
    this.setLeftHandShield('none');
    if (this.extraSkinnedMeshes.length > 0) {
      for (const sm of this.extraSkinnedMeshes) {
        sm.geometry?.dispose();
        if (Array.isArray(sm.material)) {
          sm.material.forEach((m) => m.dispose());
        } else {
          sm.material?.dispose();
        }
      }
    } else {
      this.skinnedMesh.geometry.dispose();
    }
    this.materials.forEach((m) => m.dispose());
    this.skeletonHelper.dispose();
    for (const gizmo of this.nodeGizmos) {
      gizmo.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.isMesh) {
          mesh.geometry?.dispose();
          if (Array.isArray(mesh.material)) mesh.material.forEach((m) => m.dispose());
          else mesh.material?.dispose();
        }
      });
    }
  }
}
