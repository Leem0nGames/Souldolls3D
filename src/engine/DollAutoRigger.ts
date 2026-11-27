import * as THREE from 'three';
import {
  DOLL_BONE_INDEX,
  type DollBoneName,
  normalizeSkinWeights,
} from '../domain/DollRigLogic.ts';
import { type CustomRigSetup, DollRig3D } from './DollRig3D.ts';

export interface RigWizardMarkers {
  height: number;
  hipsY: number;
  neckY: number;
  headY: number;
  shoulderL: [number, number, number];
  shoulderR: [number, number, number];
  elbowL: [number, number, number];
  elbowR: [number, number, number];
  wristL: [number, number, number];
  wristR: [number, number, number];
  handTipL: [number, number, number];
  handTipR: [number, number, number];
  thighL: [number, number, number];
  thighR: [number, number, number];
  kneeL: [number, number, number];
  kneeR: [number, number, number];
  ankleL: [number, number, number];
  ankleR: [number, number, number];
}

export interface AutoRigOptions {
  customTexture?: THREE.Texture | null;
  /** True for GLTF/GLB (UV origin top-left, flipY=false); false for OBJ (flipY=true). Defaults to true. */
  isGltfTextureSpace?: boolean;
  /** Manually flip character facing 180° around Y axis. */
  flipFacing?: boolean;
  /** Custom manual landmark overrides (Mixamo-style adjustment wizard). */
  customLandmarks?: Partial<AnatomicalLandmarks>;
  /** Full Mixamo-style wizard marker coordinates (converted automatically to AnatomicalLandmarks). */
  wizardMarkers?: RigWizardMarkers;
}

export interface AnatomicalLandmarks {
  height: number;
  hipsY: number;
  spineY: number;
  chestY: number;
  neckY: number;
  headY: number;
  armStartX: number;
  joints: Record<DollBoneName, [number, number, number]>;
  handTip_L: [number, number, number];
  handTip_R: [number, number, number];
  isWideArms: boolean;
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function median(values: number[], fallback: number): number {
  if (values.length === 0) return fallback;
  const sorted = values.slice().sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length * 0.5)];
}

function distSqPointToSegment(
  px: number,
  py: number,
  pz: number,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number
): number {
  const abx = bx - ax;
  const aby = by - ay;
  const abz = bz - az;
  const lenSq = abx * abx + aby * aby + abz * abz;
  let t = 0;
  if (lenSq > 1e-8) {
    t = ((px - ax) * abx + (py - ay) * aby + (pz - az) * abz) / lenSq;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
  }
  const cx = ax + abx * t - px;
  const cy = ay + aby * t - py;
  const cz = az + abz * t - pz;
  return cx * cx + cy * cy + cz * cz;
}

function distSqToTuple(
  px: number,
  py: number,
  pz: number,
  a: readonly [number, number, number],
  b: readonly [number, number, number]
): number {
  return distSqPointToSegment(px, py, pz, a[0], a[1], a[2], b[0], b[1], b[2]);
}

export function landmarksToWizardMarkers(landmarks: AnatomicalLandmarks): RigWizardMarkers {
  const j = landmarks.joints;
  return {
    height: landmarks.height,
    hipsY: landmarks.hipsY,
    neckY: landmarks.neckY,
    headY: landmarks.headY,
    shoulderL: [...j.upperArm_L],
    shoulderR: [...j.upperArm_R],
    elbowL: [...j.forearm_L],
    elbowR: [...j.forearm_R],
    wristL: [...j.hand_L],
    wristR: [...j.hand_R],
    handTipL: [...landmarks.handTip_L],
    handTipR: [...landmarks.handTip_R],
    thighL: [...j.thigh_L],
    thighR: [...j.thigh_R],
    kneeL: [...j.shin_L],
    kneeR: [...j.shin_R],
    ankleL: [...j.foot_L],
    ankleR: [...j.foot_R],
  };
}

export function wizardMarkersToLandmarks(m: RigWizardMarkers): AnatomicalLandmarks {
  const H = Math.max(0.2, m.height);
  const hipsY = clamp(m.hipsY, 0.20 * H, 0.62 * H);
  const neckY = clamp(m.neckY, hipsY + 0.12 * H, 0.90 * H);
  const torsoHeight = Math.max(0.12 * H, neckY - hipsY);
  const spineY = hipsY + torsoHeight * 0.35;
  const chestY = hipsY + torsoHeight * 0.72;
  const headY = clamp(m.headY, neckY + 0.04 * H, H - 0.02 * H);
  const armStartX = clamp(
    (Math.abs(m.shoulderL[0]) + Math.abs(m.shoulderR[0])) * 0.5,
    0.06 * H,
    0.22 * H
  );

  const isWideArms =
    Math.abs(m.wristL[0] - m.shoulderL[0]) > 0.10 * H ||
    Math.abs(m.wristR[0] - m.shoulderR[0]) > 0.10 * H;

  const joints: Record<DollBoneName, [number, number, number]> = {
    root: [0, 0, 0],
    hips: [0, hipsY, 0],
    spine: [0, spineY, 0],
    chest: [0, chestY, 0],
    neck: [0, neckY, 0],
    head: [0, headY, 0],
    clavicle_L: [m.shoulderL[0] * 0.45, m.shoulderL[1] + 0.012 * H, m.shoulderL[2]],
    upperArm_L: [...m.shoulderL],
    forearm_L: [...m.elbowL],
    hand_L: [...m.wristL],
    clavicle_R: [m.shoulderR[0] * 0.45, m.shoulderR[1] + 0.012 * H, m.shoulderR[2]],
    upperArm_R: [...m.shoulderR],
    forearm_R: [...m.elbowR],
    hand_R: [...m.wristR],
    thigh_L: [...m.thighL],
    shin_L: [...m.kneeL],
    foot_L: [...m.ankleL],
    thigh_R: [...m.thighR],
    shin_R: [...m.kneeR],
    foot_R: [...m.ankleR],
  };

  return {
    height: H,
    hipsY,
    spineY,
    chestY,
    neckY,
    headY,
    armStartX,
    joints,
    handTip_L: [...m.handTipL],
    handTip_R: [...m.handTipR],
    isWideArms,
  };
}

