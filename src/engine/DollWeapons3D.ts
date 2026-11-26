import * as THREE from 'three';
import type { DollShieldKind } from '../domain/DollRigLogic.ts';
import type { DollWeaponKind } from '../domain/types.ts';
import { hexToNumber, PALETTE } from '../gfx/Palette.ts';

export interface BuiltEquipment3D {
  group: THREE.Group;
  dispose: () => void;
}

function makeMaterials() {
  const bronze = new THREE.MeshStandardMaterial({
    color: hexToNumber(PALETTE.resonantGold),
    metalness: 0.85,
    roughness: 0.28,
  });
  const darkBronze = new THREE.MeshStandardMaterial({
    color: hexToNumber(PALETTE.oldBronze),
    metalness: 0.78,
    roughness: 0.42,
  });
  const steel = new THREE.MeshStandardMaterial({
    color: hexToNumber(PALETTE.porcelain),
    metalness: 0.9,
    roughness: 0.22,
  });
  const darkIron = new THREE.MeshStandardMaterial({
    color: hexToNumber(PALETTE.stoneShadow),
    metalness: 0.82,
    roughness: 0.38,
  });
  const oak = new THREE.MeshStandardMaterial({
    color: hexToNumber(PALETTE.darkOak),
    metalness: 0.08,
    roughness: 0.78,
  });
  const leather = new THREE.MeshStandardMaterial({
    color: hexToNumber(PALETTE.leatherBrown),
    metalness: 0.05,
    roughness: 0.82,
  });
  const kiCrystal = new THREE.MeshStandardMaterial({
    color: hexToNumber(PALETTE.kiCyan),
    emissive: hexToNumber(PALETTE.kiCyan),
    emissiveIntensity: 0.55,
    metalness: 0.25,
    roughness: 0.14,
  });
  const soulCrystal = new THREE.MeshStandardMaterial({
    color: hexToNumber(PALETTE.soulViolet),
    emissive: hexToNumber(PALETTE.soulViolet),
    emissiveIntensity: 0.5,
    metalness: 0.22,
    roughness: 0.16,
  });
  const crimson = new THREE.MeshStandardMaterial({
    color: hexToNumber(PALETTE.riftCrimson),
    emissive: hexToNumber(PALETTE.bloodMoon),
    emissiveIntensity: 0.25,
    metalness: 0.35,
    roughness: 0.35,
  });
  const parchment = new THREE.MeshStandardMaterial({
    color: hexToNumber(PALETTE.paleGold),
    metalness: 0.02,
    roughness: 0.88,
  });

  return {
    bronze,
    darkBronze,
    steel,
    darkIron,
    oak,
    leather,
    kiCrystal,
    soulCrystal,
    crimson,
    parchment,
  };
}

function trackCleanup(group: THREE.Group): () => void {
  return () => {
    const geos = new Set<THREE.BufferGeometry>();
    const mats = new Set<THREE.Material>();
    group.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (m.isMesh) {
        if (m.geometry) geos.add(m.geometry);
        if (Array.isArray(m.material)) {
          m.material.forEach((mat) => mats.add(mat));
        } else if (m.material) {
          mats.add(m.material);
        }
      }
    });
    geos.forEach((g) => g.dispose());
    mats.forEach((mat) => mat.dispose());
  };
}

function makeBladeMesh(
  length: number,
  width: number,
  thickness: number,
  mat: THREE.Material
): THREE.Mesh {
  const shape = new THREE.Shape();
  const hw = width * 0.5;
  shape.moveTo(-hw, 0);
  shape.lineTo(hw, 0);
  shape.lineTo(hw * 0.82, length * 0.78);
  shape.lineTo(0, length);
  shape.lineTo(-hw * 0.82, length * 0.78);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: thickness * 0.35,
    bevelSize: hw * 0.18,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -thickness * 0.5);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  return mesh;
}

