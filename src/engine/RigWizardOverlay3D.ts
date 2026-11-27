import * as THREE from 'three';
import type { RigWizardMarkers } from './DollAutoRigger.ts';

export type WizardMarkerId =
  | 'head'
  | 'neck'
  | 'hips'
  | 'shoulderL'
  | 'shoulderR'
  | 'elbowL'
  | 'elbowR'
  | 'wristL'
  | 'wristR'
  | 'kneeL'
  | 'kneeR'
  | 'ankleL'
  | 'ankleR';

export interface WizardMarkerSpec {
  id: WizardMarkerId;
  label: string;
  shortLabel: string;
  side: 'center' | 'L' | 'R';
  pair?: WizardMarkerId;
  color: number;
  radius: number;
}

export const WIZARD_MARKER_SPECS: readonly WizardMarkerSpec[] = [
  { id: 'head', label: 'Cabeza', shortLabel: 'Cabeza', side: 'center', color: 0xe8b84a, radius: 0.036 },
  { id: 'neck', label: 'Cuello / Barbilla', shortLabel: 'Cuello', side: 'center', color: 0xf4dc8a, radius: 0.034 },
  { id: 'hips', label: 'Cadera / Pelvis', shortLabel: 'Cadera', side: 'center', color: 0xe8b84a, radius: 0.042 },
  { id: 'shoulderL', label: 'Hombro Izq. (+X)', shortLabel: 'Hombro I', side: 'L', pair: 'shoulderR', color: 0x5fe3d2, radius: 0.033 },
  { id: 'shoulderR', label: 'Hombro Der. (-X)', shortLabel: 'Hombro D', side: 'R', pair: 'shoulderL', color: 0xff8c42, radius: 0.033 },
  { id: 'elbowL', label: 'Codo Izq. (+X)', shortLabel: 'Codo I', side: 'L', pair: 'elbowR', color: 0x5fe3d2, radius: 0.030 },
  { id: 'elbowR', label: 'Codo Der. (-X)', shortLabel: 'Codo D', side: 'R', pair: 'elbowL', color: 0xff8c42, radius: 0.030 },
  { id: 'wristL', label: 'Muñeca Izq. (+X)', shortLabel: 'Muñeca I', side: 'L', pair: 'wristR', color: 0x5fe3d2, radius: 0.028 },
  { id: 'wristR', label: 'Muñeca Der. (-X)', shortLabel: 'Muñeca D', side: 'R', pair: 'wristL', color: 0xff8c42, radius: 0.028 },
  { id: 'kneeL', label: 'Rodilla Izq. (+X)', shortLabel: 'Rodilla I', side: 'L', pair: 'kneeR', color: 0x5fe3d2, radius: 0.033 },
  { id: 'kneeR', label: 'Rodilla Der. (-X)', shortLabel: 'Rodilla D', side: 'R', pair: 'kneeL', color: 0xff8c42, radius: 0.033 },
  { id: 'ankleL', label: 'Tobillo Izq. (+X)', shortLabel: 'Tobillo I', side: 'L', pair: 'ankleR', color: 0x5fe3d2, radius: 0.029 },
  { id: 'ankleR', label: 'Tobillo Der. (-X)', shortLabel: 'Tobillo D', side: 'R', pair: 'ankleL', color: 0xff8c42, radius: 0.029 },
] as const;

const SPEC_MAP = new Map<WizardMarkerId, WizardMarkerSpec>(
  WIZARD_MARKER_SPECS.map((s) => [s.id, s])
);

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export function cloneWizardMarkers(m: RigWizardMarkers): RigWizardMarkers {
  return {
    height: m.height,
    hipsY: m.hipsY,
    neckY: m.neckY,
    headY: m.headY,
    shoulderL: [...m.shoulderL],
    shoulderR: [...m.shoulderR],
    elbowL: [...m.elbowL],
    elbowR: [...m.elbowR],
    wristL: [...m.wristL],
    wristR: [...m.wristR],
    handTipL: [...m.handTipL],
    handTipR: [...m.handTipR],
    thighL: [...m.thighL],
    thighR: [...m.thighR],
    kneeL: [...m.kneeL],
    kneeR: [...m.kneeR],
    ankleL: [...m.ankleL],
    ankleR: [...m.ankleR],
  };
}