export function createPresetWizardMarkers(
  preset: 'anime' | 'chibi' | 'humanoid',
  height = 1.68
): RigWizardMarkers {
  const H = height;
  if (preset === 'chibi') {
    return {
      height: H,
      hipsY: 0.34 * H,
      neckY: 0.56 * H,
      headY: 0.78 * H,
      shoulderL: [0.13 * H, 0.51 * H, 0],
      shoulderR: [-0.13 * H, 0.51 * H, 0],
      elbowL: [0.25 * H, 0.46 * H, 0],
      elbowR: [-0.25 * H, 0.46 * H, 0],
      wristL: [0.35 * H, 0.42 * H, 0],
      wristR: [-0.35 * H, 0.42 * H, 0],
      handTipL: [0.40 * H, 0.40 * H, 0],
      handTipR: [-0.40 * H, 0.40 * H, 0],
      thighL: [0.065 * H, 0.31 * H, 0],
      thighR: [-0.065 * H, 0.31 * H, 0],
      kneeL: [0.065 * H, 0.16 * H, 0.005 * H],
      kneeR: [-0.065 * H, 0.16 * H, 0.005 * H],
      ankleL: [0.065 * H, 0.04 * H, 0.01 * H],
      ankleR: [-0.065 * H, 0.04 * H, 0.01 * H],
    };
  }
  if (preset === 'anime') {
    return {
      height: H,
      hipsY: 0.45 * H,
      neckY: 0.71 * H,
      headY: 0.85 * H,
      shoulderL: [0.13 * H, 0.65 * H, 0],
      shoulderR: [-0.13 * H, 0.65 * H, 0],
      elbowL: [0.26 * H, 0.65 * H, 0],
      elbowR: [-0.26 * H, 0.65 * H, 0],
      wristL: [0.37 * H, 0.65 * H, 0],
      wristR: [-0.37 * H, 0.65 * H, 0],
      handTipL: [0.43 * H, 0.65 * H, 0],
      handTipR: [-0.43 * H, 0.65 * H, 0],
      thighL: [0.075 * H, 0.42 * H, 0],
      thighR: [-0.075 * H, 0.42 * H, 0],
      kneeL: [0.075 * H, 0.22 * H, 0.005 * H],
      kneeR: [-0.075 * H, 0.22 * H, 0.005 * H],
      ankleL: [0.075 * H, 0.04 * H, 0.01 * H],
      ankleR: [-0.075 * H, 0.04 * H, 0.01 * H],
    };
  }
  return {
    height: H,
    hipsY: 0.51 * H,
    neckY: 0.82 * H,
    headY: 0.90 * H,
    shoulderL: [0.12 * H, 0.76 * H, 0],
    shoulderR: [-0.12 * H, 0.76 * H, 0],
    elbowL: [0.25 * H, 0.76 * H, 0],
    elbowR: [-0.25 * H, 0.76 * H, 0],
    wristL: [0.37 * H, 0.76 * H, 0],
    wristR: [-0.37 * H, 0.76 * H, 0],
    handTipL: [0.43 * H, 0.76 * H, 0],
    handTipR: [-0.43 * H, 0.76 * H, 0],
    thighL: [0.065 * H, 0.48 * H, 0],
    thighR: [-0.065 * H, 0.48 * H, 0],
    kneeL: [0.065 * H, 0.26 * H, 0.005 * H],
    kneeR: [-0.065 * H, 0.26 * H, 0.005 * H],
    ankleL: [0.065 * H, 0.04 * H, 0.01 * H],
    ankleR: [-0.065 * H, 0.04 * H, 0.01 * H],
  };
}

/**
 * Analyzes a normalized vertex cloud (feet at y=0, centered at x=0, z=0, height H)
 * using 4-stage geometric invariants so standard, tall stylized anime (T-pose), and chibi (A-pose)
 * models never confuse a slim waist with the neck or back hair/skirts with arms.
 */
