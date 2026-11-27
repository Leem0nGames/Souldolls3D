import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  clampBoneEuler,
  computeRestBoneWorldPositions,
  DOLL_BONE_INDEX,
  DOLL_BONE_SPECS,
  DOLL_NODE_SOCKETS,
  normalizeSkinWeights,
  SHIELD_DISPLAY_OPTIONS,
  WEAPON_DISPLAY_OPTIONS,
} from '../src/domain/DollRigLogic.ts';
import {
  autoRigLoadedScene,
  createPresetWizardMarkers,
  extractSceneWizardMarkers,
} from '../src/engine/DollAutoRigger.ts';
import { DollRig3D, validateSkinnedGeometry } from '../src/engine/DollRig3D.ts';
import { applyWizardMarkerPosition } from '../src/engine/RigWizardOverlay3D.ts';
import { buildShield3D, buildWeapon3D } from '../src/engine/DollWeapons3D.ts';

/**
 * Builds a synthetic multi-mesh chibi anime doll in A-pose (arms wide, huge head, short legs)
 * scaled to raw 100 units and rotated/offset to verify world-matrix baking & auto-orientation.
 */
function createSyntheticChibiAPoseGroup(): THREE.Group {
  const root = new THREE.Group();
  root.scale.set(0.01, 0.01, 0.01);
  root.position.set(12, -5, 4);

  const mat = new THREE.MeshStandardMaterial({ color: 0xffccdd });

  // Head (huge chibi head: height 1.05..1.68 in normalized space -> 105..168 raw)
  const head = new THREE.Mesh(new THREE.SphereGeometry(28, 16, 12), mat);
  head.position.set(0, 136, 0);
  root.add(head);

  // Neck
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(5, 6, 12, 10), mat);
  neck.position.set(0, 103, 0);
  root.add(neck);

  // Torso (waist/chest/hips: y 60..100)
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(12, 14, 42, 14, 6), mat);
  torso.position.set(0, 80, 0);
  root.add(torso);

  // Legs (y 0..60, separated in X at ±9, plus toes pointing -Z to test auto-flip to +Z)
  for (const side of [-1, 1] as const) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(6, 5, 58, 10, 6), mat);
    leg.position.set(side * 9, 29, 0);
    root.add(leg);

    const boot = new THREE.Mesh(new THREE.BoxGeometry(10, 6, 18), mat);
    boot.position.set(side * 9, 3, -5); // toes pointing -Z before auto-flip
    root.add(boot);

    // Outstretched A-pose arms (from x=±14, y=94 down-out to x=±56, y=72)
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(4.5, 4, 48, 10, 8), mat);
    arm.rotation.z = side * (Math.PI * 0.34);
    arm.position.set(side * 35, 83, 0);
    root.add(arm);
  }

  return root;
}

/**
 * Builds a synthetic tall stylized anime character in T-pose matching SD-006.glb proportions:
 * slim waist at ~0.51H, wide bust/collar/hair, horizontal arms at ~0.65H, large anime head 0.74H..1.00H.
 */
function createSyntheticTallAnimeTPoseGroup(): THREE.Group {
  const root = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: 0xd8b8ff });
  const H = 168; // 1.68m scaled 100x

  // Anime head + tall hair (0.74H..1.00H -> y 124..168)
  const head = new THREE.Mesh(new THREE.SphereGeometry(20, 16, 12), mat);
  head.position.set(0, 146, 0);
  root.add(head);

  // Side hair locks hanging to ~0.70H (wider than slim waist)
  for (const side of [-1, 1] as const) {
    const lock = new THREE.Mesh(new THREE.CylinderGeometry(3.5, 2.5, 28, 8), mat);
    lock.position.set(side * 16, 130, -3);
    root.add(lock);
  }

  // Neck (0.71H..0.74H -> y 119..124)
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(5, 5.5, 8, 10), mat);
  neck.position.set(0, 122, 0);
  root.add(neck);

  // Tapered anime torso: wide chest/shoulders (r=16 at y=108), VERY slim waist (r=8 at y=86), wide hips/skirt (r=17 at y=72)
  const torsoPts = [
    new THREE.Vector2(17, 72), // hips/skirt (0.43H)
    new THREE.Vector2(8, 86),  // slim anime waist (0.51H) - deliberately narrower than neck hair!
    new THREE.Vector2(16, 102), // chest (0.61H)
    new THREE.Vector2(15, 114), // upper chest/collar (0.68H)
    new THREE.Vector2(6, 119),  // neck base (0.71H)
  ];
  const torso = new THREE.Mesh(new THREE.LatheGeometry(torsoPts, 16), mat);
  root.add(torso);

  // Legs (y 0..72 -> 0..0.43H), separated around ±11, toes pointing +Z
  for (const side of [-1, 1] as const) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(7, 4.5, 70, 10, 8), mat);
    leg.position.set(side * 11, 35, 0);
    root.add(leg);

    const boot = new THREE.Mesh(new THREE.BoxGeometry(10, 6, 18), mat);
    boot.position.set(side * 11, 3, 5);
    root.add(boot);

    // Horizontal T-pose arm at ~0.65H (y = 109), extending from x=±17 out to x=±70
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(4.5, 3.8, 54, 10, 8), mat);
    arm.rotation.z = Math.PI * 0.5;
    arm.position.set(side * 44, 109, 0);
    root.add(arm);
  }

  // Ground to exact y = 0..H
  void H;
  return root;
}

