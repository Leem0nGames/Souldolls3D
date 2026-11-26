import * as THREE from 'three';
import {
  DOLL_BONE_INDEX,
  DOLL_BONE_SPECS,
  type DollBoneName,
  normalizeSkinWeights,
} from '../domain/DollRigLogic.ts';
import { DollRig3D } from './DollRig3D.ts';

interface BoneSegment {
  name: DollBoneName;
  p0: THREE.Vector3;
  p1: THREE.Vector3;
}

function distancePointToSegmentSquared(
  p: THREE.Vector3,
  a: THREE.Vector3,
  b: THREE.Vector3,
  target: THREE.Vector3
): number {
  const ab = new THREE.Vector3().subVectors(b, a);
  const ap = new THREE.Vector3().subVectors(p, a);
  let t = ap.dot(ab) / ab.lengthSq();
  t = Math.max(0, Math.min(1, t));
  target.copy(a).addScaledVector(ab, t);
  return p.distanceToSquared(target);
}

/**
 * Automatically extracts geometry from a loaded GLTF/OBJ scene, normalizes geometry into local object space
 * (bottom at y = 0, centered at x=0, z=0), normalizes height to ~1.72m, fits the canonical 20-bone SoulDoll skeleton
 * from DollRig3D, computes smooth bone skin weights for every vertex, binds the mesh to rig.skeleton,
 * and returns a fully rigged DollRig3D with complete gameplay animations and weapon/shield socket attachment.
 */