export function getWizardMarkerPosition(
  m: RigWizardMarkers,
  id: WizardMarkerId
): [number, number, number] {
  switch (id) {
    case 'hips':
      return [0, m.hipsY, 0];
    case 'neck':
      return [0, m.neckY, 0];
    case 'head':
      return [0, m.headY, 0];
    case 'shoulderL':
      return [...m.shoulderL];
    case 'shoulderR':
      return [...m.shoulderR];
    case 'elbowL':
      return [...m.elbowL];
    case 'elbowR':
      return [...m.elbowR];
    case 'wristL':
      return [...m.wristL];
    case 'wristR':
      return [...m.wristR];
    case 'kneeL':
      return [...m.kneeL];
    case 'kneeR':
      return [...m.kneeR];
    case 'ankleL':
      return [...m.ankleL];
    case 'ankleR':
      return [...m.ankleR];
  }
}

/**
 * Pure update helper used by both 3D viewport marker dragging and fine X/Y/Z controls.
 * Enforces anatomical ordering, centerline constraints, handTip tracking, and optional L/R symmetry.
 */
export function applyWizardMarkerPosition(
  current: RigWizardMarkers,
  id: WizardMarkerId,
  nextPos: readonly [number, number, number],
  mirrorSymmetry: boolean
): RigWizardMarkers {
  const m = cloneWizardMarkers(current);
  const H = Math.max(0.4, m.height);

  if (id === 'hips') {
    m.hipsY = clamp(nextPos[1], 0.18 * H, Math.min(0.62 * H, m.neckY - 0.12 * H));
    m.thighL[1] = m.hipsY - 0.03 * H;
    m.thighR[1] = m.hipsY - 0.03 * H;
    return m;
  }

  if (id === 'neck') {
    m.neckY = clamp(nextPos[1], m.hipsY + 0.12 * H, Math.min(0.90 * H, m.headY - 0.04 * H));
    return m;
  }

  if (id === 'head') {
    m.headY = clamp(nextPos[1], m.neckY + 0.04 * H, H - 0.01 * H);
    return m;
  }

  const spec = SPEC_MAP.get(id);
  if (!spec) return m;

  const isLeft = spec.side === 'L';
  const sign = isLeft ? 1 : -1;
  const clampedX = isLeft
    ? clamp(nextPos[0], 0.025 * H, 0.55 * H)
    : clamp(nextPos[0], -0.55 * H, -0.025 * H);
  const clampedY = clamp(nextPos[1], 0.01 * H, 0.96 * H);
  const clampedZ = clamp(nextPos[2], -0.45 * H, 0.45 * H);
  const tuple: [number, number, number] = [clampedX, clampedY, clampedZ];

  const updatePair = (
    key: Exclude<WizardMarkerId, 'hips' | 'neck' | 'head'>,
    val: [number, number, number]
  ) => {
    if (key === 'wristL') {
      const dx = val[0] - m.wristL[0];
      const dy = val[1] - m.wristL[1];
      const dz = val[2] - m.wristL[2];
      m.wristL = val;
      m.handTipL = [m.handTipL[0] + dx, m.handTipL[1] + dy, m.handTipL[2] + dz];
      return;
    }
    if (key === 'wristR') {
      const dx = val[0] - m.wristR[0];
      const dy = val[1] - m.wristR[1];
      const dz = val[2] - m.wristR[2];
      m.wristR = val;
      m.handTipR = [m.handTipR[0] + dx, m.handTipR[1] + dy, m.handTipR[2] + dz];
      return;
    }
    if (key === 'kneeL') {
      m.kneeL = val;
      m.thighL[0] = clamp(Math.abs(val[0]), 0.045 * H, 0.12 * H);
      return;
    }
    if (key === 'kneeR') {
      m.kneeR = val;
      m.thighR[0] = -clamp(Math.abs(val[0]), 0.045 * H, 0.12 * H);
      return;
    }
    if (key === 'shoulderL') {
      m.shoulderL = [clamp(val[0], 0.045 * H, 0.24 * H), val[1], val[2]];
      return;
    }
    if (key === 'shoulderR') {
      m.shoulderR = [clamp(val[0], -0.24 * H, -0.045 * H), val[1], val[2]];
      return;
    }
    m[key] = val;
  };

  updatePair(id, tuple);
  if (mirrorSymmetry && spec.pair && spec.pair !== 'hips' && spec.pair !== 'neck' && spec.pair !== 'head') {
    const mirrorVal: [number, number, number] = [
      -sign * Math.abs(tuple[0]),
      tuple[1],
      tuple[2],
    ];
    updatePair(spec.pair, mirrorVal);
  }

  return m;
}

