import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { ALL_CONTAINER_IDS, getBodyContainer } from '../../../data/containers.ts';
import { SPECIES } from '../../../data/species.ts';
import {
  inferModelFormatFromFilename,
  sanitizeModelScale,
  type Model3DFormat,
  type SoulDoll3DAssignmentMeta,
} from '../../../domain/Doll3DAssignmentLogic.ts';
import {
  getDefaultShieldForWeapon,
  POSE_DISPLAY_OPTIONS,
  SHIELD_DISPLAY_OPTIONS,
  WEAPON_DISPLAY_OPTIONS,
  type DollPoseId,
  type DollShieldKind,
} from '../../../domain/DollRigLogic.ts';
import { pad2 } from '../../../domain/SpriteStudioLogic.ts';
import type { DollWeaponKind } from '../../../domain/types.ts';
import {
  autoRigLoadedScene,
  createPresetWizardMarkers,
  extractSceneWizardMarkers,
  type RigWizardMarkers,
} from '../../../engine/DollAutoRigger.ts';
import {
  loadTextureFromBytes,
  parseModelSceneFromBytes,
} from '../../../engine/Doll3DLoader.ts';
import { DollRig3D } from '../../../engine/DollRig3D.ts';
import {
  applyWizardMarkerPosition,
  getWizardMarkerPosition,
  RigWizardOverlay3D,
  WIZARD_MARKER_SPECS,
  type WizardMarkerId,
} from '../../../engine/RigWizardOverlay3D.ts';
import { PALETTE, hexToNumber } from '../../../gfx/Palette.ts';
import { SOULDOLL_MAX_SHEET_ID } from '../../../gfx/SoulDollSheets.ts';
import {
  getAssigned3DSpeciesMetaMap,
  initDoll3DStore,
  loadSpecies3DRecord,
  onDoll3DRegistryChange,
  removeSpecies3DModel,
  saveSpecies3DModel,
} from '../../../save/Doll3DStore.ts';
import { PxButton } from '../PxButton.tsx';

export interface Rig3DStudioTabProps {
  initialSpeciesId?: number;
}

type CameraFocusPreset = 'full' | 'rightHand' | 'leftHand' | 'back';

interface CameraPresetConfig {
  offset: readonly [number, number, number];
  target: readonly [number, number, number];
}

const CAMERA_PRESETS: Record<CameraFocusPreset, CameraPresetConfig> = {
  full: {
    offset: [0.42, 1.38, 3.05],
    target: [0, 0.96, 0],
  },
  rightHand: {
    offset: [-0.72, 0.24, 0.82],
    target: [0, 0, 0],
  },
  leftHand: {
    offset: [0.76, 0.26, 0.84],
    target: [0, 0, 0],
  },
  back: {
    offset: [-0.25, 1.48, -2.75],
    target: [0, 0.96, 0],
  },
};

function detectSoftwareWebGL(gl: WebGLRenderingContext | WebGL2RenderingContext): boolean {
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (!ext) return false;
    const renderer = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) ?? '');
    return /swiftshader|llvmpipe|software|mesa offscreen/i.test(renderer);
  } catch {
    return false;
  }
}

function createSoftShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(
      size * 0.5,
      size * 0.5,
      size * 0.06,
      size * 0.5,
      size * 0.5,
      size * 0.5
    );
    grad.addColorStop(0, 'rgba(11, 10, 16, 0.78)');
    grad.addColorStop(0.55, 'rgba(11, 10, 16, 0.36)');
    grad.addColorStop(1, 'rgba(11, 10, 16, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

interface CollapsibleSectionProps {
  title: string;
  badge?: string;
  accentClass?: string;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}

const CollapsibleSection: React.FC<CollapsibleSectionProps> = ({
  title,
  badge,
  accentClass = 'text-resonant-gold',
  open,
  onToggle,
  children,
}) => (
  <section className="bg-crypt-ink border border-ash-purple shrink-0">
    <button
      type="button"
      aria-expanded={open}
      onClick={onToggle}
      className="w-full flex items-center justify-between gap-2 px-2.5 py-2 text-left hover:bg-smoked-wood/60 transition-colors cursor-pointer"
    >
      <div className="flex items-center gap-1.5 min-w-0">
        <span className="text-[11px] text-pale-gold shrink-0" aria-hidden="true">
          {open ? '▾' : '▸'}
        </span>
        <h3 className={`text-[11px] font-extrabold uppercase tracking-wider truncate ${accentClass}`}>
          {title}
        </h3>
      </div>
      {badge && (
        <span className="text-[10px] font-mono text-bone-gray truncate max-w-[46%]">
          {badge}
        </span>
      )}
    </button>
    {open && <div className="px-2 pb-2 pt-0.5 border-t border-ash-purple/40 space-y-1.5">{children}</div>}
  </section>
);

export const Rig3DStudioTab: React.FC<Rig3DStudioTabProps> = ({
  initialSpeciesId = 1,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const rigRef = useRef<DollRig3D | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const focusAnimRef = useRef<{
    active: boolean;
    desiredPos: THREE.Vector3;
    desiredTarget: THREE.Vector3;
  }>({
    active: false,
    desiredPos: new THREE.Vector3(0.42, 1.38, 3.05),
    desiredTarget: new THREE.Vector3(0, 0.96, 0),
  });

  const [targetSpeciesId, setTargetSpeciesId] = useState<number>(() =>
    Math.max(1, Math.min(SOULDOLL_MAX_SHEET_ID, initialSpeciesId || 1))
  );
  const [modelScale, setModelScale] = useState<number>(1);
  const [assignedMetaMap, setAssignedMetaMap] = useState<
    Record<number, SoulDoll3DAssignmentMeta>
  >(() => getAssigned3DSpeciesMetaMap());
  const [assigningBusy, setAssigningBusy] = useState<boolean>(false);

  const [pose, setPose] = useState<DollPoseId>('idle');
  const [weapon, setWeapon] = useState<DollWeaponKind | 'none'>('sword_shield');
  const [shield, setShield] = useState<DollShieldKind>('paladin_shield');
  const [containerId, setContainerId] = useState<string>('cuerpo_paladin');
  const [showSkeleton, setShowSkeleton] = useState<boolean>(false);
  const [focus, setFocus] = useState<CameraFocusPreset>('full');
  const [webglError, setWebglError] = useState<string>('');
  const [customModelName, setCustomModelName] = useState<string>('');
  const [autoRiggingStatus, setAutoRiggingStatus] = useState<string>('');

  // Responsive collapsible UI state
  const [controlsCollapsed, setControlsCollapsed] = useState<boolean>(false);
  const [openSections, setOpenSections] = useState<{
    assign: boolean;
    files: boolean;
    pose: boolean;
    weapon: boolean;
    shield: boolean;
    container: boolean;
  }>({
    assign: true,
    files: false,
    pose: true,
    weapon: false,
    shield: false,
    container: false,
  });

  const toggleSection = (key: keyof typeof openSections) => {
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  // Mixamo-style interactive 3D Joint Placement Wizard state
  const [showWizard, setShowWizard] = useState<boolean>(false);
  const [mirrorSymmetry, setMirrorSymmetry] = useState<boolean>(true);
  const [selectedMarker, setSelectedMarker] = useState<WizardMarkerId>('neck');
  const [wizardMarkers, setWizardMarkers] = useState<RigWizardMarkers>(() =>
    createPresetWizardMarkers('anime', 1.68)
  );

  const wizardOverlayRef = useRef<RigWizardOverlay3D | null>(null);
  const showWizardRef = useRef<boolean>(false);
  const mirrorSymmetryRef = useRef<boolean>(true);
  const selectedMarkerRef = useRef<WizardMarkerId>('neck');
  const wizardMarkersRef = useRef<RigWizardMarkers>(wizardMarkers);
  const preWizardPoseRef = useRef<DollPoseId>('idle');
  const defaultSnapshotRef = useRef<THREE.Object3D | null>(null);
  const controlsScrollRef = useRef<HTMLDivElement | null>(null);

  const loadedModelSceneRef = useRef<THREE.Object3D | null>(null);
  const loadedTextureRef = useRef<THREE.Texture | null>(null);
  const modelBytesRef = useRef<ArrayBuffer | null>(null);
  const modelFormatRef = useRef<Model3DFormat>('procedural');
  const textureBytesRef = useRef<ArrayBuffer | null>(null);
  const textureMimeRef = useRef<string>('image/png');
  const isGltfSpaceRef = useRef<boolean>(true);
  const [customTextureName, setCustomTextureName] = useState<string>('');
  const [flipFacing, setFlipFacing] = useState<boolean>(false);
  const [flipTextureY, setFlipTextureY] = useState<boolean>(false);

  const updateWizardMarkersState = (next: RigWizardMarkers) => {
    wizardMarkersRef.current = next;
    setWizardMarkers(next);
    wizardOverlayRef.current?.updateFromMarkers(next);
  };

  const getActiveWizardSourceScene = (): THREE.Object3D | null => {
    if (loadedModelSceneRef.current) return loadedModelSceneRef.current;
    if (!defaultSnapshotRef.current && rigRef.current) {
      rigRef.current.applyPoseImmediate('rest', 0);
      defaultSnapshotRef.current = rigRef.current.skinnedMesh.clone(true);
    }
    return defaultSnapshotRef.current;
  };

  const handleOpenMixamoWizard = () => {
    const sourceScene = getActiveWizardSourceScene();
    if (!sourceScene) return;

    preWizardPoseRef.current = pose === 'rest' ? 'idle' : pose;
    setPose('rest');
    rigRef.current?.setPose('rest');
    rigRef.current?.applyPoseImmediate('rest', 0);

    try {
      const detected = extractSceneWizardMarkers(sourceScene, flipFacing);
      updateWizardMarkersState(detected);
    } catch {
      updateWizardMarkersState(createPresetWizardMarkers('anime', 1.68));
    }

    focusAnimRef.current.desiredTarget.set(0, 0.88, 0);
    focusAnimRef.current.desiredPos.set(0, 0.94, 2.85);
    focusAnimRef.current.active = true;
    setFocus('full');
    setShowWizard(true);
  };

  const handleCloseMixamoWizard = () => {
    setShowWizard(false);
    const restorePose = preWizardPoseRef.current || 'idle';
    setPose(restorePose);
    rigRef.current?.setPose(restorePose);
  };

  const handleApplyWizardPreset = (preset: 'auto' | 'anime' | 'chibi' | 'humanoid') => {
    if (preset === 'auto') {
      const sourceScene = getActiveWizardSourceScene();
      if (sourceScene) {
        try {
          updateWizardMarkersState(extractSceneWizardMarkers(sourceScene, flipFacing));
          setAutoRiggingStatus('Marcadores auto-detectados según la silueta del modelo.');
          return;
        } catch {
          // fallback to anime preset below
        }
      }
      updateWizardMarkersState(createPresetWizardMarkers('anime', 1.68));
      return;
    }
    updateWizardMarkersState(createPresetWizardMarkers(preset, 1.68));
  };

  const handleApplyMixamoWizard = () => {
    const sourceScene = getActiveWizardSourceScene();
    if (!sourceScene) return;

    try {
      setAutoRiggingStatus('Re-rigeando malla con las articulaciones del Asistente Mixamo 3D...');
      const nextPose: DollPoseId =
        preWizardPoseRef.current && preWizardPoseRef.current !== 'rest'
          ? preWizardPoseRef.current
          : 'idle';

      const newRig = autoRigLoadedScene(sourceScene, {
        customTexture: loadedTextureRef.current ?? undefined,
        isGltfTextureSpace: !flipTextureY,
        flipFacing,
        wizardMarkers: wizardMarkersRef.current,
      });
      const scene = sceneRef.current;
      if (scene && rigRef.current) {
        scene.remove(rigRef.current.group);
        rigRef.current.dispose();
        scene.add(newRig.group);
        rigRef.current = newRig;
        newRig.setRightHandWeapon(weapon);
        newRig.setLeftHandShield(shield);
        newRig.setPose(nextPose);
        newRig.applyPoseImmediate(nextPose, 0);
        newRig.setSkeletonVisible(showSkeleton);
      }
      setPose(nextPose);
      setShowWizard(false);
      setAutoRiggingStatus('¡Rig Mixamo 3D aplicado! Articulaciones y pesos calibrados.');
    } catch (err) {
      setAutoRiggingStatus(`Error en asistente 3D: ${err instanceof Error ? err.message : 'Desconocido'}`);
    }
  };

  const applyCameraFocus = (preset: CameraFocusPreset) => {
    setFocus(preset);
    const rig = rigRef.current;
    if (!rig) return;

    if (preset === 'rightHand') {
      const nodePos = rig.getNodeWorldPosition('rightHandNode');
      focusAnimRef.current.desiredTarget.copy(nodePos);
      focusAnimRef.current.desiredPos
        .copy(nodePos)
        .add(new THREE.Vector3(...CAMERA_PRESETS.rightHand.offset));
      focusAnimRef.current.active = true;
      return;
    }

    if (preset === 'leftHand') {
      const nodePos = rig.getNodeWorldPosition('leftHandNode');
      focusAnimRef.current.desiredTarget.copy(nodePos);
      focusAnimRef.current.desiredPos
        .copy(nodePos)
        .add(new THREE.Vector3(...CAMERA_PRESETS.leftHand.offset));
      focusAnimRef.current.active = true;
      return;
    }

    const cfg = CAMERA_PRESETS[preset];
    focusAnimRef.current.desiredTarget.set(...cfg.target);
    focusAnimRef.current.desiredPos.set(...cfg.offset);
    focusAnimRef.current.active = true;
  };

  const applyRigAndTexture = (
    sceneObj: THREE.Object3D,
    textureObj?: THREE.Texture | null,
    modelName?: string,
    opts?: {
      flipFacing?: boolean;
      isGltfSpace?: boolean;
      wizardMarkers?: RigWizardMarkers;
      weaponOverride?: DollWeaponKind | 'none';
      shieldOverride?: DollShieldKind;
    }
  ) => {
    try {
      setAutoRiggingStatus('Analizando anatomía, escalando huesos y aplicando skin weights...');
      const nextFlipFacing = opts?.flipFacing ?? flipFacing;
      const nextGltfSpace = opts?.isGltfSpace ?? isGltfSpaceRef.current;

      if (opts?.wizardMarkers) {
        updateWizardMarkersState(opts.wizardMarkers);
      } else {
        try {
          const detected = extractSceneWizardMarkers(sceneObj, nextFlipFacing);
          updateWizardMarkersState(detected);
        } catch {
          // non-fatal; autoRigLoadedScene will validate mesh presence cleanly
        }
      }

      const newRig = autoRigLoadedScene(sceneObj, {
        customTexture: textureObj ?? undefined,
        isGltfTextureSpace: nextGltfSpace,
        flipFacing: nextFlipFacing,
        wizardMarkers: opts?.wizardMarkers,
      });
      const scene = sceneRef.current;
      if (scene && rigRef.current) {
        scene.remove(rigRef.current.group);
        rigRef.current.dispose();
        scene.add(newRig.group);
        rigRef.current = newRig;
        newRig.setRightHandWeapon(opts?.weaponOverride ?? weapon);
        newRig.setLeftHandShield(opts?.shieldOverride ?? shield);
        newRig.setPose(pose);
        newRig.applyPoseImmediate(pose, 0);
        newRig.setSkeletonVisible(showSkeleton);
      }
      setAutoRiggingStatus(
        `¡Modelo "${modelName || customModelName || '3D'}" rigiado al tamaño anatómico (20 huesos + animación${textureObj ? ' + textura' : ''})!`
      );
    } catch (err) {
      setAutoRiggingStatus(
        `Error al procesar modelo/textura: ${err instanceof Error ? err.message : 'Desconocido'}`
      );
      setOpenSections((prev) => ({ ...prev, files: true }));
    }
  };

  const handleModelUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    const modelFile = files[0];
    const format = inferModelFormatFromFilename(modelFile.name);
    const isObj = format === 'obj';
    const nextGltfSpace = !isObj;
    isGltfSpaceRef.current = nextGltfSpace;
    setFlipTextureY(!nextGltfSpace);
    setCustomModelName(modelFile.name);
    setAutoRiggingStatus('Cargando archivo 3D...');

    try {
      const bytes = await modelFile.arrayBuffer();
      const sceneObj = await parseModelSceneFromBytes(bytes, format);
      modelBytesRef.current = bytes;
      modelFormatRef.current = format;
      loadedModelSceneRef.current = sceneObj;
      applyRigAndTexture(sceneObj, loadedTextureRef.current, modelFile.name, {
        flipFacing,
        isGltfSpace: nextGltfSpace,
      });
    } catch (err) {
      setAutoRiggingStatus(
        `Error al cargar modelo 3D: ${err instanceof Error ? err.message : 'Desconocido'}`
      );
      setOpenSections((prev) => ({ ...prev, files: true }));
    }
  };

  const handleTextureUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    const textureFile = files[0];
    setCustomTextureName(textureFile.name);
    setAutoRiggingStatus('Cargando textura...');

    try {
      const bytes = await textureFile.arrayBuffer();
      const mimeType = textureFile.type || 'image/png';
      const texture = await loadTextureFromBytes(bytes, mimeType);
      loadedTextureRef.current?.dispose();
      loadedTextureRef.current = texture;
      textureBytesRef.current = bytes;
      textureMimeRef.current = mimeType;

      if (loadedModelSceneRef.current) {
        applyRigAndTexture(loadedModelSceneRef.current, texture, customModelName, {
          flipFacing,
          isGltfSpace: !flipTextureY,
        });
      } else {
        setAutoRiggingStatus(
          `Textura "${textureFile.name}" cargada. Ahora carga un modelo 3D (.glb/.gltf/.obj) para aplicarla.`
        );
      }
    } catch (err) {
      setAutoRiggingStatus(
        `Error al cargar textura: ${err instanceof Error ? err.message : 'Desconocido'}`
      );
      setOpenSections((prev) => ({ ...prev, files: true }));
    }
  };

  const handleToggleFlipFacing = () => {
    const next = !flipFacing;
    setFlipFacing(next);
    if (loadedModelSceneRef.current) {
      applyRigAndTexture(loadedModelSceneRef.current, loadedTextureRef.current, customModelName, {
        flipFacing: next,
        isGltfSpace: !flipTextureY,
      });
    }
  };

  const handleToggleFlipTextureY = () => {
    const next = !flipTextureY;
    setFlipTextureY(next);
    if (loadedModelSceneRef.current && loadedTextureRef.current) {
      applyRigAndTexture(loadedModelSceneRef.current, loadedTextureRef.current, customModelName, {
        flipFacing,
        isGltfSpace: !next,
      });
    }
  };

  const handleClearCustomTexture = () => {
    if (loadedTextureRef.current) {
      loadedTextureRef.current.dispose();
      loadedTextureRef.current = null;
    }
    textureBytesRef.current = null;
    setCustomTextureName('');
    if (loadedModelSceneRef.current) {
      applyRigAndTexture(loadedModelSceneRef.current, null, customModelName, {
        flipFacing,
        isGltfSpace: !flipTextureY,
      });
    }
  };

  const loadAssignedModelIntoStudio = async (speciesId: number) => {
    const record = await loadSpecies3DRecord(speciesId);
    if (!record || !sceneRef.current) return;

    const speciesLabel = `#${pad2(speciesId)} ${SPECIES[speciesId]?.name ?? `SoulDoll ${speciesId}`}`;
    setWeapon(record.weapon);
    setShield(record.shield);
    setContainerId(record.containerId || 'cuerpo_paladin');
    setModelScale(sanitizeModelScale(record.scale));
    setFlipFacing(record.flipFacing);
    setFlipTextureY(record.flipTextureY);
    isGltfSpaceRef.current = !record.flipTextureY;

    if (record.format === 'procedural' || !record.modelBytes) {
      loadedModelSceneRef.current = null;
      modelBytesRef.current = null;
      modelFormatRef.current = 'procedural';
      textureBytesRef.current = null;
      loadedTextureRef.current?.dispose();
      loadedTextureRef.current = null;
      setCustomModelName('');
      setCustomTextureName('');

      const scene = sceneRef.current;
      const newRig = new DollRig3D(record.containerId || 'cuerpo_paladin');
      if (rigRef.current) {
        scene.remove(rigRef.current.group);
        rigRef.current.dispose();
      }
      scene.add(newRig.group);
      rigRef.current = newRig;
      newRig.setRightHandWeapon(record.weapon);
      newRig.setLeftHandShield(record.shield);
      newRig.setPose(pose);
      newRig.applyPoseImmediate(pose, 0);
      newRig.setSkeletonVisible(showSkeleton);
      setAutoRiggingStatus(`Cargado modelo Base 3D asignado a ${speciesLabel}.`);
      return;
    }

    try {
      const sceneObj = await parseModelSceneFromBytes(record.modelBytes, record.format);
      loadedModelSceneRef.current = sceneObj;
      modelBytesRef.current = record.modelBytes;
      modelFormatRef.current = record.format;
      setCustomModelName(record.modelName);

      loadedTextureRef.current?.dispose();
      loadedTextureRef.current = null;
      textureBytesRef.current = record.textureBytes ?? null;
      textureMimeRef.current = record.textureMimeType ?? 'image/png';
      setCustomTextureName(record.textureName ?? '');

      if (record.textureBytes) {
        loadedTextureRef.current = await loadTextureFromBytes(
          record.textureBytes,
          textureMimeRef.current
        );
      }

      applyRigAndTexture(sceneObj, loadedTextureRef.current, record.modelName, {
        flipFacing: record.flipFacing,
        isGltfSpace: !record.flipTextureY,
        wizardMarkers: record.wizardMarkers,
        weaponOverride: record.weapon,
        shieldOverride: record.shield,
      });
      setAutoRiggingStatus(
        `Cargado "${record.modelName}" guardado para ${speciesLabel}.`
      );
    } catch (err) {
      setAutoRiggingStatus(
        `No se pudo recargar el 3D de ${speciesLabel}: ${err instanceof Error ? err.message : 'Error'}`
      );
    }
  };

  const handleSelectTargetSpecies = (nextId: number) => {
    setTargetSpeciesId(nextId);
    if (assignedMetaMap[nextId]) {
      void loadAssignedModelIntoStudio(nextId);
    }
  };

  const handleAssignModelToSoulDoll = async () => {
    const speciesLabel = `#${pad2(targetSpeciesId)} ${SPECIES[targetSpeciesId]?.name ?? `SoulDoll ${targetSpeciesId}`}`;
    setAssigningBusy(true);
    try {
      const isCustom =
        modelFormatRef.current !== 'procedural' && modelBytesRef.current !== null;
      await saveSpecies3DModel({
        speciesId: targetSpeciesId,
        format: isCustom ? modelFormatRef.current : 'procedural',
        modelName: isCustom
          ? customModelName || 'Modelo 3D'
          : getBodyContainer(containerId).name,
        modelBytes: isCustom ? modelBytesRef.current! : undefined,
        textureBytes:
          isCustom && textureBytesRef.current ? textureBytesRef.current : undefined,
        textureMimeType:
          isCustom && textureBytesRef.current ? textureMimeRef.current : undefined,
        hasCustomTexture: Boolean(isCustom && textureBytesRef.current),
        textureName: isCustom && customTextureName ? customTextureName : undefined,
        containerId,
        weapon,
        shield,
        scale: sanitizeModelScale(modelScale),
        flipFacing: isCustom ? flipFacing : false,
        flipTextureY: isCustom ? flipTextureY : false,
        wizardMarkers: isCustom ? wizardMarkersRef.current : undefined,
      });
      setAutoRiggingStatus(
        `¡3D guardado en ${speciesLabel}! Reemplazará su sprite en combate.`
      );
    } catch (err) {
      setAutoRiggingStatus(
        `Error al asignar 3D: ${err instanceof Error ? err.message : 'Desconocido'}`
      );
    } finally {
      setAssigningBusy(false);
    }
  };

  const handleRemoveModelFromSoulDoll = async () => {
    const speciesLabel = `#${pad2(targetSpeciesId)} ${SPECIES[targetSpeciesId]?.name ?? `SoulDoll ${targetSpeciesId}`}`;
    setAssigningBusy(true);
    try {
      await removeSpecies3DModel(targetSpeciesId);
      setAutoRiggingStatus(
        `Modelo 3D quitado de ${speciesLabel}. Volverá a usar su sprite 2.5D.`
      );
    } finally {
      setAssigningBusy(false);
    }
  };

  useEffect(() => {
    const host = mountRef.current;
    if (!host) return;

    let renderer: THREE.WebGLRenderer;
    try {
      const probeCanvas = document.createElement('canvas');
      const probeGl =
        probeCanvas.getContext('webgl2') || probeCanvas.getContext('webgl');
      const softwareGl = probeGl ? detectSoftwareWebGL(probeGl) : false;

      renderer = new THREE.WebGLRenderer({
        antialias: !softwareGl,
        powerPreference: 'high-performance',
      });
      renderer.setPixelRatio(
        softwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2)
      );
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.08;
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.shadowMap.enabled = !softwareGl;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      renderer.domElement.style.display = 'block';
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';
      host.innerHTML = '';
      host.appendChild(renderer.domElement);

      const width = Math.max(320, host.clientWidth);
      const height = Math.max(240, host.clientHeight);
      renderer.setSize(width, height, false);

      const scene = new THREE.Scene();
      sceneRef.current = scene;
      scene.background = new THREE.Color(hexToNumber(PALETTE.abyssInk));
      scene.fog = new THREE.Fog(hexToNumber(PALETTE.abyssInk), 6.5, 16);

      const pmrem = new THREE.PMREMGenerator(renderer);
      const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      scene.environment = envTex;

      const camera = new THREE.PerspectiveCamera(36, width / height, 0.08, 40);
      camera.position.set(0.42, 1.38, 3.05);
      cameraRef.current = camera;

      const controls = new OrbitControls(camera, renderer.domElement);
      controls.target.set(0, 0.96, 0);
      controls.enablePan = true;
      controls.enableDamping = !softwareGl;
      controls.dampingFactor = 0.08;
      controls.minDistance = 0.48;
      controls.maxDistance = 6.2;
      controls.maxPolarAngle = Math.PI * 0.56;
      controls.update();
      controlsRef.current = controls;

      const cancelFocusTransition = () => {
        focusAnimRef.current.active = false;
      };
      controls.addEventListener('start', cancelFocusTransition);

      const hemi = new THREE.HemisphereLight(0xd9d3eb, 0x1b1525, 0.65);
      scene.add(hemi);

      const keyLight = new THREE.DirectionalLight(0xfff1dc, 2.25);
      keyLight.position.set(2.4, 3.6, 2.8);
      if (!softwareGl) {
        keyLight.castShadow = true;
        keyLight.shadow.mapSize.set(1024, 1024);
        keyLight.shadow.camera.near = 0.5;
        keyLight.shadow.camera.far = 10;
        keyLight.shadow.camera.left = -1.6;
        keyLight.shadow.camera.right = 1.6;
        keyLight.shadow.camera.top = 2.4;
        keyLight.shadow.camera.bottom = -0.5;
        keyLight.shadow.bias = -0.0005;
      }
      scene.add(keyLight);

      const rimLight = new THREE.DirectionalLight(
        hexToNumber(PALETTE.kiCyan),
        1.15
      );
      rimLight.position.set(-2.2, 2.1, -2.4);
      scene.add(rimLight);

      const pedestalGroup = new THREE.Group();
      const baseGeo = new THREE.CylinderGeometry(0.95, 1.05, 0.14, 32);
      const baseMat = new THREE.MeshStandardMaterial({
        color: hexToNumber(PALETTE.cryptInk),
        roughness: 0.78,
        metalness: 0.25,
      });
      const baseMesh = new THREE.Mesh(baseGeo, baseMat);
      baseMesh.position.y = -0.07;
      baseMesh.receiveShadow = true;

      const rimGeo = new THREE.TorusGeometry(0.93, 0.018, 8, 40);
      rimGeo.rotateX(Math.PI * 0.5);
      const rimMat = new THREE.MeshStandardMaterial({
        color: hexToNumber(PALETTE.tarnishedGold),
        roughness: 0.35,
        metalness: 0.85,
      });
      const rimMesh = new THREE.Mesh(rimGeo, rimMat);
      rimMesh.position.y = 0.002;

      const ringInnerGeo = new THREE.RingGeometry(0.46, 0.50, 36);
      ringInnerGeo.rotateX(-Math.PI * 0.5);
      const ringInnerMat = new THREE.MeshBasicMaterial({
        color: hexToNumber(PALETTE.kiCyan),
        transparent: true,
        opacity: 0.45,
      });
      const ringInner = new THREE.Mesh(ringInnerGeo, ringInnerMat);
      ringInner.position.y = 0.004;

      const shadowTex = createSoftShadowTexture();
      const shadowGeo = new THREE.PlaneGeometry(1.15, 1.15);
      shadowGeo.rotateX(-Math.PI * 0.5);
      const shadowMat = new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        depthWrite: false,
      });
      const shadowDisc = new THREE.Mesh(shadowGeo, shadowMat);
      shadowDisc.position.y = 0.006;

      pedestalGroup.add(baseMesh, rimMesh, ringInner, shadowDisc);
      scene.add(pedestalGroup);

      const rig = new DollRig3D('cuerpo_paladin');
      rig.setRightHandWeapon('sword_shield');
      rig.setLeftHandShield('paladin_shield');
      rig.setPose('idle');
      rig.setSkeletonVisible(false);
      scene.add(rig.group);
      rigRef.current = rig;

      const wizardOverlay = new RigWizardOverlay3D(wizardMarkersRef.current);
      wizardOverlay.setVisible(showWizardRef.current);
      wizardOverlay.setSelectedMarker(selectedMarkerRef.current);
      scene.add(wizardOverlay.group);
      wizardOverlayRef.current = wizardOverlay;

      // Interactive 3D raycast drag handling for Mixamo-style joint placement spheres
      const raycaster = new THREE.Raycaster();
      const pointerNdc = new THREE.Vector2();
      const dragPlane = new THREE.Plane();
      const dragOffset = new THREE.Vector3();
      const planeHit = new THREE.Vector3();
      const camDir = new THREE.Vector3();
      let draggingId: WizardMarkerId | null = null;
      let activePointerId: number | null = null;

      const updatePointerNdc = (clientX: number, clientY: number) => {
        const rect = renderer.domElement.getBoundingClientRect();
        const w = Math.max(1, rect.width);
        const h = Math.max(1, rect.height);
        pointerNdc.set(
          ((clientX - rect.left) / w) * 2 - 1,
          -((clientY - rect.top) / h) * 2 + 1
        );
      };

      const onPointerDown = (e: PointerEvent) => {
        if (!showWizardRef.current || e.button !== 0) return;
        updatePointerNdc(e.clientX, e.clientY);
        raycaster.setFromCamera(pointerNdc, camera);
        const hits = raycaster.intersectObjects(wizardOverlay.getHitMeshes(), false);
        if (hits.length === 0) return;

        const hit = hits[0];
        const markerId = hit.object.userData.wizardMarkerId as WizardMarkerId | undefined;
        if (!markerId) return;

        draggingId = markerId;
        activePointerId = e.pointerId;
        selectedMarkerRef.current = markerId;
        setSelectedMarker(markerId);
        wizardOverlay.setSelectedMarker(markerId);

        controls.enabled = false;
        focusAnimRef.current.active = false;
        dragPlane.setFromNormalAndCoplanarPoint(
          camera.getWorldDirection(camDir).negate(),
          hit.object.position
        );
        dragOffset.copy(hit.object.position).sub(hit.point);
        renderer.domElement.style.cursor = 'grabbing';
        try {
          renderer.domElement.setPointerCapture(e.pointerId);
        } catch {
          // ignore synthetic test pointer events
        }
      };

      const onPointerMove = (e: PointerEvent) => {
        if (!showWizardRef.current) return;
        updatePointerNdc(e.clientX, e.clientY);
        raycaster.setFromCamera(pointerNdc, camera);

        if (draggingId) {
          if (raycaster.ray.intersectPlane(dragPlane, planeHit)) {
            planeHit.add(dragOffset);
            const next = applyWizardMarkerPosition(
              wizardMarkersRef.current,
              draggingId,
              [planeHit.x, planeHit.y, planeHit.z],
              mirrorSymmetryRef.current
            );
            wizardMarkersRef.current = next;
            wizardOverlay.updateFromMarkers(next);
            setWizardMarkers(next);
          }
          return;
        }

        const hits = raycaster.intersectObjects(wizardOverlay.getHitMeshes(), false);
        const hoverId = (hits[0]?.object.userData.wizardMarkerId as WizardMarkerId | undefined) ?? null;
        wizardOverlay.setHoveredMarker(hoverId);
        renderer.domElement.style.cursor = hoverId ? 'grab' : 'default';
      };

      const endMarkerDrag = () => {
        if (!draggingId) return;
        if (activePointerId !== null) {
          try {
            renderer.domElement.releasePointerCapture(activePointerId);
          } catch {
            // ignore
          }
        }
        draggingId = null;
        activePointerId = null;
        controls.enabled = true;
        renderer.domElement.style.cursor = 'default';
      };

      renderer.domElement.addEventListener('pointerdown', onPointerDown);
      renderer.domElement.addEventListener('pointermove', onPointerMove);
      renderer.domElement.addEventListener('pointerup', endMarkerDrag);
      renderer.domElement.addEventListener('pointercancel', endMarkerDrag);

      const resizeObserver = new ResizeObserver(() => {
        if (!host) return;
        const w = Math.max(240, host.clientWidth);
        const h = Math.max(200, host.clientHeight);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h, false);
      });
      resizeObserver.observe(host);

      let disposed = false;
      let rafId = 0;
      let lastTime = performance.now();
      const glCtx = renderer.getContext();

      const afterDraw = (next: () => void) => {
        if (disposed) return;
        if (!softwareGl) {
          rafId = window.requestAnimationFrame(next);
          return;
        }
        const gl2 = glCtx as WebGL2RenderingContext;
        if (typeof gl2.fenceSync === 'function') {
          const sync = gl2.fenceSync(gl2.SYNC_GPU_COMMANDS_COMPLETE, 0);
          if (!sync) {
            window.setTimeout(() => {
              if (!disposed) rafId = window.requestAnimationFrame(next);
            }, 16);
            return;
          }
          glCtx.flush();
          const startWait = performance.now();
          const poll = () => {
            if (disposed) {
              gl2.deleteSync(sync);
              return;
            }
            const status = gl2.clientWaitSync(sync, 0, 0);
            if (
              status === gl2.ALREADY_SIGNALED ||
              status === gl2.CONDITION_SATISFIED ||
              performance.now() - startWait > 80
            ) {
              gl2.deleteSync(sync);
              rafId = window.requestAnimationFrame(next);
            } else {
              window.setTimeout(poll, 4);
            }
          };
          poll();
        } else {
          window.setTimeout(() => {
            if (!disposed) rafId = window.requestAnimationFrame(next);
          }, 16);
        }
      };

      const tick = () => {
        if (disposed) return;
        const now = performance.now();
        const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
        lastTime = now;

        rigRef.current?.update(dt);

        if (focusAnimRef.current.active) {
          const alpha = 1 - Math.exp(-8 * dt);
          camera.position.lerp(focusAnimRef.current.desiredPos, alpha);
          controls.target.lerp(focusAnimRef.current.desiredTarget, alpha);
          if (
            camera.position.distanceTo(focusAnimRef.current.desiredPos) < 0.015 &&
            controls.target.distanceTo(focusAnimRef.current.desiredTarget) < 0.015
          ) {
            camera.position.copy(focusAnimRef.current.desiredPos);
            controls.target.copy(focusAnimRef.current.desiredTarget);
            focusAnimRef.current.active = false;
          }
        }

        controls.update();
        wizardOverlay.orientHaloTowardCamera(camera);
        renderer.render(scene, camera);
        afterDraw(tick);
      };

      rafId = window.requestAnimationFrame(tick);

      return () => {
        disposed = true;
        window.cancelAnimationFrame(rafId);
        resizeObserver.disconnect();
        renderer.domElement.removeEventListener('pointerdown', onPointerDown);
        renderer.domElement.removeEventListener('pointermove', onPointerMove);
        renderer.domElement.removeEventListener('pointerup', endMarkerDrag);
        renderer.domElement.removeEventListener('pointercancel', endMarkerDrag);
        controls.removeEventListener('start', cancelFocusTransition);
        controls.dispose();
        wizardOverlay.dispose();
        wizardOverlayRef.current = null;
        rigRef.current?.dispose();
        rigRef.current = null;
        cameraRef.current = null;
        controlsRef.current = null;

        baseGeo.dispose();
        baseMat.dispose();
        rimGeo.dispose();
        rimMat.dispose();
        ringInnerGeo.dispose();
        ringInnerMat.dispose();
        shadowGeo.dispose();
        shadowMat.dispose();
        shadowTex.dispose();
        envTex.dispose();
        pmrem.dispose();
        renderer.dispose();
        renderer.domElement.remove();
      };
    } catch (err) {
      setWebglError(
        err instanceof Error ? err.message : 'No se pudo iniciar la vista 3D WebGL.'
      );
      return undefined;
    }
  }, []);

  useEffect(() => {
    let active = true;
    void initDoll3DStore().then(() => {
      if (!active) return;
      const map = getAssigned3DSpeciesMetaMap();
      setAssignedMetaMap(map);
      if (map[targetSpeciesId]) {
        void loadAssignedModelIntoStudio(targetSpeciesId);
      }
    });
    const unsub = onDoll3DRegistryChange(() => {
      setAssignedMetaMap(getAssigned3DSpeciesMetaMap());
    });
    return () => {
      active = false;
      unsub();
    };
  }, []);

  useEffect(() => {
    const clamped = Math.max(1, Math.min(SOULDOLL_MAX_SHEET_ID, initialSpeciesId || 1));
    setTargetSpeciesId(clamped);
    if (assignedMetaMap[clamped]) {
      void loadAssignedModelIntoStudio(clamped);
    }
  }, [initialSpeciesId]);

  useEffect(() => {
    rigRef.current?.setPose(pose);
  }, [pose]);

  useEffect(() => {
    rigRef.current?.setRightHandWeapon(weapon);
  }, [weapon]);

  useEffect(() => {
    rigRef.current?.setLeftHandShield(shield);
  }, [shield]);

  useEffect(() => {
    rigRef.current?.setContainerFinish(containerId);
  }, [containerId]);

  useEffect(() => {
    rigRef.current?.setSkeletonVisible(showSkeleton);
  }, [showSkeleton]);

  useEffect(() => {
    showWizardRef.current = showWizard;
    if (wizardOverlayRef.current) {
      wizardOverlayRef.current.setVisible(showWizard);
      wizardOverlayRef.current.updateFromMarkers(wizardMarkersRef.current);
      wizardOverlayRef.current.setSelectedMarker(selectedMarkerRef.current);
    }
    if (showWizard && controlsScrollRef.current) {
      controlsScrollRef.current.scrollTop = 0;
    }
  }, [showWizard]);

  useEffect(() => {
    mirrorSymmetryRef.current = mirrorSymmetry;
  }, [mirrorSymmetry]);

  useEffect(() => {
    selectedMarkerRef.current = selectedMarker;
    wizardOverlayRef.current?.setSelectedMarker(selectedMarker);
  }, [selectedMarker]);

  const selectedSpec =
    WIZARD_MARKER_SPECS.find((s) => s.id === selectedMarker) ?? WIZARD_MARKER_SPECS[0];
  const selectedPos = getWizardMarkerPosition(wizardMarkers, selectedMarker);
  const isCenterMarker = selectedSpec.side === 'center';

  const activePoseLabel =
    POSE_DISPLAY_OPTIONS.find((p) => p.id === pose)?.label ?? pose;
  const activeWeaponLabel =
    weapon === 'none'
      ? 'Sin Arma'
      : WEAPON_DISPLAY_OPTIONS.find((w) => w.id === weapon)?.label ?? weapon;
  const activeShieldLabel =
    SHIELD_DISPLAY_OPTIONS.find((s) => s.id === shield)?.label ?? shield;
  const activeContainerLabel = getBodyContainer(containerId).name;

  return (
    <div
      className={`flex-1 min-h-0 flex flex-col gap-1.5 sm:gap-2 overflow-hidden ${
        controlsCollapsed
          ? 'md:grid md:grid-cols-1'
          : 'md:grid md:grid-cols-[1.15fr_1fr] lg:grid-cols-[1.45fr_1fr]'
      }`}
    >
      {/* Left / Top: 3D Viewport + Compact Quick Bar */}
      <div
        className={`flex flex-col gap-1.5 min-h-0 ${
          controlsCollapsed ? 'flex-1' : 'shrink-0 md:shrink md:flex-1'
        }`}
      >
        <div
          ref={mountRef}
          data-testid="rig3d-canvas-stage"
          data-pose={pose}
          data-weapon={weapon}
          data-shield={shield}
          data-skeleton={showSkeleton ? 'on' : 'off'}
          data-wizard={showWizard ? 'on' : 'off'}
          data-controls-collapsed={controlsCollapsed ? 'on' : 'off'}
          className={`relative bg-abyss-ink border-2 border-ash-purple overflow-hidden ${
            controlsCollapsed
              ? 'flex-1 min-h-[240px]'
              : 'h-[35dvh] min-h-[185px] max-h-[280px] md:h-auto md:max-h-none md:flex-1 md:min-h-[260px]'
          }`}
        />

        {webglError && (
          <div className="bg-crypt-ink border border-rift-crimson px-3 py-1.5 text-xs text-porcelain shrink-0">
            {webglError}
          </div>
        )}

        {/* Compact Studio Action & Camera Toolbar */}
        <div className="bg-crypt-ink border border-ash-purple p-1 sm:p-1.5 flex flex-col gap-1 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-1">
            <div className="flex flex-wrap items-center gap-1">
              <label className="cursor-pointer bg-smoked-wood hover:bg-dark-oak border border-cold-stone text-porcelain text-[11px] font-bold px-2 py-1 min-h-[34px] transition-colors inline-flex items-center">
                <span>Modelo</span>
                <input
                  type="file"
                  accept=".glb,.gltf,.obj"
                  onClick={(e) => {
                    e.currentTarget.value = '';
                  }}
                  onChange={handleModelUpload}
                  className="hidden"
                />
              </label>
              <label className="cursor-pointer bg-smoked-wood hover:bg-dark-oak border border-cold-stone text-porcelain text-[11px] font-bold px-2 py-1 min-h-[34px] transition-colors inline-flex items-center">
                <span>Textura</span>
                <input
                  type="file"
                  accept=".png,.jpg,.jpeg,.webp"
                  onClick={(e) => {
                    e.currentTarget.value = '';
                  }}
                  onChange={handleTextureUpload}
                  className="hidden"
                />
              </label>
              <PxButton
                size="xs"
                variant={showWizard ? 'primary' : 'secondary'}
                showSelector={false}
                className="px-2"
                onClick={() => {
                  if (showWizard) {
                    handleCloseMixamoWizard();
                  } else {
                    setControlsCollapsed(false);
                    handleOpenMixamoWizard();
                  }
                }}
              >
                {showWizard ? 'Cerrar Mixamo' : 'Asistente Mixamo 3D'}
              </PxButton>
            </div>

            <div className="flex items-center gap-1">
              <PxButton
                size="xs"
                variant={showSkeleton ? 'success' : 'ghost'}
                showSelector={false}
                aria-pressed={showSkeleton}
                className="px-2"
                onClick={() => setShowSkeleton((prev) => !prev)}
              >
                {showSkeleton ? 'Ocultar Huesos' : 'Ver Huesos'}
              </PxButton>
              <PxButton
                size="xs"
                variant={controlsCollapsed ? 'primary' : 'ghost'}
                showSelector={false}
                aria-expanded={!controlsCollapsed}
                className="px-2"
                onClick={() => setControlsCollapsed((v) => !v)}
              >
                {controlsCollapsed ? 'Mostrar Panel ▲' : 'Maximizar 3D ▼'}
              </PxButton>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-1 pt-1 border-t border-ash-purple/40">
            <div className="grid grid-cols-4 sm:flex sm:flex-wrap items-center gap-1 w-full sm:w-auto">
              {(
                [
                  { id: 'full', label: 'Cuerpo' },
                  { id: 'rightHand', label: 'Mano Der.' },
                  { id: 'leftHand', label: 'Mano Izq.' },
                  { id: 'back', label: 'Espalda' },
                ] as const
              ).map((item) => (
                <PxButton
                  key={item.id}
                  size="xs"
                  variant={focus === item.id ? 'primary' : 'ghost'}
                  showSelector={false}
                  className="px-1.5"
                  onClick={() => applyCameraFocus(item.id)}
                >
                  {item.label}
                </PxButton>
              ))}
            </div>
            {(customModelName || autoRiggingStatus) && (
              <span className="text-[10px] font-mono text-ki-cyan truncate max-w-full sm:max-w-[240px]">
                {autoRiggingStatus || `Modelo: ${customModelName}`}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Right / Bottom: Collapsible Controls & Mixamo 3D Wizard */}
      {!controlsCollapsed && (
        <div
          ref={controlsScrollRef}
          className="flex-1 min-h-0 overflow-y-auto touch-scroll pr-0.5 flex flex-col gap-1.5"
        >
          {showWizard && (
            <section className="bg-smoked-wood border-2 border-resonant-gold p-2 space-y-2 shrink-0">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-bold text-resonant-gold uppercase tracking-wider">
                    Asistente Mixamo 3D
                  </span>
                  <button
                    type="button"
                    onClick={() => setMirrorSymmetry((v) => !v)}
                    className={`px-2 py-0.5 text-[10px] font-bold border transition-colors ${
                      mirrorSymmetry
                        ? 'bg-ki-cyan/20 border-ki-cyan text-ki-cyan'
                        : 'bg-crypt-ink border-ash-purple text-bone-gray'
                    }`}
                  >
                    Simetría: {mirrorSymmetry ? 'ON' : 'OFF'}
                  </button>
                </div>
                <button
                  type="button"
                  onClick={handleCloseMixamoWizard}
                  className="text-xs text-bone-gray hover:text-porcelain px-1.5"
                  aria-label="Cerrar asistente"
                >
                  ✕
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1">
                <span className="text-[10px] text-pale-gold mr-0.5">Plantilla:</span>
                {(
                  [
                    { id: 'auto', label: 'Auto' },
                    { id: 'anime', label: 'Anime' },
                    { id: 'chibi', label: 'Chibi' },
                    { id: 'humanoid', label: 'Humanoide' },
                  ] as const
                ).map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => handleApplyWizardPreset(p.id)}
                    className="px-2 py-0.5 text-[10px] font-bold bg-crypt-ink hover:bg-dark-oak border border-ash-purple text-pale-gold"
                  >
                    {p.label}
                  </button>
                ))}
              </div>

              <p className="text-[10px] text-bone-gray leading-snug">
                Arrastra las esferas sobre la figura 3D (o elige abajo) y pulsa <strong className="text-pale-gold">Aplicar Rig y Animar</strong>.
              </p>

              {/* Selectable joint marker chips */}
              <div className="grid grid-cols-4 sm:grid-cols-5 md:grid-cols-4 gap-1">
                {WIZARD_MARKER_SPECS.map((spec) => {
                  const active = spec.id === selectedMarker;
                  return (
                    <button
                      key={spec.id}
                      type="button"
                      onClick={() => setSelectedMarker(spec.id)}
                      className={`px-1 py-1 text-[10px] font-bold border truncate transition-colors ${
                        active
                          ? 'bg-resonant-gold text-abyss-ink border-porcelain'
                          : 'bg-crypt-ink text-porcelain border-ash-purple hover:border-pale-gold'
                      }`}
                    >
                      {spec.shortLabel}
                    </button>
                  );
                })}
              </div>

              {/* Fine X/Y/Z sliders for currently selected joint */}
              <div className="grid grid-cols-3 gap-1.5 text-[10px] bg-crypt-ink/85 border border-ash-purple p-1.5">
                <label className="flex flex-col gap-0.5 text-porcelain min-w-0">
                  <span className="truncate">
                    X: {selectedPos[0].toFixed(2)}m
                  </span>
                  <input
                    type="range"
                    min={isCenterMarker ? '0' : selectedSpec.side === 'L' ? '0.04' : '-0.92'}
                    max={isCenterMarker ? '0' : selectedSpec.side === 'L' ? '0.92' : '-0.04'}
                    step="0.01"
                    disabled={isCenterMarker}
                    value={selectedPos[0]}
                    onChange={(e) => {
                      const val = parseFloat(e.target.value);
                      updateWizardMarkersState(
                        applyWizardMarkerPosition(
                          wizardMarkers,
                          selectedMarker,
                          [val, selectedPos[1], selectedPos[2]],
                          mirrorSymmetry
                        )
                      );
                    }}
                    className="accent-ki-cyan cursor-pointer disabled:opacity-40 w-full"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-porcelain min-w-0">
                  <span className="truncate">
                    Y: {selectedPos[1].toFixed(2)}m
                  </span>
                  <input
                    type="range"
                    min="0.02"
                    max="1.65"
                    step="0.01"
                    value={selectedPos[1]}
                    onChange={(e) => {
                      const val = parseFloat(e.target.value);
                      updateWizardMarkersState(
                        applyWizardMarkerPosition(
                          wizardMarkers,
                          selectedMarker,
                          [selectedPos[0], val, selectedPos[2]],
                          mirrorSymmetry
                        )
                      );
                    }}
                    className="accent-resonant-gold cursor-pointer w-full"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-porcelain min-w-0">
                  <span className="truncate">
                    Z: {selectedPos[2].toFixed(2)}m
                  </span>
                  <input
                    type="range"
                    min="-0.35"
                    max="0.35"
                    step="0.01"
                    disabled={isCenterMarker}
                    value={selectedPos[2]}
                    onChange={(e) => {
                      const val = parseFloat(e.target.value);
                      updateWizardMarkersState(
                        applyWizardMarkerPosition(
                          wizardMarkers,
                          selectedMarker,
                          [selectedPos[0], selectedPos[1], val],
                          mirrorSymmetry
                        )
                      );
                    }}
                    className="accent-pale-gold cursor-pointer disabled:opacity-40 w-full"
                  />
                </label>
              </div>

              <div className="flex items-center justify-end gap-2">
                <PxButton
                  size="sm"
                  variant="ghost"
                  showSelector={false}
                  onClick={handleCloseMixamoWizard}
                >
                  Cancelar
                </PxButton>
                <PxButton
                  size="sm"
                  variant="primary"
                  showSelector={false}
                  onClick={handleApplyMixamoWizard}
                >
                  Aplicar Rig y Animar
                </PxButton>
              </div>
            </section>
          )}

          {/* Collapsible Assign to SoulDoll Section */}
          <CollapsibleSection
            title="Asignar a SoulDoll"
            badge={`#${pad2(targetSpeciesId)} · ${assignedMetaMap[targetSpeciesId] ? '3D Activo' : '2.5D'}`}
            accentClass="text-ki-cyan"
            open={openSections.assign}
            onToggle={() => toggleSection('assign')}
          >
            <div className="flex flex-col gap-1.5 text-[11px]">
              <label className="flex flex-col gap-1 text-bone-gray">
                <span className="text-[10px] uppercase tracking-wider text-pale-gold font-bold">
                  SoulDoll destino
                </span>
                <select
                  aria-label="Elegir SoulDoll para asignar 3D"
                  value={targetSpeciesId}
                  onChange={(e) => handleSelectTargetSpecies(Number(e.target.value))}
                  className="w-full min-h-[38px] bg-abyss-ink border-2 border-cold-stone px-2 py-1 text-xs text-warm-white font-mono cursor-pointer"
                >
                  {Array.from({ length: SOULDOLL_MAX_SHEET_ID }, (_, idx) => {
                    const id = idx + 1;
                    const spName = SPECIES[id]?.name ?? `Hoja Extra #${pad2(id)}`;
                    const has3d = Boolean(assignedMetaMap[id]);
                    return (
                      <option key={id} value={id}>
                        {`#${pad2(id)} ${spName}${has3d ? ' ★ 3D' : ''}`}
                      </option>
                    );
                  })}
                </select>
              </label>

              <label className="flex items-center justify-between gap-2 text-[10px] text-porcelain bg-abyss-ink/70 border border-ash-purple px-2 py-1">
                <span className="shrink-0">Escala batalla: {modelScale.toFixed(2)}x</span>
                <input
                  type="range"
                  min="0.65"
                  max="1.45"
                  step="0.05"
                  value={modelScale}
                  onChange={(e) => setModelScale(sanitizeModelScale(parseFloat(e.target.value)))}
                  className="accent-resonant-gold cursor-pointer flex-1 max-w-[140px]"
                />
              </label>

              <div className="flex flex-wrap items-center gap-1.5">
                <PxButton
                  size="sm"
                  variant="primary"
                  showSelector={false}
                  disabled={assigningBusy}
                  onClick={() => void handleAssignModelToSoulDoll()}
                  className="flex-1 min-w-[140px]"
                >
                  {assigningBusy
                    ? 'Guardando...'
                    : assignedMetaMap[targetSpeciesId]
                      ? 'Actualizar 3D'
                      : 'Guardar 3D en SoulDoll'}
                </PxButton>
                {assignedMetaMap[targetSpeciesId] && (
                  <PxButton
                    size="sm"
                    variant="danger"
                    showSelector={false}
                    disabled={assigningBusy}
                    onClick={() => void handleRemoveModelFromSoulDoll()}
                  >
                    Quitar 3D
                  </PxButton>
                )}
              </div>

              <p className="text-[10px] text-bone-gray leading-snug">
                {assignedMetaMap[targetSpeciesId]
                  ? `Usa "${assignedMetaMap[targetSpeciesId].modelName}" en combate en lugar de su sprite 2.5D.`
                  : 'Las SoulDolls sin modelo 3D siguen usando su sprite 2.5D normal.'}
              </p>
            </div>
          </CollapsibleSection>

          {/* Collapsible Pose Selector */}
          <CollapsibleSection
            title="Pose del Esqueleto"
            badge={activePoseLabel}
            accentClass="text-resonant-gold"
            open={openSections.pose}
            onToggle={() => toggleSection('pose')}
          >
            <div className="grid grid-cols-2 lg:grid-cols-3 gap-1">
              {POSE_DISPLAY_OPTIONS.map((opt) => (
                <PxButton
                  key={opt.id}
                  size="sm"
                  variant={pose === opt.id ? 'primary' : 'secondary'}
                  showSelector={false}
                  aria-pressed={pose === opt.id}
                  onClick={() => setPose(opt.id)}
                >
                  {opt.label}
                </PxButton>
              ))}
            </div>
          </CollapsibleSection>

          {/* Collapsible Right Hand Weapon */}
          <CollapsibleSection
            title="Mano Derecha · Arma"
            badge={activeWeaponLabel}
            accentClass="text-ki-cyan"
            open={openSections.weapon}
            onToggle={() => toggleSection('weapon')}
          >
            <div className="grid grid-cols-2 lg:grid-cols-3 gap-1">
              {WEAPON_DISPLAY_OPTIONS.map((opt) => (
                <PxButton
                  key={opt.id}
                  size="sm"
                  variant={weapon === opt.id ? 'primary' : 'ghost'}
                  showSelector={false}
                  aria-pressed={weapon === opt.id}
                  onClick={() => {
                    setWeapon(opt.id);
                    setShield(getDefaultShieldForWeapon(opt.id));
                  }}
                >
                  {opt.label}
                </PxButton>
              ))}
              <PxButton
                size="sm"
                variant={weapon === 'none' ? 'primary' : 'ghost'}
                showSelector={false}
                aria-pressed={weapon === 'none'}
                onClick={() => setWeapon('none')}
              >
                Sin Arma
              </PxButton>
            </div>
          </CollapsibleSection>

          {/* Collapsible Left Hand Shield */}
          <CollapsibleSection
            title="Mano Izquierda · Escudo"
            badge={activeShieldLabel}
            accentClass="text-pale-gold"
            open={openSections.shield}
            onToggle={() => toggleSection('shield')}
          >
            <div className="grid grid-cols-2 lg:grid-cols-3 gap-1">
              {SHIELD_DISPLAY_OPTIONS.map((opt) => (
                <PxButton
                  key={opt.id}
                  size="sm"
                  variant={shield === opt.id ? 'primary' : 'ghost'}
                  showSelector={false}
                  aria-pressed={shield === opt.id}
                  onClick={() => setShield(opt.id)}
                >
                  {opt.label}
                </PxButton>
              ))}
            </div>
          </CollapsibleSection>

          {/* Collapsible Body Container Finish */}
          <CollapsibleSection
            title="Acabado Contenedor"
            badge={activeContainerLabel}
            accentClass="text-porcelain"
            open={openSections.container}
            onToggle={() => toggleSection('container')}
          >
            <div className="grid grid-cols-2 gap-1">
              {ALL_CONTAINER_IDS.map((id) => {
                const container = getBodyContainer(id);
                return (
                  <PxButton
                    key={id}
                    size="sm"
                    variant={containerId === id ? 'primary' : 'ghost'}
                    showSelector={false}
                    aria-pressed={containerId === id}
                    onClick={() => setContainerId(id)}
                  >
                    <span className="truncate">{container.name}</span>
                  </PxButton>
                );
              })}
            </div>
          </CollapsibleSection>

          {/* Collapsible File / Orientation / Texture Options */}
          <CollapsibleSection
            title="Archivo 3D y Textura"
            badge={customModelName || 'Maniquí Base'}
            accentClass="text-bone-gray"
            open={openSections.files}
            onToggle={() => toggleSection('files')}
          >
            <div className="flex flex-col gap-1.5 text-[11px]">
              <div className="text-bone-gray truncate">
                Modelo: <span className="text-pale-gold">{customModelName || 'Base SoulDoll (20 huesos)'}</span>
              </div>
              <div className="text-bone-gray truncate">
                Textura: <span className="text-porcelain">{customTextureName || 'Original / Ninguna'}</span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {customModelName && (
                  <PxButton
                    size="sm"
                    variant={flipFacing ? 'primary' : 'ghost'}
                    showSelector={false}
                    onClick={handleToggleFlipFacing}
                  >
                    Voltear 180°
                  </PxButton>
                )}
                {customTextureName && (
                  <>
                    <PxButton
                      size="sm"
                      variant={flipTextureY ? 'primary' : 'ghost'}
                      showSelector={false}
                      onClick={handleToggleFlipTextureY}
                    >
                      Invertir UV
                    </PxButton>
                    <PxButton
                      size="sm"
                      variant="ghost"
                      showSelector={false}
                      onClick={handleClearCustomTexture}
                    >
                      Quitar Tex.
                    </PxButton>
                  </>
                )}
              </div>
              {autoRiggingStatus && (
                <div className="text-[10px] text-ki-cyan font-mono bg-smoked-wood/80 border border-ash-purple px-2 py-1 break-words">
                  {autoRiggingStatus}
                </div>
              )}
            </div>
          </CollapsibleSection>
        </div>
      )}
    </div>
  );
};