describe('DollRig3D clean humanoid rigging & hand attachment nodes', () => {
  it('normalizes skin weights strictly to sum = 1.0 with fallback for zero sums', () => {
    const norm = normalizeSkinWeights(2, 0.7, 3, 0.3, 4, -0.5);
    expect(norm.weights[0]).toBeCloseTo(0.7, 6);
    expect(norm.weights[1]).toBeCloseTo(0.3, 6);
    expect(norm.weights[2]).toBe(0);
    expect(norm.weights[3]).toBe(0);
    expect(norm.weights.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);

    const zeroFallback = normalizeSkinWeights(7, 0, 8, -2);
    expect(zeroFallback.indices[0]).toBe(7);
    expect(zeroFallback.weights).toEqual([1, 0, 0, 0]);
  });

  it('clamps joint Euler rotations strictly within anatomical bounds', () => {
    const [rx, ry, rz] = clampBoneEuler('forearm_R', 1.8, 0, -2.5);
    expect(rx).toBeLessThanOrEqual(0.08);
    expect(ry).toBe(0);
    expect(rz).toBeGreaterThanOrEqual(-0.35);
  });

  it('builds 20-bone hierarchy, exact rest-pose inverse bind matrices, and normalized skinning with zero deformation', () => {
    const rig = new DollRig3D('cuerpo_paladin');
    expect(rig.skeleton.bones).toHaveLength(DOLL_BONE_SPECS.length);
    expect(DOLL_BONE_SPECS).toHaveLength(20);

    // Every bone parent matches spec
    for (const spec of DOLL_BONE_SPECS) {
      const bone = rig.bones[spec.name];
      if (spec.parent) {
        expect(bone.parent).toBe(rig.bones[spec.parent]);
      } else {
        expect(bone.parent).toBe(rig.skinnedMesh);
      }
    }

    // Validate all vertex positions, skin indices, and skin weights
    const validation = validateSkinnedGeometry(
      rig.skinnedMesh.geometry,
      rig.skeleton.bones.length
    );
    expect(validation.valid).toBe(true);
    expect(validation.vertexCount).toBeGreaterThan(500);
    expect(validation.invalidIndexVertices).toBe(0);
    expect(validation.invalidWeightVertices).toBe(0);
    expect(validation.nonFiniteVertices).toBe(0);
    expect(validation.maxWeightError).toBeLessThan(1e-5);

    // In rest pose, bone.matrixWorld * boneInverse must equal Identity (zero bind-pose deformation)
    rig.applyPoseImmediate('rest', 0);
    rig.skeleton.update();
    const restPositions = computeRestBoneWorldPositions();
    const tmpPos = new THREE.Vector3();
    const skinMat = new THREE.Matrix4();
    const identity = new THREE.Matrix4();

    for (let i = 0; i < DOLL_BONE_SPECS.length; i++) {
      const spec = DOLL_BONE_SPECS[i];
      const bone = rig.bones[spec.name];
      bone.getWorldPosition(tmpPos);
      const expected = restPositions[spec.name];
      expect(tmpPos.x).toBeCloseTo(expected[0], 5);
      expect(tmpPos.y).toBeCloseTo(expected[1], 5);
      expect(tmpPos.z).toBeCloseTo(expected[2], 5);

      skinMat.multiplyMatrices(bone.matrixWorld, rig.skeleton.boneInverses[i]);
      let maxDiff = 0;
      for (let e = 0; e < 16; e++) {
        maxDiff = Math.max(maxDiff, Math.abs(skinMat.elements[e] - identity.elements[e]));
      }
      expect(maxDiff).toBeLessThan(1e-5);
    }

    // Ground contact check: feet rest flush on y = 0
    const box = rig.skinnedMesh.geometry.boundingBox!;
    expect(box.min.y).toBeGreaterThanOrEqual(-0.005);
    expect(box.min.y).toBeLessThanOrEqual(0.01);
    expect(box.max.y).toBeGreaterThan(1.62);

    rig.dispose();
  });

  it('parents attachment socket nodes to hands/head/chest and keeps equipped weapon & shield locked to hands across poses', () => {
    const rig = new DollRig3D('cuerpo_paladin');

    for (const sock of DOLL_NODE_SOCKETS) {
      expect(rig.nodes[sock.name].parent).toBe(rig.bones[sock.parentBone]);
    }

    rig.setRightHandWeapon('sword_shield');
    rig.setLeftHandShield('paladin_shield');

    const weaponObj = rig.nodes.rightHandNode.children.find((c) =>
      c.name.startsWith('Weapon_')
    );
    const shieldObj = rig.nodes.leftHandNode.children.find((c) =>
      c.name.startsWith('Shield_')
    );
    expect(weaponObj).toBeDefined();
    expect(shieldObj).toBeDefined();

    const nodeWorld = new THREE.Vector3();
    const equipWorld = new THREE.Vector3();
    const prevRightPos = new THREE.Vector3();
    const prevLeftPos = new THREE.Vector3();

    rig.applyPoseImmediate('rest', 0);
    rig.nodes.rightHandNode.getWorldPosition(prevRightPos);
    rig.nodes.leftHandNode.getWorldPosition(prevLeftPos);

    for (const pose of ['idle', 'attack', 'guard', 'walk', 'cast'] as const) {
      rig.applyPoseImmediate(pose, 0.45);
      rig.group.updateMatrixWorld(true);

      rig.nodes.rightHandNode.getWorldPosition(nodeWorld);
      weaponObj!.getWorldPosition(equipWorld);
      expect(nodeWorld.distanceTo(equipWorld)).toBeLessThan(1e-5);
      // Confirm pose actually moves the right hand relative to rest pose
      expect(nodeWorld.distanceTo(prevRightPos)).toBeGreaterThan(0.05);

      rig.nodes.leftHandNode.getWorldPosition(nodeWorld);
      shieldObj!.getWorldPosition(equipWorld);
      expect(nodeWorld.distanceTo(equipWorld)).toBeLessThan(1e-5);
      expect(nodeWorld.distanceTo(prevLeftPos)).toBeGreaterThan(0.05);
    }

    // Supports attaching arbitrary custom nodes onto backNode / headNode
    const capeMarker = new THREE.Group();
    capeMarker.name = 'CustomWing';
    rig.attachObjectToNode('backNode', capeMarker);
    expect(capeMarker.parent).toBe(rig.nodes.backNode);

    rig.dispose();
  });

  it('auto-rigs chibi A-pose multi-mesh models with scaled anatomical bones, region-isolated skin weights, GLTF texture flipY=false, and working animations', () => {
    const chibiGroup = createSyntheticChibiAPoseGroup();
    const dummyTex = new THREE.Texture();
    const rig = autoRigLoadedScene(chibiGroup, {
      customTexture: dummyTex,
      isGltfTextureSpace: true,
    });

    // Multi-mesh preservation + GLTF flipY=false texture
    expect(rig.extraSkinnedMeshes.length).toBe(9);
    const mat0 = rig.extraSkinnedMeshes[0].material as THREE.MeshStandardMaterial;
    expect(mat0.map).not.toBeNull();
    expect(mat0.map!.flipY).toBe(false);

    // Every sub-mesh must pass skinning validation and have bones parented inside rig.group
    expect(rig.bones.root.parent).toBe(rig.skinnedMesh);
    expect(rig.skinnedMesh.parent).toBe(rig.group);
    for (const sm of rig.extraSkinnedMeshes) {
      const check = validateSkinnedGeometry(sm.geometry, 20);
      expect(check.valid).toBe(true);
      expect(check.invalidWeightVertices).toBe(0);
    }

    // Check anatomical bone scaling: chibi hips must adapt below canonical 0.88m, and head/neck below 1.39m
    rig.applyPoseImmediate('rest', 0);
    rig.skeleton.update();
    const hipsPos = new THREE.Vector3();
    const neckPos = new THREE.Vector3();
    const handLRest = new THREE.Vector3();
    const handRRest = new THREE.Vector3();
    rig.bones.hips.getWorldPosition(hipsPos);
    rig.bones.neck.getWorldPosition(neckPos);
    rig.bones.hand_L.getWorldPosition(handLRest);
    rig.bones.hand_R.getWorldPosition(handRRest);

    expect(hipsPos.y).toBeLessThan(0.75);
    expect(hipsPos.y).toBeGreaterThan(0.55);
    expect(neckPos.y).toBeLessThan(1.22);
    // Outstretched A-pose arms must place wrists outward in X
    expect(handLRest.x).toBeGreaterThan(0.32);
    expect(handRRest.x).toBeLessThan(-0.32);

    // In rest pose, bone.matrixWorld * boneInverse must equal Identity (zero bind deformation)
    const skinMat = new THREE.Matrix4();
    const identity = new THREE.Matrix4();
    for (let i = 0; i < DOLL_BONE_SPECS.length; i++) {
      skinMat.multiplyMatrices(rig.skeleton.bones[i].matrixWorld, rig.skeleton.boneInverses[i]);
      let maxDiff = 0;
      for (let e = 0; e < 16; e++) {
        maxDiff = Math.max(maxDiff, Math.abs(skinMat.elements[e] - identity.elements[e]));
      }
      expect(maxDiff).toBeLessThan(1e-4);
    }

    // Region isolation check: head mesh (index 0) must never bleed onto hand/forearm/thigh bones
    const headGeo = rig.extraSkinnedMeshes[0].geometry;
    const headSkinIdx = headGeo.getAttribute('skinIndex') as THREE.BufferAttribute;
    const headSkinWt = headGeo.getAttribute('skinWeight') as THREE.BufferAttribute;
    const forbiddenHeadBones = new Set([
      DOLL_BONE_INDEX.hand_L,
      DOLL_BONE_INDEX.hand_R,
      DOLL_BONE_INDEX.forearm_L,
      DOLL_BONE_INDEX.forearm_R,
      DOLL_BONE_INDEX.upperArm_L,
      DOLL_BONE_INDEX.upperArm_R,
      DOLL_BONE_INDEX.thigh_L,
      DOLL_BONE_INDEX.thigh_R,
    ]);
    for (let v = 0; v < headSkinIdx.count; v++) {
      for (let k = 0; k < 4; k++) {
        const idx = headSkinIdx.getComponent(v, k);
        const wt = headSkinWt.getComponent(v, k);
        if (wt > 0.01) {
          expect(forbiddenHeadBones.has(idx)).toBe(false);
        }
      }
    }

    // Verify animations smoothly move arms down/forward from A-pose into combat idle & attack with weapons attached
    rig.setRightHandWeapon('sword_shield');
    rig.setLeftHandShield('paladin_shield');
    rig.setPose('idle');
    for (let step = 0; step < 30; step++) {
      rig.update(0.033);
    }
    const rightHandIdle = rig.getNodeWorldPosition('rightHandNode');
    const leftHandIdle = rig.getNodeWorldPosition('leftHandNode');
    expect(rightHandIdle.distanceTo(handRRest)).toBeGreaterThan(0.15);
    expect(leftHandIdle.distanceTo(handLRest)).toBeGreaterThan(0.15);
    // Arms fold forward (+Z) into combat stance rather than twisting behind back
    expect(rightHandIdle.z).toBeGreaterThan(0.05);
    expect(leftHandIdle.z).toBeGreaterThan(0.05);

    rig.dispose();
  });

  it('auto-rigs tall stylized anime T-pose characters (SD-006 proportions) without confusing slim waist for neck or locking arms to head', () => {
    const animeGroup = createSyntheticTallAnimeTPoseGroup();
    const rig = autoRigLoadedScene(animeGroup);

    for (const sm of rig.extraSkinnedMeshes) {
      const check = validateSkinnedGeometry(sm.geometry, 20);
      expect(check.valid).toBe(true);
    }

    rig.applyPoseImmediate('rest', 0);
    rig.skeleton.update();

    const hipsPos = new THREE.Vector3();
    const neckPos = new THREE.Vector3();
    const upperArmL = new THREE.Vector3();
    const handLRest = new THREE.Vector3();
    const handRRest = new THREE.Vector3();
    rig.bones.hips.getWorldPosition(hipsPos);
    rig.bones.neck.getWorldPosition(neckPos);
    rig.bones.upperArm_L.getWorldPosition(upperArmL);
    rig.bones.hand_L.getWorldPosition(handLRest);
    rig.bones.hand_R.getWorldPosition(handRRest);

    // Neck must stay above T-pose shoulders (> 1.10m), never pulled down to slim waist (~0.86m)
    expect(neckPos.y).toBeGreaterThan(1.10);
    expect(hipsPos.y).toBeGreaterThan(0.65);
    expect(hipsPos.y).toBeLessThan(0.88);
    expect(upperArmL.y).toBeGreaterThan(1.00);
    expect(upperArmL.y).toBeLessThan(1.18);
    expect(handLRest.x).toBeGreaterThan(0.48);
    expect(handRRest.x).toBeLessThan(-0.48);

    // Verify outer T-pose arm vertices have zero head/neck bleed
    for (const sm of rig.extraSkinnedMeshes) {
      const pos = sm.geometry.getAttribute('position') as THREE.BufferAttribute;
      const idx = sm.geometry.getAttribute('skinIndex') as THREE.BufferAttribute;
      const wt = sm.geometry.getAttribute('skinWeight') as THREE.BufferAttribute;
      for (let v = 0; v < pos.count; v++) {
        if (Math.abs(pos.getX(v)) > 0.30) {
          for (let k = 0; k < 4; k++) {
            const b = idx.getComponent(v, k);
            const w = wt.getComponent(v, k);
            if (w > 0.02) {
              expect(b).not.toBe(DOLL_BONE_INDEX.head);
              expect(b).not.toBe(DOLL_BONE_INDEX.neck);
            }
          }
        }
      }
    }

    // Verify idle combat stance folds T-pose arms cleanly down and forward
    rig.setPose('idle');
    for (let step = 0; step < 30; step++) {
      rig.update(0.033);
    }
    const rightHandIdle = rig.getNodeWorldPosition('rightHandNode');
    const leftHandIdle = rig.getNodeWorldPosition('leftHandNode');
    expect(rightHandIdle.distanceTo(handRRest)).toBeGreaterThan(0.25);
    expect(leftHandIdle.distanceTo(handLRest)).toBeGreaterThan(0.25);
    expect(rightHandIdle.z).toBeGreaterThan(0.05);
    expect(leftHandIdle.z).toBeGreaterThan(0.05);

    rig.dispose();
  });

  it('supports Mixamo 3D Wizard marker extraction, symmetry mirroring, and custom marker re-rigging', () => {
    const animeGroup = createSyntheticTallAnimeTPoseGroup();
    const extracted = extractSceneWizardMarkers(animeGroup);
    expect(extracted.neckY).toBeGreaterThan(1.10);
    expect(extracted.wristL[0]).toBeGreaterThan(0.45);

    const preset = createPresetWizardMarkers('anime', 1.68);
    const updatedElbow = applyWizardMarkerPosition(preset, 'elbowL', [0.46, 1.05, 0.04], true);
    expect(updatedElbow.elbowL).toEqual([0.46, 1.05, 0.04]);
    expect(updatedElbow.elbowR).toEqual([-0.46, 1.05, 0.04]);

    const prevTipDelta = updatedElbow.handTipL[0] - updatedElbow.wristL[0];
    const updatedWrist = applyWizardMarkerPosition(updatedElbow, 'wristL', [0.70, 1.04, 0.02], true);
    expect(updatedWrist.wristR[0]).toBeCloseTo(-0.70, 5);
    expect(updatedWrist.handTipL[0] - updatedWrist.wristL[0]).toBeCloseTo(prevTipDelta, 5);

    const customRig = autoRigLoadedScene(animeGroup, { wizardMarkers: updatedWrist });
    customRig.applyPoseImmediate('rest', 0);
    customRig.skeleton.update();
    const handPos = new THREE.Vector3();
    customRig.bones.hand_L.getWorldPosition(handPos);
    expect(handPos.x).toBeCloseTo(0.70, 2);
    expect(handPos.y).toBeCloseTo(1.04, 2);

    customRig.dispose();
  });

  it('builds and disposes all 12 weapon kinds and 5 shield kinds cleanly', () => {
    for (const opt of WEAPON_DISPLAY_OPTIONS) {
      const built = buildWeapon3D(opt.id);
      expect(built.group.children.length).toBeGreaterThanOrEqual(3);
      built.dispose();
    }

    for (const opt of SHIELD_DISPLAY_OPTIONS) {
      const built = buildShield3D(opt.id);
      if (opt.id === 'none') {
        expect(built).toBeNull();
      } else {
        expect(built).not.toBeNull();
        expect(built!.group.children.length).toBeGreaterThanOrEqual(3);
        built!.dispose();
      }
    }
  });
});