/**
 * Builds a multi-part 3D weapon whose grip/handle is centered at (0, 0, 0),
 * extending along +Y (head/blade) and -Y (pommel/butt) so it sits cleanly inside RightHandNode.
 */
export function buildWeapon3D(kind: DollWeaponKind): BuiltEquipment3D {
  const group = new THREE.Group();
  group.name = `Weapon_${kind}`;
  const m = makeMaterials();

  const addPart = (geo: THREE.BufferGeometry, mat: THREE.Material, px = 0, py = 0, pz = 0) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(px, py, pz);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };

  if (kind === 'sword_shield') {
    // Leather grip centered at (0,0,0)
    addPart(new THREE.CylinderGeometry(0.017, 0.019, 0.17, 10), m.leather, 0, 0, 0);
    // Pommel
    addPart(new THREE.OctahedronGeometry(0.026, 0), m.bronze, 0, -0.10, 0);
    // Winged crossguard
    const guard = addPart(new THREE.BoxGeometry(0.20, 0.026, 0.044), m.bronze, 0, 0.095, 0);
    guard.scale.set(1, 1, 1);
    addPart(new THREE.OctahedronGeometry(0.02, 0), m.kiCrystal, 0, 0.095, 0.022);
    // Beveled blade
    const blade = makeBladeMesh(0.68, 0.072, 0.014, m.steel);
    blade.position.set(0, 0.108, 0);
    group.add(blade);
    // Central Ki fuller inlay
    addPart(new THREE.BoxGeometry(0.014, 0.42, 0.022), m.kiCrystal, 0, 0.34, 0);
  } else if (kind === 'staff') {
    // Long carved oak shaft gripped around y=0
    addPart(new THREE.CylinderGeometry(0.018, 0.021, 1.32, 10), m.oak, 0, 0.14, 0);
    addPart(new THREE.CylinderGeometry(0.024, 0.024, 0.16, 10), m.leather, 0, 0, 0);
    addPart(new THREE.CylinderGeometry(0.025, 0.022, 0.06, 10), m.bronze, 0, -0.52, 0);
    // Crown cradle & floating crystal
    addPart(new THREE.TorusGeometry(0.068, 0.014, 8, 18), m.bronze, 0, 0.84, 0);
    addPart(new THREE.OctahedronGeometry(0.052, 0), m.crimson, 0, 0.85, 0);
    addPart(new THREE.ConeGeometry(0.022, 0.11, 6), m.bronze, -0.075, 0.88, 0);
    addPart(new THREE.ConeGeometry(0.022, 0.11, 6), m.bronze, 0.075, 0.88, 0);
  } else if (kind === 'spear') {
    addPart(new THREE.CylinderGeometry(0.016, 0.018, 1.36, 10), m.oak, 0, 0.12, 0);
    addPart(new THREE.CylinderGeometry(0.022, 0.022, 0.18, 10), m.leather, 0, 0, 0);
    addPart(new THREE.CylinderGeometry(0.026, 0.022, 0.08, 10), m.bronze, 0, 0.78, 0);
    const spearTip = makeBladeMesh(0.32, 0.075, 0.014, m.steel);
    spearTip.position.set(0, 0.81, 0);
    group.add(spearTip);
    addPart(new THREE.TorusGeometry(0.036, 0.009, 6, 14), m.kiCrystal, 0, 0.79, 0);
  } else if (kind === 'scythe') {
    addPart(new THREE.CylinderGeometry(0.018, 0.018, 1.38, 10), m.darkIron, 0, 0.14, 0);
    addPart(new THREE.CylinderGeometry(0.023, 0.023, 0.18, 10), m.leather, 0, 0, 0);
    addPart(new THREE.BoxGeometry(0.065, 0.065, 0.055), m.bronze, 0, 0.83, 0);
    // Curved crescent blade extending forward (+Z)
    const scytheShape = new THREE.Shape();
    scytheShape.moveTo(0, 0);
    scytheShape.quadraticCurveTo(0.24, 0.16, 0.44, -0.08);
    scytheShape.quadraticCurveTo(0.22, 0.04, 0, -0.09);
    scytheShape.closePath();
    const scytheGeo = new THREE.ExtrudeGeometry(scytheShape, {
      depth: 0.014,
      bevelEnabled: true,
      bevelThickness: 0.004,
      bevelSize: 0.004,
      bevelSegments: 1,
    });
    scytheGeo.translate(0, 0, -0.007);
    scytheGeo.rotateY(-Math.PI * 0.5);
    const scytheBlade = new THREE.Mesh(scytheGeo, m.soulCrystal);
    scytheBlade.position.set(0, 0.84, 0.01);
    scytheBlade.castShadow = true;
    group.add(scytheBlade);
  } else if (kind === 'hammer') {
    addPart(new THREE.CylinderGeometry(0.02, 0.022, 0.88, 10), m.oak, 0, 0.24, 0);
    addPart(new THREE.CylinderGeometry(0.024, 0.024, 0.17, 10), m.leather, 0, 0, 0);
    addPart(new THREE.BoxGeometry(0.14, 0.14, 0.28), m.darkIron, 0, 0.68, 0);
    addPart(new THREE.BoxGeometry(0.155, 0.155, 0.05), m.bronze, 0, 0.68, 0.125);
    addPart(new THREE.BoxGeometry(0.155, 0.155, 0.05), m.bronze, 0, 0.68, -0.125);
    addPart(new THREE.OctahedronGeometry(0.04, 0), m.kiCrystal, 0, 0.76, 0);
  } else if (kind === 'scepter') {
    addPart(new THREE.CylinderGeometry(0.016, 0.014, 0.72, 10), m.bronze, 0, 0.20, 0);
    addPart(new THREE.CylinderGeometry(0.021, 0.021, 0.15, 10), m.leather, 0, 0, 0);
    addPart(new THREE.TorusGeometry(0.07, 0.013, 8, 18), m.bronze, 0, 0.60, 0);
    addPart(new THREE.OctahedronGeometry(0.044, 0), m.kiCrystal, 0, 0.60, 0);
    addPart(new THREE.ConeGeometry(0.025, 0.09, 6), m.bronze, 0, 0.71, 0);
  } else if (kind === 'trident') {
    addPart(new THREE.CylinderGeometry(0.016, 0.018, 1.32, 10), m.darkBronze, 0, 0.14, 0);
    addPart(new THREE.CylinderGeometry(0.022, 0.022, 0.18, 10), m.leather, 0, 0, 0);
    addPart(new THREE.BoxGeometry(0.19, 0.032, 0.03), m.bronze, 0, 0.80, 0);
    const center = makeBladeMesh(0.27, 0.044, 0.012, m.kiCrystal);
    center.position.set(0, 0.82, 0);
    const leftProng = makeBladeMesh(0.20, 0.03, 0.01, m.steel);
    leftProng.position.set(-0.08, 0.81, 0);
    const rightProng = makeBladeMesh(0.20, 0.03, 0.01, m.steel);
    rightProng.position.set(0.08, 0.81, 0);
    group.add(center, leftProng, rightProng);
  } else if (kind === 'daggers') {
    addPart(new THREE.CylinderGeometry(0.014, 0.016, 0.14, 8), m.leather, 0, 0, 0);
    addPart(new THREE.BoxGeometry(0.10, 0.02, 0.032), m.bronze, 0, 0.075, 0);
    const blade = makeBladeMesh(0.34, 0.048, 0.01, m.steel);
    blade.position.set(0, 0.085, 0);
    group.add(blade);
    addPart(new THREE.OctahedronGeometry(0.018, 0), m.soulCrystal, 0, -0.08, 0);
  } else if (kind === 'wand') {
    addPart(new THREE.CylinderGeometry(0.010, 0.016, 0.44, 8), m.oak, 0, 0.16, 0);
    addPart(new THREE.CylinderGeometry(0.019, 0.019, 0.12, 8), m.bronze, 0, 0, 0);
    addPart(new THREE.OctahedronGeometry(0.034, 0), m.soulCrystal, 0, 0.40, 0);
    addPart(new THREE.TorusGeometry(0.045, 0.007, 6, 14), m.bronze, 0, 0.40, 0);
  } else if (kind === 'bow') {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, -0.48, -0.14),
      new THREE.Vector3(0, -0.22, 0.04),
      new THREE.Vector3(0, 0, 0.06),
      new THREE.Vector3(0, 0.22, 0.04),
      new THREE.Vector3(0, 0.48, -0.14),
    ]);
    addPart(new THREE.TubeGeometry(curve, 20, 0.016, 8, false), m.bronze, 0, 0, 0);
    addPart(new THREE.CylinderGeometry(0.021, 0.021, 0.15, 8), m.leather, 0, 0, 0.055);
    addPart(new THREE.CylinderGeometry(0.004, 0.004, 0.96, 6), m.kiCrystal, 0, 0, -0.14);
  } else if (kind === 'grimoire') {
    addPart(new THREE.BoxGeometry(0.055, 0.22, 0.16), m.soulCrystal, 0, 0.04, 0.04);
    addPart(new THREE.BoxGeometry(0.04, 0.20, 0.14), m.parchment, 0, 0.04, 0.04);
    addPart(new THREE.BoxGeometry(0.06, 0.05, 0.05), m.bronze, 0, 0.04, 0.09);
  } else {
    // 'orb'
    addPart(new THREE.CylinderGeometry(0.014, 0.016, 0.16, 8), m.bronze, 0, 0, 0);
    addPart(new THREE.IcosahedronGeometry(0.075, 1), m.kiCrystal, 0, 0.18, 0);
    const ring1 = addPart(new THREE.TorusGeometry(0.11, 0.009, 6, 18), m.bronze, 0, 0.18, 0);
    ring1.rotation.x = Math.PI * 0.35;
    const ring2 = addPart(new THREE.TorusGeometry(0.125, 0.007, 6, 18), m.soulCrystal, 0, 0.18, 0);
    ring2.rotation.y = Math.PI * 0.4;
  }

  return {
    group,
    dispose: trackCleanup(group),
  };
}