export function detectAnatomicalLandmarks(
  vertices: ArrayLike<number>,
  height: number
): AnatomicalLandmarks {
  const H = Math.max(0.2, height);
  const vCount = Math.floor(vertices.length / 3);
  const numSlices = 60;
  const sliceStep = H / numSlices;

  // 1. Gather per-slice statistics
  const sliceCoreMinX = new Float32Array(numSlices).fill(1e9);
  const sliceCoreMaxX = new Float32Array(numSlices).fill(-1e9);
  const sliceCoreMinZ = new Float32Array(numSlices).fill(1e9);
  const sliceCoreMaxZ = new Float32Array(numSlices).fill(-1e9);
  const sliceCoreCount = new Int32Array(numSlices);
  const sliceHeadCount = new Int32Array(numSlices);
  const sliceHeadMinX = new Float32Array(numSlices).fill(1e9);
  const sliceHeadMaxX = new Float32Array(numSlices).fill(-1e9);
  const sliceCenterGapCount = new Int32Array(numSlices);
  const sliceLegOuterCount = new Int32Array(numSlices);

  for (let i = 0; i < vCount; i++) {
    const x = vertices[i * 3];
    const y = vertices[i * 3 + 1];
    const z = vertices[i * 3 + 2];
    const s = clamp(Math.floor(y / sliceStep), 0, numSlices - 1);
    const ax = Math.abs(x);

    if (ax < 0.15 * H) {
      if (ax < 0.020 * H) {
        sliceCenterGapCount[s]++;
      } else {
        sliceLegOuterCount[s]++;
      }
    }

    // Core torso/neck cylinder (excludes outstretched arms and long back hair)
    if (ax < 0.18 * H && z > -0.09 * H) {
      if (x < sliceCoreMinX[s]) sliceCoreMinX[s] = x;
      if (x > sliceCoreMaxX[s]) sliceCoreMaxX[s] = x;
      if (z < sliceCoreMinZ[s]) sliceCoreMinZ[s] = z;
      if (z > sliceCoreMaxZ[s]) sliceCoreMaxZ[s] = z;
      sliceCoreCount[s]++;
    }

    // Head/crown envelope (allows wider chibi skulls/ears up to ±0.26H)
    if (ax < 0.26 * H && z > -0.14 * H) {
      if (x < sliceHeadMinX[s]) sliceHeadMinX[s] = x;
      if (x > sliceHeadMaxX[s]) sliceHeadMaxX[s] = x;
      sliceHeadCount[s]++;
    }
  }

  // Stage A: Detect Crotch / Pelvis by scanning UPWARD through legs until solid pelvis closes gap
  let highestGapSlice = -1;
  let closedStreak = 0;
  const minLegSlice = Math.floor(0.08 * numSlices);
  const maxLegSlice = Math.floor(0.55 * numSlices);
  for (let s = minLegSlice; s <= maxLegSlice; s++) {
    const hasGap =
      sliceLegOuterCount[s] >= 4 &&
      sliceCenterGapCount[s] <= sliceLegOuterCount[s] * 0.12;
    if (hasGap) {
      highestGapSlice = s;
      closedStreak = 0;
    } else if (highestGapSlice >= 0 && sliceCenterGapCount[s] >= 1) {
      closedStreak++;
      if (closedStreak >= 2) break;
    }
  }
  const crotchY = highestGapSlice >= 0 ? (highestGapSlice + 1) * sliceStep : 0.40 * H;
  const hipsY = clamp(crotchY + 0.035 * H, 0.26 * H, 0.54 * H);

  // Stage B: Top-down skull crown scan (starts near top 0.96H and stops as soon as skull narrows at the neck),
  // so outstretched T-pose arms at ~0.65H can NEVER be mistaken for the widest "head" slice.
  let headMaxSlice = Math.floor(0.86 * numSlices);
  let maxHeadWidth = -1;
  const headScanTop = Math.floor(0.96 * numSlices);
  const headScanFloor = Math.floor(0.68 * numSlices);
  for (let s = headScanTop; s >= headScanFloor; s--) {
    if (sliceHeadCount[s] < 4) continue;
    const w = sliceHeadMaxX[s] - sliceHeadMinX[s];
    if (w > maxHeadWidth) {
      maxHeadWidth = w;
      headMaxSlice = s;
    } else if (
      maxHeadWidth > 0.09 * H &&
      s < headMaxSlice - 1 &&
      w < maxHeadWidth * 0.68
    ) {
      // Crossed under the chin into the neck — stop before reaching T-pose shoulders!
      break;
    }
  }
  const headCenterY = (headMaxSlice + 0.5) * sliceStep;

  // Detect outstretched arms height BEFORE searching for neck so a slim waist is NEVER mistaken for the neck!
  const outerArmYs: number[] = [];
  const outerArmUpperLimit = Math.min(0.82 * H, headCenterY - 0.065 * H);
  for (let i = 0; i < vCount; i++) {
    const x = vertices[i * 3];
    const y = vertices[i * 3 + 1];
    const z = vertices[i * 3 + 2];
    const ax = Math.abs(x);
    if (ax >= 0.21 * H && ax <= 0.34 * H && y >= hipsY - 0.05 * H && y <= outerArmUpperLimit && z > -0.15 * H) {
      outerArmYs.push(y);
    }
  }

  let approxShoulderY = hipsY + (headCenterY - hipsY) * 0.62;
  if (outerArmYs.length >= 6) {
    approxShoulderY = clamp(
      median(outerArmYs, approxShoulderY),
      hipsY + 0.12 * H,
      headCenterY - 0.065 * H
    );
  }

  // Stage C: Locate narrowest neck notch STRICTLY ABOVE approxShoulderY and BELOW headCenterY
  const neckSearchStart = clamp(
    Math.floor(((Math.max(hipsY + 0.14 * H, approxShoulderY + 0.02 * H)) / H) * numSlices),
    Math.floor(0.45 * numSlices),
    numSlices - 4
  );
  const neckSearchEnd = Math.max(
    neckSearchStart + 1,
    Math.min(headMaxSlice - 1, Math.floor(0.90 * numSlices))
  );

  let bestNeckSlice = Math.floor((neckSearchStart + neckSearchEnd) * 0.5);
  let minNeckScore = 1e9;
  for (let s = neckSearchStart; s <= neckSearchEnd; s++) {
    if (sliceCoreCount[s] < 3) continue;
    const w = Math.max(0, sliceCoreMaxX[s] - sliceCoreMinX[s]);
    const d = Math.max(0, sliceCoreMaxZ[s] - sliceCoreMinZ[s]);
    const score = w * 0.65 + d * 0.35;
    if (score < minNeckScore) {
      minNeckScore = score;
      bestNeckSlice = s;
    }
  }

  const neckY = clamp(
    (bestNeckSlice + 0.5) * sliceStep,
    Math.max(hipsY + 0.14 * H, approxShoulderY + 0.018 * H),
    Math.min(0.86 * H, headCenterY - 0.02 * H)
  );

  const torsoHeight = Math.max(0.14 * H, neckY - hipsY);
  const spineY = hipsY + torsoHeight * 0.35;
  const chestY = hipsY + torsoHeight * 0.72;
  const headY = clamp(neckY + (H - neckY) * 0.52, neckY + 0.05 * H, H - 0.03 * H);

  // Stage D: Detect torso wall X (`armStartX`) strictly below shoulder armpit height
  const colBins = 24;
  const colMaxX = 0.24 * H;
  const colMinY = new Float32Array(colBins).fill(1e9);
  const colMaxY = new Float32Array(colBins).fill(-1e9);
  const colCount = new Int32Array(colBins);
  const ribTop = Math.min(neckY - 0.01 * H, approxShoulderY + 0.01 * H);

  for (let i = 0; i < vCount; i++) {
    const ax = Math.abs(vertices[i * 3]);
    const y = vertices[i * 3 + 1];
    const z = vertices[i * 3 + 2];
    if (y < hipsY + 0.06 * torsoHeight || y > ribTop || z < -0.14 * H) continue;
    const b = Math.floor((ax / colMaxX) * colBins);
    if (b >= 0 && b < colBins) {
      if (y < colMinY[b]) colMinY[b] = y;
      if (y > colMaxY[b]) colMaxY[b] = y;
      colCount[b]++;
    }
  }

  let detectedWallX = 0.115 * H;
  const ribSpan = Math.max(0.08 * H, ribTop - (hipsY + 0.06 * torsoHeight));
  for (let b = Math.floor((0.075 * H / colMaxX) * colBins); b < colBins; b++) {
    const span = colCount[b] >= 3 ? colMaxY[b] - colMinY[b] : 0;
    if (span < ribSpan * 0.48) {
      detectedWallX = ((b + 0.5) / colBins) * colMaxX;
      break;
    }
  }
  const armStartX = clamp(detectedWallX, 0.08 * H, 0.165 * H);

  // Stage E: Trace Left/Right arm joints via median X-bands
  const extractArmSide = (side: 1 | -1) => {
    let maxArmAx = armStartX;
    for (let i = 0; i < vCount; i++) {
      const x = vertices[i * 3];
      const y = vertices[i * 3 + 1];
      const z = vertices[i * 3 + 2];
      if (x * side <= armStartX) continue;
      if (y < hipsY - 0.14 * H || y > neckY + 0.025 * H || z < -0.15 * H) continue;
      const ax = Math.abs(x);
      if (ax > maxArmAx) maxArmAx = ax;
    }

    const reach = maxArmAx - armStartX;
    if (reach <= 0.10 * H) {
      const sy = clamp(approxShoulderY, chestY - 0.01 * H, neckY - 0.015 * H);
      return {
        isWide: false,
        shoulder: [side * armStartX, sy, 0] as [number, number, number],
        elbow: [side * (armStartX + 0.02 * H), hipsY + torsoHeight * 0.45, 0] as [number, number, number],
        wrist: [side * (armStartX + 0.025 * H), hipsY + 0.02 * H, 0] as [number, number, number],
        tip: [side * (armStartX + 0.025 * H), hipsY - 0.06 * H, 0] as [number, number, number],
      };
    }

    const sampleBand = (
      axMin: number,
      axMax: number,
      fallbackX: number,
      fallbackY: number,
      fallbackZ: number,
      yMinBound = hipsY - 0.14 * H
    ): [number, number, number] => {
      const xs: number[] = [];
      const ys: number[] = [];
      const zs: number[] = [];
      for (let i = 0; i < vCount; i++) {
        const x = vertices[i * 3];
        const y = vertices[i * 3 + 1];
        const z = vertices[i * 3 + 2];
        if (x * side < axMin || x * side > axMax) continue;
        if (y < yMinBound || y > neckY + 0.02 * H || z < -0.15 * H) continue;
        xs.push(x);
        ys.push(y);
        zs.push(z);
      }
      return [
        median(xs, fallbackX),
        median(ys, fallbackY),
        median(zs, fallbackZ),
      ];
    };

    const rawShoulder = sampleBand(
      armStartX * 0.96,
      armStartX + reach * 0.18,
      side * (armStartX + 0.01 * H),
      approxShoulderY,
      0,
      Math.max(chestY - 0.04 * H, approxShoulderY - 0.09 * H)
    );
    rawShoulder[1] = clamp(rawShoulder[1], Math.max(chestY - 0.02 * H, approxShoulderY - 0.04 * H), neckY - 0.01 * H);

    const elbow = sampleBand(
      armStartX + reach * 0.36,
      armStartX + reach * 0.56,
      side * (armStartX + reach * 0.46),
      rawShoulder[1] - 0.02 * H,
      rawShoulder[2]
    );
    const wrist = sampleBand(
      armStartX + reach * 0.72,
      armStartX + reach * 0.87,
      side * (armStartX + reach * 0.80),
      elbow[1] - 0.015 * H,
      elbow[2]
    );
    const tip = sampleBand(
      armStartX + reach * 0.87,
      maxArmAx + 0.01 * H,
      side * maxArmAx,
      wrist[1],
      wrist[2]
    );

    return { isWide: true, shoulder: rawShoulder, elbow, wrist, tip };
  };

  const armL = extractArmSide(1);
  const armR = extractArmSide(-1);

  // Stage F: Trace Left/Right leg joints (thigh, knee, ankle)
  const extractLegSide = (side: 1 | -1) => {
    const sampleLegBand = (
      yMin: number,
      yMax: number,
      fixedY: number,
      fallbackX: number,
      fallbackZ: number
    ): [number, number, number] => {
      const xs: number[] = [];
      const zs: number[] = [];
      for (let i = 0; i < vCount; i++) {
        const x = vertices[i * 3];
        const y = vertices[i * 3 + 1];
        const z = vertices[i * 3 + 2];
        if (x * side < 0.012 * H || x * side > 0.20 * H) continue;
        if (y < yMin || y > yMax) continue;
        xs.push(x);
        zs.push(z);
      }
      return [median(xs, fallbackX), fixedY, median(zs, fallbackZ)];
    };

    const thigh = sampleLegBand(
      hipsY * 0.72,
      hipsY * 0.94,
      hipsY - 0.025 * H,
      side * 0.065 * H,
      0
    );
    const knee = sampleLegBand(
      hipsY * 0.40,
      hipsY * 0.58,
      hipsY * 0.49,
      thigh[0],
      thigh[2]
    );
    const ankle = sampleLegBand(
      0.03 * H,
      0.11 * H,
      0.04 * H,
      knee[0],
      knee[2]
    );

    return { thigh, knee, ankle };
  };

  const legL = extractLegSide(1);
  const legR = extractLegSide(-1);

  const joints: Record<DollBoneName, [number, number, number]> = {
    root: [0, 0, 0],
    hips: [0, hipsY, 0],
    spine: [0, spineY, 0],
    chest: [0, chestY, 0],
    neck: [0, neckY, 0],
    head: [0, headY, 0],
    clavicle_L: [armStartX * 0.46, armL.shoulder[1] + 0.012 * H, armL.shoulder[2]],
    upperArm_L: armL.shoulder,
    forearm_L: armL.elbow,
    hand_L: armL.wrist,
    clavicle_R: [-armStartX * 0.46, armR.shoulder[1] + 0.012 * H, armR.shoulder[2]],
    upperArm_R: armR.shoulder,
    forearm_R: armR.elbow,
    hand_R: armR.wrist,
    thigh_L: legL.thigh,
    shin_L: legL.knee,
    foot_L: legL.ankle,
    thigh_R: legR.thigh,
    shin_R: legR.knee,
    foot_R: legR.ankle,
  };

  return {
    height: H,
    hipsY,
    spineY,
    chestY,
    neckY,
    headY,
    armStartX,
    joints,
    handTip_L: armL.tip,
    handTip_R: armR.tip,
    isWideArms: armL.isWide || armR.isWide,
  };
}