/**
 * Interactive 3D Mixamo-style joint placement gizmo overlay.
 * Renders colored depth-independent spheres for each joint + a live skeleton wireframe.
 */
export class RigWizardOverlay3D {
  readonly group = new THREE.Group();
  private readonly markerMeshes = new Map<WizardMarkerId, THREE.Mesh>();
  private readonly markerMaterials = new Map<WizardMarkerId, THREE.MeshBasicMaterial>();
  private readonly selectionHalo: THREE.Mesh;
  private readonly skeletonLines: THREE.LineSegments;
  private readonly linePositions = new Float32Array(18 * 2 * 3);
  private selectedId: WizardMarkerId | null = 'neck';
  private hoveredId: WizardMarkerId | null = null;

  constructor(initialMarkers?: RigWizardMarkers) {
    this.group.name = 'MixamoRigWizardOverlay3D';
    this.group.visible = false;

    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute('position', new THREE.BufferAttribute(this.linePositions, 3));
    const lineMat = new THREE.LineBasicMaterial({
      color: 0xf4dc8a,
      depthTest: false,
      transparent: true,
      opacity: 0.92,
    });
    this.skeletonLines = new THREE.LineSegments(lineGeo, lineMat);
    this.skeletonLines.renderOrder = 997;
    this.skeletonLines.frustumCulled = false;
    this.group.add(this.skeletonLines);

    for (const spec of WIZARD_MARKER_SPECS) {
      const geo = new THREE.SphereGeometry(spec.radius, 14, 12);
      const mat = new THREE.MeshBasicMaterial({
        color: spec.color,
        depthTest: false,
        transparent: true,
        opacity: 0.94,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.name = `WizardMarker_${spec.id}`;
      mesh.userData.wizardMarkerId = spec.id;
      mesh.renderOrder = 999;
      this.group.add(mesh);
      this.markerMeshes.set(spec.id, mesh);
      this.markerMaterials.set(spec.id, mat);
    }

    const haloGeo = new THREE.RingGeometry(0.044, 0.056, 24);
    const haloMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      side: THREE.DoubleSide,
      depthTest: false,
      transparent: true,
      opacity: 0.96,
    });
    this.selectionHalo = new THREE.Mesh(haloGeo, haloMat);
    this.selectionHalo.renderOrder = 1000;
    this.selectionHalo.visible = false;
    this.group.add(this.selectionHalo);

    if (initialMarkers) {
      this.updateFromMarkers(initialMarkers);
    }
  }

  getHitMeshes(): THREE.Object3D[] {
    return Array.from(this.markerMeshes.values());
  }

  setVisible(visible: boolean): void {
    this.group.visible = visible;
  }

  setSelectedMarker(id: WizardMarkerId | null): void {
    this.selectedId = id;
    this.refreshHighlights();
  }

  setHoveredMarker(id: WizardMarkerId | null): void {
    if (this.hoveredId === id) return;
    this.hoveredId = id;
    this.refreshHighlights();
  }

