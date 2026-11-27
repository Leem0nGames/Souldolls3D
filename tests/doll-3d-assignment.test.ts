import * as THREE from 'three';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  computeBattleDoll3DFacingYaw,
  computeBattleDoll3DScale,
} from '../src/data/models3d.ts';
import { SPECIES } from '../src/data/species.ts';
import {
  format3DAssignmentBadge,
  getAll3DSpeciesIds,
  inferModelFormatFromFilename,
  isSpecies3DAssigned,
  parseMetaIndex,
  resolveEffective3DMeta,
  sanitizeModelScale,
  serializeMetaIndex,
  type SoulDoll3DAssignmentMeta,
  type StaticSoulDoll3DEntry,
} from '../src/domain/Doll3DAssignmentLogic.ts';
import { DOLL_BONE_SPECS } from '../src/domain/DollRigLogic.ts';
import { filterGrimoireSpecies } from '../src/domain/SpriteStudioLogic.ts';
import { createPresetWizardMarkers } from '../src/engine/DollAutoRigger.ts';
import { loadSpeciesDollRig3D } from '../src/engine/Doll3DLoader.ts';
import { validateSkinnedGeometry } from '../src/engine/DollRig3D.ts';
import {
  clearDoll3DStoreForTests,
  getAllAssigned3DSpeciesIds,
  hasSpecies3DModel,
  loadSpecies3DRecord,
  onDoll3DRegistryChange,
  removeSpecies3DModel,
  saveSpecies3DModel,
} from '../src/save/Doll3DStore.ts';

function buildSyntheticBipedObjBytes(): ArrayBuffer {
  const lines: string[] = [];
  let vertexBase = 1;

  const addBox = (
    cx: number,
    cy: number,
    cz: number,
    hx: number,
    hy: number,
    hz: number
  ) => {
    const corners = [
      [cx - hx, cy - hy, cz - hz],
      [cx + hx, cy - hy, cz - hz],
      [cx + hx, cy + hy, cz - hz],
      [cx - hx, cy + hy, cz - hz],
      [cx - hx, cy - hy, cz + hz],
      [cx + hx, cy - hy, cz + hz],
      [cx + hx, cy + hy, cz + hz],
      [cx - hx, cy + hy, cz + hz],
    ];
    for (const [x, y, z] of corners) {
      lines.push(`v ${x.toFixed(4)} ${y.toFixed(4)} ${z.toFixed(4)}`);
    }
    const v = vertexBase;
    const faces = [
      [v, v + 1, v + 2],
      [v, v + 2, v + 3],
      [v + 4, v + 6, v + 5],
      [v + 4, v + 7, v + 6],
      [v, v + 4, v + 5],
      [v, v + 5, v + 1],
      [v + 2, v + 6, v + 7],
      [v + 2, v + 7, v + 3],
      [v + 1, v + 5, v + 6],
      [v + 1, v + 6, v + 2],
      [v, v + 3, v + 7],
      [v, v + 7, v + 4],
    ];
    for (const [a, b, c] of faces) {
      lines.push(`f ${a} ${b} ${c}`);
    }
    vertexBase += 8;
  };

  // Normalized ~1.68m humanoid biped (head + torso + legs + arms)
  addBox(0, 1.48, 0, 0.16, 0.19, 0.16);
  addBox(0, 0.96, 0, 0.17, 0.28, 0.11);
  addBox(-0.1, 0.34, 0, 0.07, 0.34, 0.08);
  addBox(0.1, 0.34, 0, 0.07, 0.34, 0.08);
  addBox(-0.34, 1.04, 0, 0.16, 0.06, 0.06);
  addBox(0.34, 1.04, 0, 0.16, 0.06, 0.06);

  return new TextEncoder().encode(lines.join('\n')).buffer;
}

