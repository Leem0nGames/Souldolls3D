import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  clampBoneEuler,
  computeRestBoneWorldPositions,
  DOLL_BONE_SPECS,
  DOLL_NODE_SOCKETS,
  normalizeSkinWeights,
  SHIELD_DISPLAY_OPTIONS,
  WEAPON_DISPLAY_OPTIONS,
} from '../src/domain/DollRigLogic.ts';
import { DollRig3D, validateSkinnedGeometry } from '../src/engine/DollRig3D.ts';
import { buildShield3D, buildWeapon3D } from '../src/engine/DollWeapons3D.ts';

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