  orientHaloTowardCamera(camera: THREE.Camera): void {
    if (this.selectionHalo.visible) {
      this.selectionHalo.quaternion.copy(camera.quaternion);
    }
  }

  private refreshHighlights(): void {
    for (const spec of WIZARD_MARKER_SPECS) {
      const mesh = this.markerMeshes.get(spec.id);
      const mat = this.markerMaterials.get(spec.id);
      if (!mesh || !mat) continue;
      const isSelected = spec.id === this.selectedId;
      const isHovered = spec.id === this.hoveredId;
      const scale = isSelected ? 1.32 : isHovered ? 1.2 : 1.0;
      mesh.scale.setScalar(scale);
      mat.color.setHex(isSelected ? 0xffffff : spec.color);
    }

    if (this.selectedId) {
      const targetMesh = this.markerMeshes.get(this.selectedId);
      if (targetMesh) {
        this.selectionHalo.position.copy(targetMesh.position);
        this.selectionHalo.visible = true;
      } else {
        this.selectionHalo.visible = false;
      }
    } else {
      this.selectionHalo.visible = false;
    }
  }

  updateFromMarkers(m: RigWizardMarkers): void {
    for (const spec of WIZARD_MARKER_SPECS) {
      const mesh = this.markerMeshes.get(spec.id);
      if (!mesh) continue;
      const pos = getWizardMarkerPosition(m, spec.id);
      mesh.position.set(pos[0], pos[1], pos[2]);
    }

    const hips: [number, number, number] = [0, m.hipsY, 0];
    const spine: [number, number, number] = [0, m.hipsY + (m.neckY - m.hipsY) * 0.35, 0];
    const chest: [number, number, number] = [0, m.hipsY + (m.neckY - m.hipsY) * 0.72, 0];
    const neck: [number, number, number] = [0, m.neckY, 0];
    const head: [number, number, number] = [0, m.headY, 0];

    const segments: Array<[readonly [number, number, number], readonly [number, number, number]]> = [
      [hips, spine],
      [spine, chest],
      [chest, neck],
      [neck, head],
      [chest, m.shoulderL],
      [m.shoulderL, m.elbowL],
      [m.elbowL, m.wristL],
      [m.wristL, m.handTipL],
      [chest, m.shoulderR],
      [m.shoulderR, m.elbowR],
      [m.elbowR, m.wristR],
      [m.wristR, m.handTipR],
      [hips, m.thighL],
      [m.thighL, m.kneeL],
      [m.kneeL, m.ankleL],
      [hips, m.thighR],
      [m.thighR, m.kneeR],
    ];
    // Put right shin->ankle inside last slot? We have 18 segments total, resize cleanly
    segments.push([m.kneeR, m.ankleR]);

    const needed = segments.length * 6;
    const attr = this.skeletonLines.geometry.getAttribute('position') as THREE.BufferAttribute;
    let arr = attr.array as Float32Array;
    if (arr.length !== needed) {
      arr = new Float32Array(needed);
      this.skeletonLines.geometry.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    }

    let c = 0;
    for (const [a, b] of segments) {
      arr[c++] = a[0];
      arr[c++] = a[1];
      arr[c++] = a[2];
      arr[c++] = b[0];
      arr[c++] = b[1];
      arr[c++] = b[2];
    }
    (this.skeletonLines.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    this.skeletonLines.geometry.computeBoundingSphere();
    this.refreshHighlights();
  }

  dispose(): void {
    for (const mesh of this.markerMeshes.values()) {
      mesh.geometry.dispose();
    }
    for (const mat of this.markerMaterials.values()) {
      mat.dispose();
    }
    this.markerMeshes.clear();
    this.markerMaterials.clear();
    this.selectionHalo.geometry.dispose();
    (this.selectionHalo.material as THREE.Material).dispose();
    this.skeletonLines.geometry.dispose();
    (this.skeletonLines.material as THREE.Material).dispose();
  }
}