describe('Doll 3D Gradual Assignment Pipeline', () => {
  beforeEach(() => {
    clearDoll3DStoreForTests();
  });

  it('sanitizes battle scales, infers formats, and formats badges', () => {
    expect(sanitizeModelScale(undefined)).toBe(1);
    expect(sanitizeModelScale(Number.NaN)).toBe(1);
    expect(sanitizeModelScale(0.1)).toBe(0.5);
    expect(sanitizeModelScale(2.9)).toBe(1.8);
    expect(sanitizeModelScale(1.136)).toBe(1.14);

    expect(inferModelFormatFromFilename('hero.OBJ')).toBe('obj');
    expect(inferModelFormatFromFilename('model.gltf')).toBe('gltf');
    expect(inferModelFormatFromFilename('sd-006.glb')).toBe('glb');

    const baseMeta: SoulDoll3DAssignmentMeta = {
      speciesId: 1,
      source: 'user',
      format: 'procedural',
      modelName: 'Armadura Paladín',
      containerId: 'cuerpo_paladin',
      weapon: 'sword_shield',
      shield: 'paladin_shield',
      scale: 1,
      flipFacing: false,
      flipTextureY: false,
      hasCustomTexture: false,
      updatedAt: 100,
    };
    expect(format3DAssignmentBadge(baseMeta)).toBe('3D · Base');
    expect(format3DAssignmentBadge({ ...baseMeta, format: 'glb' })).toBe('3D · GLB');
  });

  it('prioritizes user 3D assignments over static registry entries and round-trips JSON index', () => {
    const staticEntries: StaticSoulDoll3DEntry[] = [
      {
        speciesId: 1,
        label: 'Brasito Static',
        format: 'glb',
        modelUrl: '/assets/models/brasito.glb',
        scale: 1.1,
      },
      {
        speciesId: 4,
        label: 'Gotin Static',
        format: 'obj',
        modelUrl: '/assets/models/gotin.obj',
      },
    ];

    const userMap: Record<number, SoulDoll3DAssignmentMeta> = {
      1: {
        speciesId: 1,
        source: 'user',
        format: 'glb',
        modelName: 'Brasito Custom Studio.glb',
        containerId: 'armazon_mago',
        weapon: 'staff',
        shield: 'arcane_buckler',
        scale: 1.25,
        flipFacing: true,
        flipTextureY: false,
        hasCustomTexture: true,
        textureName: 'albedo.png',
        updatedAt: 12345,
      },
    };

    const resolvedBrasito = resolveEffective3DMeta(1, userMap, staticEntries);
    expect(resolvedBrasito?.source).toBe('user');
    expect(resolvedBrasito?.modelName).toBe('Brasito Custom Studio.glb');
    expect(resolvedBrasito?.scale).toBe(1.25);

    const resolvedGotin = resolveEffective3DMeta(4, userMap, staticEntries);
    expect(resolvedGotin?.source).toBe('static');
    expect(resolvedGotin?.format).toBe('obj');

    expect(resolveEffective3DMeta(25, userMap, staticEntries)).toBeNull();
    expect(isSpecies3DAssigned(4, userMap, staticEntries)).toBe(true);
    expect(getAll3DSpeciesIds(userMap, staticEntries)).toEqual([1, 4]);

    const parsed = parseMetaIndex(serializeMetaIndex(userMap));
    expect(parsed[1]?.modelName).toBe('Brasito Custom Studio.glb');
    expect(parsed[1]?.weapon).toBe('staff');
    expect(parseMetaIndex('{invalid')).toEqual({});
  });

  it('filters Sprite Studio Grimoire catalog cleanly by model3d status', () => {
    const assigned = new Set<number>([1, 7]);
    const only3D = filterGrimoireSpecies({
      maxId: 52,
      query: '',
      filter: 'model3d',
      speciesMap: SPECIES,
      registry: [],
      assigned3DIds: assigned,
    });
    expect(only3D.map((e) => e.id)).toEqual([1, 7]);
    expect(only3D.every((e) => e.has3DModel)).toBe(true);

    const allEntries = filterGrimoireSpecies({
      maxId: 10,
      query: '',
      filter: 'all',
      speciesMap: SPECIES,
      registry: [],
      assigned3DIds: assigned,
    });
    expect(allEntries.find((e) => e.id === 1)?.has3DModel).toBe(true);
    expect(allEntries.find((e) => e.id === 2)?.has3DModel).toBe(false);
  });

  it('persists, notifies, loads procedural & OBJ 3D rigs, and removes assignments cleanly', async () => {
    let changeEvents = 0;
    const unsub = onDoll3DRegistryChange(() => {
      changeEvents += 1;
    });

    await saveSpecies3DModel({
      speciesId: 1,
      format: 'procedural',
      modelName: 'Armadura Paladín',
      containerId: 'cuerpo_paladin',
      weapon: 'staff',
      shield: 'paladin_shield',
      scale: 1.15,
      flipFacing: false,
      flipTextureY: false,
      hasCustomTexture: false,
    });

    expect(hasSpecies3DModel(1)).toBe(true);
    expect(hasSpecies3DModel(4)).toBe(false);
    expect(getAllAssigned3DSpeciesIds()).toEqual([1]);
    expect(changeEvents).toBeGreaterThanOrEqual(1);

    const loadedProcedural = await loadSpeciesDollRig3D(1);
    expect(loadedProcedural).not.toBeNull();
    expect(loadedProcedural?.meta.weapon).toBe('staff');
    expect(loadedProcedural?.rig.skeleton.bones.length).toBe(DOLL_BONE_SPECS.length);
    loadedProcedural?.dispose();

    const objBytes = buildSyntheticBipedObjBytes();
    const markers = createPresetWizardMarkers('anime', 1.68);
    await saveSpecies3DModel({
      speciesId: 2,
      format: 'obj',
      modelName: 'test-doll.obj',
      modelBytes: objBytes,
      containerId: 'armazon_mago',
      weapon: 'sword_shield',
      shield: 'arcane_buckler',
      scale: 1.05,
      flipFacing: false,
      flipTextureY: false,
      hasCustomTexture: false,
      wizardMarkers: markers,
    });

    const record2 = await loadSpecies3DRecord(2);
    expect(record2?.modelBytes?.byteLength).toBe(objBytes.byteLength);

    const loadedObj = await loadSpeciesDollRig3D(2);
    expect(loadedObj).not.toBeNull();
    expect(loadedObj?.rig.skeleton.bones.length).toBe(DOLL_BONE_SPECS.length);
    let skinnedCount = 0;
    loadedObj?.rig.group.traverse((obj) => {
      if ((obj as THREE.SkinnedMesh).isSkinnedMesh) {
        skinnedCount += 1;
        const skinned = obj as THREE.SkinnedMesh;
        const check = validateSkinnedGeometry(skinned.geometry, DOLL_BONE_SPECS.length);
        expect(check.valid).toBe(true);
      }
    });
    expect(skinnedCount).toBeGreaterThan(0);
    loadedObj?.dispose();

    await removeSpecies3DModel(1);
    expect(hasSpecies3DModel(1)).toBe(false);
    expect(getAllAssigned3DSpeciesIds()).toEqual([2]);
    unsub();
  });

  it('computes BattleScene 3D scale and facing yaw accurately', () => {
    const worldScale = computeBattleDoll3DScale(2.0, 1.0);
    expect(worldScale).toBeCloseTo((2.0 * 0.86) / 1.68, 4);
    expect(computeBattleDoll3DScale(2.0, 1.25)).toBeGreaterThan(worldScale);

    // Facing toward +X/+Z yields positive yaw, symmetric from enemy toward player
    const playerYaw = computeBattleDoll3DFacingYaw({ x: -1.6, z: 1.1 }, { x: 1.6, z: -1.4 });
    const enemyYaw = computeBattleDoll3DFacingYaw({ x: 1.6, z: -1.4 }, { x: -1.6, z: 1.1 });
    expect(Math.abs(Math.abs(playerYaw - enemyYaw) - Math.PI)).toBeLessThan(0.001);
  });
});