export function autoRigLoadedScene(
  gltfOrObject: THREE.Object3D,
  customTexture?: THREE.Texture
): DollRig3D {
  const sceneRoot = gltfOrObject.clone(true);
  sceneRoot.updateMatrixWorld(true);

  // 1. Create a pristine DollRig3D instance (provides canonical bones, skeleton, sockets, and animation loop)
  const rig = new DollRig3D('cuerpo_paladin');

  // 2. Collect all source meshes from the uploaded GLTF/OBJ scene
  const sourceMeshes: Array<{ geometry: THREE.BufferGeometry; material: any }> = [];
  sceneRoot.traverse((obj: any) => {
    if (obj.isMesh && obj.geometry) {
      const g = obj.geometry.clone();
      g.applyMatrix4(obj.matrix);
      if (!g.getAttribute('normal')) {
        g.computeVertexNormals();
      }
      sourceMeshes.push({ geometry: g, material: obj.material });
    }
  });

  if (sourceMeshes.length === 0) {
    throw new Error('No se encontró ninguna malla 3D (mesh) en el modelo cargado.');
  }

  // 3. Compute global bounding box to normalize height to ~1.72m and center at origin (y=0 at feet)
  const globalBox = new THREE.Box3();
  for (const item of sourceMeshes) {
    item.geometry.computeBoundingBox();
    if (item.geometry.boundingBox) {
      globalBox.union(item.geometry.boundingBox);
    }
  }

  const rawHeight = globalBox.max.y - globalBox.min.y;
  const targetHeight = 1.72;
  const scaleFactor = rawHeight > 0.01 ? targetHeight / rawHeight : 1.0;
  const cx = (globalBox.min.x + globalBox.max.x) * 0.5;
  const cz = (globalBox.min.z + globalBox.max.z) * 0.5;
  const cy = globalBox.min.y;

  for (const item of sourceMeshes) {
    if (Math.abs(scaleFactor - 1.0) > 0.01) {
      item.geometry.scale(scaleFactor, scaleFactor, scaleFactor);
    }
    item.geometry.translate(-cx, -cy, -cz);
    item.geometry.computeBoundingBox();
    item.geometry.computeBoundingSphere();

    // Ensure UVs exist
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
        const v = Math.max(0, Math.min(1, (y - boxUv.min.y) / hUv));
        uvArray[i * 2] = u;
        uvArray[i * 2 + 1] = v;
      }
      item.geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvArray, 2));
    }
  }

  // 4. Get bone world positions in rest pose directly from rig.bones
  rig.group.updateMatrixWorld(true);
  const boneWorldPos: Record<DollBoneName, THREE.Vector3> = {} as any;
  for (const spec of DOLL_BONE_SPECS) {
    const wPos = new THREE.Vector3();
    rig.bones[spec.name].getWorldPosition(wPos);
    boneWorldPos[spec.name] = wPos;
  }

  const segments: BoneSegment[] = [];
  for (const spec of DOLL_BONE_SPECS) {
    if (spec.parent) {
      segments.push({
        name: spec.name,
        p0: boneWorldPos[spec.parent],
        p1: boneWorldPos[spec.name],
      });
    }
  }

  // 5. Remove default mannequin skinned mesh from rig.group
  rig.group.remove(rig.skinnedMesh);
  rig.skinnedMesh.geometry.dispose();

  const customSkinnedGroup = new THREE.Group();
  customSkinnedGroup.name = 'CustomSkinnedMeshesGroup';

  // 6. Compute skin weights for each vertex against rig.bones and create SkinnedMeshes bound to rig.skeleton
  for (const item of sourceMeshes) {
    const geo = item.geometry;
    const posAttr = geo.getAttribute('position') as THREE.BufferAttribute;
    const vertexCount = posAttr.count;
    const skinIndices: number[] = [];
    const skinWeights: number[] = [];
    const closestPt = new THREE.Vector3();

    for (let i = 0; i < vertexCount; i++) {
      const vx = posAttr.getX(i);
      const vy = posAttr.getY(i);
      const vz = posAttr.getZ(i);
      const vPos = new THREE.Vector3(vx, vy, vz);

      const scores: Array<{ boneName: DollBoneName; distSq: number }> = [];
      for (const seg of segments) {
        const distSq = distancePointToSegmentSquared(vPos, seg.p0, seg.p1, closestPt);
        scores.push({ boneName: seg.name, distSq });
      }

      scores.push({ boneName: 'hips', distSq: vPos.distanceToSquared(boneWorldPos.hips) });
      scores.push({ boneName: 'chest', distSq: vPos.distanceToSquared(boneWorldPos.chest) });
      scores.sort((a, b) => a.distSq - b.distSq);

      const best0 = scores[0];
      const best1 = scores[1] ?? best0;
      const best2 = scores[2] ?? best1;
      const best3 = scores[3] ?? best2;

      const w0 = 1 / (best0.distSq + 0.0001);
      const w1 = 1 / (best1.distSq + 0.0001);
      const w2 = 1 / (best2.distSq + 0.0001);
      const w3 = 1 / (best3.distSq + 0.0001);

      const i0 = DOLL_BONE_INDEX[best0.boneName];
      const i1 = DOLL_BONE_INDEX[best1.boneName];
      const i2 = DOLL_BONE_INDEX[best2.boneName];
      const i3 = DOLL_BONE_INDEX[best3.boneName];

      const normalized = normalizeSkinWeights(i0, w0, i1, w1, i2, w2, i3, w3);
      skinIndices.push(...normalized.indices);
      skinWeights.push(...normalized.weights);
    }

    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
    geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));

    let matToUse: THREE.Material | THREE.Material[];
    if (customTexture) {
      customTexture.colorSpace = THREE.SRGBColorSpace;
      customTexture.wrapS = THREE.RepeatWrapping;
      customTexture.wrapT = THREE.RepeatWrapping;
      customTexture.needsUpdate = true;
      matToUse = new THREE.MeshStandardMaterial({
        map: customTexture,
        roughness: 0.45,
        metalness: 0.1,
        side: THREE.DoubleSide,
      });
    } else {
      matToUse = item.material;
      if (Array.isArray(matToUse)) {
        matToUse.forEach((m: any) => {
          if (m && m.isMaterial) {
            m.side = THREE.DoubleSide;
            m.needsUpdate = true;
          }
        });
      } else if (matToUse && (matToUse as any).isMaterial) {
        (matToUse as any).side = THREE.DoubleSide;
        (matToUse as any).needsUpdate = true;
      } else {
        matToUse = new THREE.MeshStandardMaterial({
          color: 0xcccccc,
          roughness: 0.45,
          side: THREE.DoubleSide,
        });
      }
    }

    const skinnedMesh = new THREE.SkinnedMesh(geo, matToUse);
    skinnedMesh.castShadow = true;
    skinnedMesh.receiveShadow = true;
    skinnedMesh.frustumCulled = false;
    skinnedMesh.bind(rig.skeleton, new THREE.Matrix4());
    customSkinnedGroup.add(skinnedMesh);
  }

  // 7. Re-attach root bone and custom skinned meshes group to rig
  rig.bones.root.updateMatrixWorld(true);
  rig.group.add(customSkinnedGroup);

  const primarySkinned = customSkinnedGroup.children.find((c) => (c as any).isSkinnedMesh) as THREE.SkinnedMesh;
  if (primarySkinned) {
    (rig as any).skinnedMesh = primarySkinned;
  }

  rig.applyPoseImmediate('idle', 0);
  return rig;
}