function buildFittedBindRig(landmarks: AnatomicalLandmarks): {
  bonePositions: Record<DollBoneName, [number, number, number]>;
  bindQuaternions: Partial<Record<DollBoneName, THREE.Quaternion>>;
  handSocketScale: number;
  hipsOffsetScale: number;
  armOutwardBias: number;
} {
  const j = landmarks.joints;
  const down = new THREE.Vector3(0, -1, 0);

  const bonePositions = {} as Record<DollBoneName, [number, number, number]>;
  const bindQuaternions: Partial<Record<DollBoneName, THREE.Quaternion>> = {};

  bonePositions.root = [0, 0, 0];
  bonePositions.hips = [j.hips[0], j.hips[1], j.hips[2]];
  bonePositions.spine = [j.spine[0] - j.hips[0], j.spine[1] - j.hips[1], j.spine[2] - j.hips[2]];
  bonePositions.chest = [j.chest[0] - j.spine[0], j.chest[1] - j.spine[1], j.chest[2] - j.spine[2]];
  bonePositions.neck = [j.neck[0] - j.chest[0], j.neck[1] - j.chest[1], j.neck[2] - j.chest[2]];
  bonePositions.head = [j.head[0] - j.neck[0], j.head[1] - j.neck[1], j.head[2] - j.neck[2]];

  const buildChain = (
    clavBone: DollBoneName,
    upperBone: DollBoneName,
    foreBone: DollBoneName,
    handBone: DollBoneName,
    tipWorld: readonly [number, number, number]
  ) => {
    const pClav = new THREE.Vector3(...j[clavBone]);
    const pChest = new THREE.Vector3(...j.chest);
    const pShoulder = new THREE.Vector3(...j[upperBone]);
    const pElbow = new THREE.Vector3(...j[foreBone]);
    const pWrist = new THREE.Vector3(...j[handBone]);
    const pTip = new THREE.Vector3(...tipWorld);

    bonePositions[clavBone] = [pClav.x - pChest.x, pClav.y - pChest.y, pClav.z - pChest.z];
    bonePositions[upperBone] = [
      pShoulder.x - pClav.x,
      pShoulder.y - pClav.y,
      pShoulder.z - pClav.z,
    ];

    const vUpper = new THREE.Vector3().subVectors(pElbow, pShoulder);
    const upperLen = Math.max(0.05, vUpper.length());
    const uUpper = vUpper.clone().normalize();
    const qUpper = new THREE.Quaternion().setFromUnitVectors(down, uUpper);
    bindQuaternions[upperBone] = qUpper;

    bonePositions[foreBone] = [0, -upperLen, 0];

    const vFore = new THREE.Vector3().subVectors(pWrist, pElbow);
    const foreLen = Math.max(0.05, vFore.length());
    const uForeLocal = vFore.clone().normalize().applyQuaternion(qUpper.clone().invert()).normalize();
    const qFore = new THREE.Quaternion().setFromUnitVectors(down, uForeLocal);
    bindQuaternions[foreBone] = qFore;

    bonePositions[handBone] = [0, -foreLen, 0];

    const vHand = new THREE.Vector3().subVectors(pTip, pWrist);
    if (vHand.lengthSq() > 1e-5) {
      const qParentWorld = qUpper.clone().multiply(qFore);
      const uHandLocal = vHand.normalize().applyQuaternion(qParentWorld.invert()).normalize();
      bindQuaternions[handBone] = new THREE.Quaternion().setFromUnitVectors(down, uHandLocal);
    }

    return foreLen;
  };

  const foreLenL = buildChain('clavicle_L', 'upperArm_L', 'forearm_L', 'hand_L', landmarks.handTip_L);
  const foreLenR = buildChain('clavicle_R', 'upperArm_R', 'forearm_R', 'hand_R', landmarks.handTip_R);

  const buildLegChain = (
    thighBone: DollBoneName,
    shinBone: DollBoneName,
    footBone: DollBoneName
  ) => {
    const pHips = new THREE.Vector3(...j.hips);
    const pHip = new THREE.Vector3(...j[thighBone]);
    const pKnee = new THREE.Vector3(...j[shinBone]);
    const pAnkle = new THREE.Vector3(...j[footBone]);

    bonePositions[thighBone] = [pHip.x - pHips.x, pHip.y - pHips.y, pHip.z - pHips.z];

    const vThigh = new THREE.Vector3().subVectors(pKnee, pHip);
    const thighLen = Math.max(0.08, vThigh.length());
    const qThigh = new THREE.Quaternion().setFromUnitVectors(down, vThigh.clone().normalize());
    bindQuaternions[thighBone] = qThigh;

    bonePositions[shinBone] = [0, -thighLen, 0];

    const vShin = new THREE.Vector3().subVectors(pAnkle, pKnee);
    const shinLen = Math.max(0.08, vShin.length());
    const uShinLocal = vShin.clone().normalize().applyQuaternion(qThigh.clone().invert()).normalize();
    const qShin = new THREE.Quaternion().setFromUnitVectors(down, uShinLocal);
    bindQuaternions[shinBone] = qShin;

    bonePositions[footBone] = [0, -shinLen, 0];
  };

  buildLegChain('thigh_L', 'shin_L', 'foot_L');
  buildLegChain('thigh_R', 'shin_R', 'foot_R');

  const avgForeLen = (foreLenL + foreLenR) * 0.5;
  const handSocketScale = clamp(avgForeLen / 0.23, 0.55, 1.15);
  const hipsOffsetScale = clamp(landmarks.hipsY / 0.88, 0.45, 1.15);
  const armOutwardBias = landmarks.isWideArms ? 0.16 : 0;

  return {
    bonePositions,
    bindQuaternions,
    handSocketScale,
    hipsOffsetScale,
    armOutwardBias,
  };
}

