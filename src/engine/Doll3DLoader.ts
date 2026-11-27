import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import type { Model3DFormat, SoulDoll3DAssignmentMeta } from '../domain/Doll3DAssignmentLogic.ts';
import { loadSpecies3DRecord } from '../save/Doll3DStore.ts';
import { autoRigLoadedScene } from './DollAutoRigger.ts';
import { DollRig3D } from './DollRig3D.ts';

export interface LoadedBattleDoll3D {
  rig: DollRig3D;
  meta: SoulDoll3DAssignmentMeta;
  dispose: () => void;
}

export async function parseModelSceneFromBytes(
  bytes: ArrayBuffer,
  format: 'glb' | 'gltf' | 'obj'
): Promise<THREE.Object3D> {
  if (format === 'obj') {
    const text = new TextDecoder().decode(bytes);
    return new OBJLoader().parse(text);
  }
  const gltf = await new GLTFLoader().parseAsync(bytes.slice(0), '');
  return gltf.scene;
}

export async function loadTextureFromBytes(
  bytes: ArrayBuffer,
  mimeType = 'image/png'
): Promise<THREE.Texture> {
  const blob = new Blob([bytes.slice(0)], { type: mimeType });
  const url = URL.createObjectURL(blob);
  try {
    const loader = new THREE.TextureLoader();
    const tex = await loader.loadAsync(url);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    return tex;
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function loadSceneFromUrl(
  url: string,
  format: Model3DFormat
): Promise<THREE.Object3D> {
  if (format === 'obj') {
    return new OBJLoader().loadAsync(url);
  }
  const gltf = await new GLTFLoader().loadAsync(url);
  return gltf.scene;
}

async function loadTextureFromUrl(url: string): Promise<THREE.Texture> {
  const tex = await new THREE.TextureLoader().loadAsync(url);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/**
 * Loads, auto-rigs, and outfits the 3D SoulDoll model assigned to `speciesId`.
 * Returns `null` when no 3D assignment exists so BattleScene falls back to 2.5D sprites.
 */
export async function loadSpeciesDollRig3D(
  speciesId: number,
  runtimeContainerId?: string
): Promise<LoadedBattleDoll3D | null> {
  const record = await loadSpecies3DRecord(speciesId);
  if (!record) return null;

  const effectiveContainer = record.containerId || runtimeContainerId || 'cuerpo_paladin';
  let customTexture: THREE.Texture | null = null;

  try {
    let rawScene: THREE.Object3D | null = null;
    if (record.format !== 'procedural') {
      if (record.modelBytes) {
        rawScene = await parseModelSceneFromBytes(record.modelBytes, record.format);
      } else if (record.modelUrl) {
        rawScene = await loadSceneFromUrl(record.modelUrl, record.format);
      }

      if (record.textureBytes) {
        customTexture = await loadTextureFromBytes(
          record.textureBytes,
          record.textureMimeType || 'image/png'
        );
      } else if (record.textureUrl) {
        customTexture = await loadTextureFromUrl(record.textureUrl);
      }
    }

    const rig =
      rawScene !== null
        ? autoRigLoadedScene(rawScene, {
            customTexture: customTexture ?? undefined,
            isGltfTextureSpace: !record.flipTextureY,
            flipFacing: record.flipFacing,
            wizardMarkers: record.wizardMarkers,
          })
        : new DollRig3D(effectiveContainer);

    rig.setContainerFinish(effectiveContainer);
    rig.setRightHandWeapon(record.weapon);
    rig.setLeftHandShield(record.shield);
    rig.setSkeletonVisible(false);
    rig.setPose('idle');
    rig.applyPoseImmediate('idle', 0);

    rig.group.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.frustumCulled = false;
      }
    });

    return {
      rig,
      meta: record,
      dispose: () => {
        rig.dispose();
        customTexture?.dispose();
      },
    };
  } catch (err) {
    customTexture?.dispose();
    throw err;
  }
}