/**
 * Builds a multi-part 3D shield or off-hand item whose rear grip handle is at (0, 0, 0),
 * with the outer shield face facing +Z and shield top along +Y inside LeftHandNode.
 */
export function buildShield3D(kind: DollShieldKind): BuiltEquipment3D | null {
  if (kind === 'none') return null;

  const group = new THREE.Group();
  group.name = `Shield_${kind}`;
  const m = makeMaterials();

  const addPart = (geo: THREE.BufferGeometry, mat: THREE.Material, px = 0, py = 0, pz = 0) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(px, py, pz);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };

  if (kind === 'paladin_shield') {
    // Rear grip bar right at (0,0,0) inside the left hand palm
    addPart(new THREE.CylinderGeometry(0.014, 0.014, 0.13, 8), m.leather, 0, 0, 0);
    // Struts connecting grip to outer shield plate
    addPart(new THREE.BoxGeometry(0.05, 0.025, 0.045), m.darkBronze, 0, 0.05, 0.022);
    addPart(new THREE.BoxGeometry(0.05, 0.025, 0.045), m.darkBronze, 0, -0.05, 0.022);

    // Kite shield plate
    const shieldShape = new THREE.Shape();
    shieldShape.moveTo(-0.18, 0.22);
    shieldShape.lineTo(0.18, 0.22);
    shieldShape.lineTo(0.16, -0.04);
    shieldShape.lineTo(0, -0.27);
    shieldShape.lineTo(-0.16, -0.04);
    shieldShape.closePath();

    const plateGeo = new THREE.ExtrudeGeometry(shieldShape, {
      depth: 0.022,
      bevelEnabled: true,
      bevelThickness: 0.008,
      bevelSize: 0.012,
      bevelSegments: 2,
    });
    const plate = new THREE.Mesh(plateGeo, m.darkIron);
    plate.position.set(0, 0.02, 0.042);
    plate.castShadow = true;
    plate.receiveShadow = true;
    group.add(plate);

    // Bronze trim rim + central Ki crest
    addPart(new THREE.BoxGeometry(0.36, 0.036, 0.032), m.bronze, 0, 0.23, 0.05);
    addPart(new THREE.CylinderGeometry(0.06, 0.06, 0.026, 6), m.bronze, 0, 0.03, 0.068).rotation.x =
      Math.PI * 0.5;
    addPart(new THREE.OctahedronGeometry(0.038, 0), m.kiCrystal, 0, 0.03, 0.085);
  } else if (kind === 'arcane_buckler') {
    addPart(new THREE.CylinderGeometry(0.013, 0.013, 0.12, 8), m.leather, 0, 0, 0);
    const disc = addPart(new THREE.CylinderGeometry(0.20, 0.20, 0.022, 8), m.darkBronze, 0, 0, 0.045);
    disc.rotation.x = Math.PI * 0.5;
    const rim = addPart(new THREE.TorusGeometry(0.195, 0.016, 8, 8), m.bronze, 0, 0, 0.056);
    rim.rotation.z = Math.PI / 8;
    addPart(new THREE.OctahedronGeometry(0.048, 0), m.soulCrystal, 0, 0, 0.066);
  } else if (kind === 'obsidian_tower') {
    addPart(new THREE.CylinderGeometry(0.015, 0.015, 0.15, 8), m.leather, 0, 0, 0);
    addPart(new THREE.BoxGeometry(0.06, 0.12, 0.05), m.darkBronze, 0, 0, 0.025);
    addPart(new THREE.BoxGeometry(0.40, 0.64, 0.032), m.darkIron, 0, 0.02, 0.052);
    addPart(new THREE.BoxGeometry(0.42, 0.045, 0.042), m.bronze, 0, 0.33, 0.056);
    addPart(new THREE.BoxGeometry(0.42, 0.045, 0.042), m.bronze, 0, -0.29, 0.056);
    addPart(new THREE.BoxGeometry(0.055, 0.56, 0.044), m.bronze, 0, 0.02, 0.062);
    addPart(new THREE.OctahedronGeometry(0.052, 0), m.crimson, 0, 0.06, 0.085);
  } else if (kind === 'offhand_dagger') {
    // Orient dagger upward along +Y (which maps to thumb/+Z in LeftHandNode)
    addPart(new THREE.CylinderGeometry(0.013, 0.015, 0.13, 8), m.leather, 0, 0, 0);
    addPart(new THREE.BoxGeometry(0.09, 0.018, 0.03), m.bronze, 0, 0.07, 0);
    const blade = makeBladeMesh(0.30, 0.042, 0.01, m.steel);
    blade.position.set(0, 0.08, 0);
    group.add(blade);
    addPart(new THREE.OctahedronGeometry(0.016, 0), m.soulCrystal, 0, -0.075, 0);
  } else if (kind === 'offhand_grimoire') {
    addPart(new THREE.BoxGeometry(0.05, 0.22, 0.17), m.soulCrystal, 0, 0.02, 0.035);
    addPart(new THREE.BoxGeometry(0.038, 0.20, 0.15), m.parchment, 0.005, 0.02, 0.035);
    addPart(new THREE.BoxGeometry(0.056, 0.05, 0.05), m.bronze, 0, 0.02, 0.09);
    addPart(new THREE.OctahedronGeometry(0.025, 0), m.kiCrystal, 0, 0.02, 0.115);
  }

  return {
    group,
    dispose: trackCleanup(group),
  };
}