/**
 * Computes anatomical region-aware skin weights so arms, legs, head/hair, and torso
 * deform cleanly without cross-limb bleeding, waist-arm pinching, or facial collapse.
 */
function computeAnatomicalSkinAttributes(
  geo: THREE.BufferGeometry,
  landmarks: AnatomicalLandmarks
): void {
  const posAttr = geo.getAttribute('position') as THREE.BufferAttribute;
  const count = posAttr.count;
  const H = landmarks.height;
  const j = landmarks.joints;
  const sigmaSq = Math.pow(0.042 * H, 2);

  const skinIndices = new Uint16Array(count * 4);
  const skinWeights = new Float32Array(count * 4);

  const minShoulderZ = Math.min(j.upperArm_L[2], j.upperArm_R[2]);
  const headTop: [number, number, number] = [0, H, 0];

  const armMinYL = Math.min(j.upperArm_L[1], j.forearm_L[1], j.hand_L[1], landmarks.handTip_L[1]);
  const armMaxYL = Math.max(j.upperArm_L[1], j.forearm_L[1], j.hand_L[1], landmarks.handTip_L[1]);
  const armMinYR = Math.min(j.upperArm_R[1], j.forearm_R[1], j.hand_R[1], landmarks.handTip_R[1]);
  const armMaxYR = Math.max(j.upperArm_R[1], j.forearm_R[1], j.hand_R[1], landmarks.handTip_R[1]);
  const maxArmY = Math.max(armMaxYL, armMaxYR);

  const assignWeighted = (
    vi: number,
    candidates: Array<{ bone: DollBoneName; weight: number }>
  ) => {
    candidates.sort((a, b) => b.weight - a.weight);
    const b0 = candidates[0] ?? { bone: 'hips' as DollBoneName, weight: 1 };
    const b1 = candidates[1] ?? { bone: b0.bone, weight: 0 };
    const b2 = candidates[2] ?? { bone: b0.bone, weight: 0 };
    const b3 = candidates[3] ?? { bone: b0.bone, weight: 0 };
    const norm = normalizeSkinWeights(
      DOLL_BONE_INDEX[b0.bone],
      b0.weight,
      DOLL_BONE_INDEX[b1.bone],
      b1.weight,
      DOLL_BONE_INDEX[b2.bone],
      b2.weight,
      DOLL_BONE_INDEX[b3.bone],
      b3.weight
    );
    const o = vi * 4;
    skinIndices[o] = norm.indices[0];
    skinIndices[o + 1] = norm.indices[1];
    skinIndices[o + 2] = norm.indices[2];
    skinIndices[o + 3] = norm.indices[3];
    skinWeights[o] = norm.weights[0];
    skinWeights[o + 1] = norm.weights[1];
    skinWeights[o + 2] = norm.weights[2];
    skinWeights[o + 3] = norm.weights[3];
  };

  for (let i = 0; i < count; i++) {
    const vx = posAttr.getX(i);
    const vy = posAttr.getY(i);
    const vz = posAttr.getZ(i);

    const dArmL = Math.min(
      distSqToTuple(vx, vy, vz, j.upperArm_L, j.forearm_L),
      distSqToTuple(vx, vy, vz, j.forearm_L, j.hand_L),
      distSqToTuple(vx, vy, vz, j.hand_L, landmarks.handTip_L)
    );
    const dArmR = Math.min(
      distSqToTuple(vx, vy, vz, j.upperArm_R, j.forearm_R),
      distSqToTuple(vx, vy, vz, j.forearm_R, j.hand_R),
      distSqToTuple(vx, vy, vz, j.hand_R, landmarks.handTip_R)
    );
    const dHead = distSqToTuple(vx, vy, vz, j.neck, headTop);

    // 1. Head / face / upper hair region (strictly protects face, eyes, ears, and crown from arm pull)
    const isAboveChin = vy >= landmarks.neckY + 0.012 * H;
    const isFarOutRaisedArm =
      Math.abs(vx) > landmarks.armStartX * 1.18 &&
      vy < landmarks.neckY + 0.08 * H &&
      vy <= maxArmY + 0.055 * H &&
      Math.min(dArmL, dArmR) < dHead * 0.72;

    if (isAboveChin && !isFarOutRaisedArm) {
      const tHead = clamp((vy - (landmarks.neckY + 0.01 * H)) / (0.055 * H), 0, 1);
      assignWeighted(i, [
        { bone: 'head', weight: tHead },
        { bone: 'neck', weight: 1 - tHead },
      ]);
      continue;
    }

    // 2. Long back hair hanging below neck behind the shoulders (stays on head/chest, never grabbed by arms)
    if (
      vz < minShoulderZ - 0.055 * H &&
      Math.abs(vx) < landmarks.armStartX * 1.55 &&
      vy > landmarks.hipsY + 0.06 * H
    ) {
      const tTop = clamp(
        (vy - landmarks.chestY) / Math.max(0.05 * H, landmarks.neckY - landmarks.chestY),
        0,
        1
      );
      assignWeighted(i, [
        { bone: 'head', weight: 0.25 + 0.55 * tTop },
        { bone: 'chest', weight: 0.75 - 0.55 * tTop },
      ]);
      continue;
    }

    // 3. Left Arm region (+X, tightly bounded to Left arm vertical envelope so wide skirts stay free)
    const dTorso = Math.min(
      distSqToTuple(vx, vy, vz, j.hips, j.spine),
      distSqToTuple(vx, vy, vz, j.spine, j.chest),
      distSqToTuple(vx, vy, vz, j.chest, j.neck)
    );
    if (
      vx > landmarks.armStartX * 0.85 &&
      vy >= Math.min(armMinYL - 0.10 * H, landmarks.hipsY) &&
      vy <= Math.max(armMaxYL + 0.08 * H, landmarks.neckY + 0.03 * H) &&
      dArmL <= dTorso * 1.35
    ) {
      const dClav = distSqToTuple(vx, vy, vz, j.clavicle_L, j.upperArm_L);
      const dUpper = distSqToTuple(vx, vy, vz, j.upperArm_L, j.forearm_L);
      const dFore = distSqToTuple(vx, vy, vz, j.forearm_L, j.hand_L);
      const dHand = distSqToTuple(vx, vy, vz, j.hand_L, landmarks.handTip_L);

      const seamT = clamp(
        (landmarks.armStartX * 1.12 - vx) / Math.max(0.02 * H, landmarks.armStartX * 0.28),
        0,
        0.35
      );
      const armScale = 1 - seamT;
      const wClav = 1 / Math.pow(dClav + sigmaSq, 2);
      const wUpper = 1 / Math.pow(dUpper + sigmaSq, 2);
      const wFore = 1 / Math.pow(dFore + sigmaSq, 2);
      const wHand = 1 / Math.pow(dHand + sigmaSq, 2);
      const armSum = wClav + wUpper + wFore + wHand || 1;

      assignWeighted(i, [
        { bone: 'clavicle_L', weight: (wClav / armSum) * armScale },
        { bone: 'upperArm_L', weight: (wUpper / armSum) * armScale },
        { bone: 'forearm_L', weight: (wFore / armSum) * armScale },
        { bone: 'hand_L', weight: (wHand / armSum) * armScale },
        { bone: 'chest', weight: seamT },
      ]);
      continue;
    }

    // 4. Right Arm region (-X)
    if (
      vx < -landmarks.armStartX * 0.85 &&
      vy >= Math.min(armMinYR - 0.10 * H, landmarks.hipsY) &&
      vy <= Math.max(armMaxYR + 0.08 * H, landmarks.neckY + 0.03 * H) &&
      dArmR <= dTorso * 1.35
    ) {
      const dClav = distSqToTuple(vx, vy, vz, j.clavicle_R, j.upperArm_R);
      const dUpper = distSqToTuple(vx, vy, vz, j.upperArm_R, j.forearm_R);
      const dFore = distSqToTuple(vx, vy, vz, j.forearm_R, j.hand_R);
      const dHand = distSqToTuple(vx, vy, vz, j.hand_R, landmarks.handTip_R);

      const seamT = clamp(
        (landmarks.armStartX * 1.12 + vx) / Math.max(0.02 * H, landmarks.armStartX * 0.28),
        0,
        0.35
      );
      const armScale = 1 - seamT;
      const wClav = 1 / Math.pow(dClav + sigmaSq, 2);
      const wUpper = 1 / Math.pow(dUpper + sigmaSq, 2);
      const wFore = 1 / Math.pow(dFore + sigmaSq, 2);
      const wHand = 1 / Math.pow(dHand + sigmaSq, 2);
      const armSum = wClav + wUpper + wFore + wHand || 1;

      assignWeighted(i, [
        { bone: 'clavicle_R', weight: (wClav / armSum) * armScale },
        { bone: 'upperArm_R', weight: (wUpper / armSum) * armScale },
        { bone: 'forearm_R', weight: (wFore / armSum) * armScale },
        { bone: 'hand_R', weight: (wHand / armSum) * armScale },
        { bone: 'chest', weight: seamT },
      ]);
      continue;
    }

    // 5. Legs & skirt region (strictly split Left vs Right, smooth hip/pelvis blend)
    if (vy < landmarks.hipsY - 0.01 * H) {
      const isLeft = vx >= 0;
      const bThigh: DollBoneName = isLeft ? 'thigh_L' : 'thigh_R';
      const bShin: DollBoneName = isLeft ? 'shin_L' : 'shin_R';
      const bFoot: DollBoneName = isLeft ? 'foot_L' : 'foot_R';

      const footEnd: [number, number, number] = [j[bFoot][0], 0, j[bFoot][2] + 0.06 * H];
      const dThigh = distSqToTuple(vx, vy, vz, j[bThigh], j[bShin]);
      const dShin = distSqToTuple(vx, vy, vz, j[bShin], j[bFoot]);
      const dFoot = distSqToTuple(vx, vy, vz, j[bFoot], footEnd);

      const hipBlend = clamp((vy - (landmarks.hipsY - 0.085 * H)) / (0.075 * H), 0, 1);
      const legScale = 1 - hipBlend;
      const wThigh = 1 / Math.pow(dThigh + sigmaSq, 2);
      const wShin = 1 / Math.pow(dShin + sigmaSq, 2);
      const wFoot = 1 / Math.pow(dFoot + sigmaSq, 2);
      const legSum = wThigh + wShin + wFoot || 1;

      assignWeighted(i, [
        { bone: bThigh, weight: (wThigh / legSum) * legScale },
        { bone: bShin, weight: (wShin / legSum) * legScale },
        { bone: bFoot, weight: (wFoot / legSum) * legScale },
        { bone: 'hips', weight: hipBlend },
      ]);
      continue;
    }

    // 6. Central Torso & Neck region
    const dHips = distSqToTuple(vx, vy, vz, j.hips, j.spine);
    const dSpine = distSqToTuple(vx, vy, vz, j.spine, j.chest);
    const dChest = distSqToTuple(vx, vy, vz, j.chest, j.neck);
    const dNeck = distSqToTuple(vx, vy, vz, j.neck, j.head);

    const wHips = 1 / Math.pow(dHips + sigmaSq, 2);
    const wSpine = 1 / Math.pow(dSpine + sigmaSq, 2);
    const wChest = 1 / Math.pow(dChest + sigmaSq, 2);
    const wNeck = 1 / Math.pow(dNeck + sigmaSq, 2);
    const torsoSum = wHips + wSpine + wChest + wNeck || 1;

    const candidates: Array<{ bone: DollBoneName; weight: number }> = [
      { bone: 'hips', weight: wHips / torsoSum },
      { bone: 'spine', weight: wSpine / torsoSum },
      { bone: 'chest', weight: wChest / torsoSum },
      { bone: 'neck', weight: wNeck / torsoSum },
    ];

    if (vy > landmarks.chestY - 0.02 * H && Math.abs(vx) > landmarks.armStartX * 0.68) {
      const clavBone: DollBoneName = vx >= 0 ? 'clavicle_L' : 'clavicle_R';
      candidates.push({ bone: clavBone, weight: 0.22 });
    }

    assignWeighted(i, candidates);
  }

  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));
}

/**
 * Normalizes a loaded Three.js scene and extracts its auto-detected anatomical markers
 * for previewing or fine-tuning in the Mixamo-style Joint Placement Wizard.
 */
export function extractSceneWizardMarkers(
  gltfOrObject: THREE.Object3D,
  flipFacing = false
): RigWizardMarkers {
  const { allVerts, targetHeight } = extractNormalizedSceneData(gltfOrObject, flipFacing);
  const landmarks = detectAnatomicalLandmarks(allVerts, targetHeight);
  return landmarksToWizardMarkers(landmarks);
}

function extractNormalizedSceneData(
  gltfOrObject: THREE.Object3D,
  flipFacing = false
): {
  sourceMeshes: Array<{ geometry: THREE.BufferGeometry; material: any }>;
  allVerts: Float32Array;
  targetHeight: number;
} {
  const sceneRoot = gltfOrObject.clone(true);
  sceneRoot.traverse((obj: any) => {
    if (obj.isSkinnedMesh && obj.skeleton) {
      obj.skeleton.pose();
    }
  });
  sceneRoot.updateMatrixWorld(true);

  const sourceMeshes: Array<{ geometry: THREE.BufferGeometry; material: any }> = [];
  sceneRoot.traverse((obj: any) => {
    if (obj.isMesh && obj.geometry) {
      const g = obj.geometry.clone();
      g.deleteAttribute('skinIndex');
      g.deleteAttribute('skinWeight');
      g.applyMatrix4(obj.matrixWorld);
      if (!g.getAttribute('normal')) {
        g.computeVertexNormals();
      }
      sourceMeshes.push({ geometry: g, material: obj.material });
    }
  });

  if (sourceMeshes.length === 0) {
    throw new Error('No se encontró ninguna malla 3D (mesh) en el modelo cargado.');
  }

  const globalBox = new THREE.Box3();
  for (const item of sourceMeshes) {
    item.geometry.computeBoundingBox();
    if (item.geometry.boundingBox) {
      globalBox.union(item.geometry.boundingBox);
    }
  }

  const rawHeight = Math.max(1e-4, globalBox.max.y - globalBox.min.y);
  const targetHeight = 1.68;
  const scaleFactor = targetHeight / rawHeight;
  const cx = (globalBox.min.x + globalBox.max.x) * 0.5;
  const cz = (globalBox.min.z + globalBox.max.z) * 0.5;
  const cy = globalBox.min.y;

  for (const item of sourceMeshes) {
    item.geometry.translate(-cx, -cy, -cz);
    item.geometry.scale(scaleFactor, scaleFactor, scaleFactor);
  }

  let feetZSum = 0;
  let feetCount = 0;
  let shinZSum = 0;
  let shinCount = 0;
  for (const item of sourceMeshes) {
    const pos = item.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      const z = pos.getZ(i);
      if (y >= 0.005 * targetHeight && y <= 0.08 * targetHeight) {
        feetZSum += z;
        feetCount++;
      } else if (y >= 0.11 * targetHeight && y <= 0.23 * targetHeight) {
        shinZSum += z;
        shinCount++;
      }
    }
  }

  const autoFlip =
    feetCount > 10 &&
    shinCount > 10 &&
    feetZSum / feetCount - shinZSum / shinCount < -0.012 * targetHeight;
  const shouldFlip = flipFacing ? !autoFlip : autoFlip;

  for (const item of sourceMeshes) {
    if (shouldFlip) {
      item.geometry.rotateY(Math.PI);
    }
    item.geometry.computeBoundingBox();
    item.geometry.computeBoundingSphere();

    if (!item.geometry.getAttribute('uv')) {
      const posAttr = item.geometry.getAttribute('position') as THREE.BufferAttribute;
      const uvArray = new Float32Array(posAttr.count * 2);
      const boxUv = item.geometry.boundingBox!;
      const hUv = boxUv.max.y - boxUv.min.y || 1.0;
      for (let i = 0; i < posAttr.count; i++) {
        const x = posAttr.getX(i);
        const y = posAttr.getY(i);
        const z = posAttr.getZ(i);
        const u = 0.5 + Math.atan2(z, x) / (2 * Math.PI);
        const v = clamp((y - boxUv.min.y) / hUv, 0, 1);
        uvArray[i * 2] = u;
        uvArray[i * 2 + 1] = v;
      }
      item.geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvArray, 2));
    }
  }

  let totalVerts = 0;
  for (const item of sourceMeshes) {
    totalVerts += item.geometry.getAttribute('position').count;
  }
  const allVerts = new Float32Array(totalVerts * 3);
  let vCursor = 0;
  for (const item of sourceMeshes) {
    const pos = item.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      allVerts[vCursor++] = pos.getX(i);
      allVerts[vCursor++] = pos.getY(i);
      allVerts[vCursor++] = pos.getZ(i);
    }
  }

  return { sourceMeshes, allVerts, targetHeight };
}

/**
 * Automatically extracts geometry from a loaded GLTF/OBJ scene, normalizes geometry into local object space
 * (bottom at y = 0, centered at x=0, z=0, facing +Z, height ~1.68m), detects anatomical landmarks for chibi/anime/humanoid proportions,
 * scales the 20-bone SoulDoll skeleton to match, computes region-isolated skin weights,
 * and returns a fully rigged DollRig3D ready for all gameplay poses & hand-socket weapons.
 */
export function autoRigLoadedScene(
  gltfOrObject: THREE.Object3D,
  textureOrOptions?: THREE.Texture | AutoRigOptions
): DollRig3D {
  const options: AutoRigOptions =
    textureOrOptions && 'isTexture' in textureOrOptions
      ? { customTexture: textureOrOptions }
      : (textureOrOptions as AutoRigOptions) ?? {};

  const customTexture = options.customTexture ?? undefined;
  const isGltfTextureSpace = options.isGltfTextureSpace ?? true;

  // 1-4. Extract, reset to bind pose, normalize height to 1.68m, auto-orient +Z, and build UVs if absent
  const { sourceMeshes, allVerts, targetHeight } = extractNormalizedSceneData(
    gltfOrObject,
    options.flipFacing ?? false
  );

  let landmarks = options.wizardMarkers
    ? wizardMarkersToLandmarks(options.wizardMarkers)
    : detectAnatomicalLandmarks(allVerts, targetHeight);
  if (options.customLandmarks) {
    landmarks = {
      ...landmarks,
      ...options.customLandmarks,
      joints: {
        ...landmarks.joints,
        ...(options.customLandmarks.joints ?? {}),
      },
    };
  }
  const fitted = buildFittedBindRig(landmarks);

  // 5. Skin every sub-mesh with region-isolated anatomical bone weights
  const skinnedMeshes: THREE.SkinnedMesh[] = [];
  for (const item of sourceMeshes) {
    const geo = item.geometry;
    computeAnatomicalSkinAttributes(geo, landmarks);

    let matToUse: THREE.Material | THREE.Material[];
    if (customTexture) {
      const texClone = customTexture.clone();
      texClone.colorSpace = THREE.SRGBColorSpace;
      texClone.flipY = !isGltfTextureSpace;
      texClone.wrapS = THREE.RepeatWrapping;
      texClone.wrapT = THREE.RepeatWrapping;
      texClone.needsUpdate = true;
      matToUse = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: texClone,
        roughness: 0.65,
        metalness: 0.05,
        side: THREE.DoubleSide,
      });
    } else {
      matToUse = item.material;
      if (Array.isArray(matToUse)) {
        matToUse = matToUse.map((m: any) => {
          if (m && m.isMaterial) {
            const cloned = m.clone();
            cloned.side = THREE.DoubleSide;
            cloned.needsUpdate = true;
            return cloned;
          }
          return m;
        });
      } else if (matToUse && (matToUse as any).isMaterial) {
        const cloned = (matToUse as THREE.Material).clone();
        cloned.side = THREE.DoubleSide;
        cloned.needsUpdate = true;
        matToUse = cloned;
      } else {
        matToUse = new THREE.MeshStandardMaterial({
          color: 0xd8d2e5,
          roughness: 0.65,
          metalness: 0.05,
          side: THREE.DoubleSide,
        });
      }
    }

    const sm = new THREE.SkinnedMesh(geo, matToUse);
    sm.name = `AutoRiggedCustomMesh_${skinnedMeshes.length}`;
    sm.castShadow = true;
    sm.receiveShadow = true;
    sm.frustumCulled = false;
    skinnedMeshes.push(sm);
  }

  // 6. Construct DollRig3D with fitted bones, bind quaternions, and proportional sockets
  const setup: CustomRigSetup = {
    skinnedMeshes,
    bonePositions: fitted.bonePositions,
    bindQuaternions: fitted.bindQuaternions,
    armOutwardBias: fitted.armOutwardBias,
    handSocketScale: fitted.handSocketScale,
    hipsOffsetScale: fitted.hipsOffsetScale,
  };

  return new DollRig3D('cuerpo_paladin', setup);
}

