import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { ALL_CONTAINER_IDS, getBodyContainer } from '../../../data/containers.ts';
import {
  getDefaultShieldForWeapon,
  POSE_DISPLAY_OPTIONS,
  SHIELD_DISPLAY_OPTIONS,
  WEAPON_DISPLAY_OPTIONS,
  type DollPoseId,
  type DollShieldKind,
} from '../../../domain/DollRigLogic.ts';
import type { DollWeaponKind } from '../../../domain/types.ts';
import { autoRigLoadedScene } from '../../../engine/DollAutoRigger.ts';
import { DollRig3D } from '../../../engine/DollRig3D.ts';
import { PALETTE, hexToNumber } from '../../../gfx/Palette.ts';
import { PxButton } from '../PxButton.tsx';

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

export const Rig3DStudioTab: React.FC = () => {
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

  const [pose, setPose] = useState<DollPoseId>('idle');
  const [weapon, setWeapon] = useState<DollWeaponKind | 'none'>('sword_shield');
  const [shield, setShield] = useState<DollShieldKind>('paladin_shield');
  const [containerId, setContainerId] = useState<string>('cuerpo_paladin');
  const [showSkeleton, setShowSkeleton] = useState<boolean>(false);
  const [focus, setFocus] = useState<CameraFocusPreset>('full');
  const [webglError, setWebglError] = useState<string>('');
  const [customModelName, setCustomModelName] = useState<string>('');
  const [autoRiggingStatus, setAutoRiggingStatus] = useState<string>('');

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

  const loadedModelSceneRef = useRef<THREE.Object3D | null>(null);
  const loadedTextureRef = useRef<THREE.Texture | null>(null);
  const [customTextureName, setCustomTextureName] = useState<string>('');

  const applyRigAndTexture = (sceneObj: THREE.Object3D, textureObj?: THREE.Texture | null, modelName?: string) => {
    try {
      setAutoRiggingStatus('Aplicando rig anatómico automático y texturizado...');
      const newRig = autoRigLoadedScene(sceneObj, textureObj ?? undefined);
      const scene = sceneRef.current;
      if (scene && rigRef.current) {
        scene.remove(rigRef.current.group);
        rigRef.current.dispose();
        scene.add(newRig.group);
        rigRef.current = newRig;
        newRig.setRightHandWeapon(weapon);
        newRig.setLeftHandShield(shield);
        newRig.setPose(pose);
        newRig.setSkeletonVisible(showSkeleton);
      }
      setAutoRiggingStatus(
        `¡Modelo "${modelName || customModelName || '3D'}" rigiado y texturizado con éxito (${textureObj ? 'con textura aplicada' : 'sin textura'})!`
      );
    } catch (err) {
      setAutoRiggingStatus(
        `Error al procesar modelo/textura: ${err instanceof Error ? err.message : 'Desconocido'}`
      );
    }
  };

  const handleModelUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    const modelFile = files[0];
    setCustomModelName(modelFile.name);
    setAutoRiggingStatus('Cargando archivo 3D...');

    try {
      const blobUrl = URL.createObjectURL(modelFile);
      const loader = new GLTFLoader();
      const gltf = await new Promise<any>((resolve, reject) => {
        loader.load(blobUrl, resolve, undefined, reject);
      });
      loadedModelSceneRef.current = gltf.scene;
      applyRigAndTexture(gltf.scene, loadedTextureRef.current, modelFile.name);
    } catch (err) {
      setAutoRiggingStatus(
        `Error al cargar modelo 3D: ${err instanceof Error ? err.message : 'Desconocido'}`
      );
    }
  };

  const handleTextureUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    const textureFile = files[0];
    setCustomTextureName(textureFile.name);
    setAutoRiggingStatus('Cargando textura...');

    try {
      const texUrl = URL.createObjectURL(textureFile);
      const loader = new THREE.TextureLoader();
      const texture = await new Promise<THREE.Texture>((resolve, reject) => {
        loader.load(
          texUrl,
          (tex) => {
            tex.colorSpace = THREE.SRGBColorSpace;
            tex.wrapS = THREE.RepeatWrapping;
            tex.wrapT = THREE.RepeatWrapping;
            resolve(tex);
          },
          undefined,
          reject
        );
      });
      loadedTextureRef.current = texture;

      if (loadedModelSceneRef.current) {
        applyRigAndTexture(loadedModelSceneRef.current, texture, customModelName);
      } else {
        setAutoRiggingStatus(`Textura "${textureFile.name}" cargada. Ahora carga un modelo 3D (.glb) para aplicarla.`);
      }
    } catch (err) {
      setAutoRiggingStatus(
        `Error al cargar textura: ${err instanceof Error ? err.message : 'Desconocido'}`
      );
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

        rig.update(dt);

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
        renderer.render(scene, camera);
        afterDraw(tick);
      };

      rafId = window.requestAnimationFrame(tick);

      return () => {
        disposed = true;
        window.cancelAnimationFrame(rafId);
        resizeObserver.disconnect();
        controls.removeEventListener('start', cancelFocusTransition);
        controls.dispose();
        rig.dispose();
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

  return (
    <div className="flex-1 min-h-0 flex flex-col lg:grid lg:grid-cols-[1.45fr_1fr] gap-2.5 overflow-hidden">
      {/* Left: Unobstructed 3D Viewport + Camera Focus Bar + Custom Model Uploader */}
      <div className="flex flex-col gap-2 min-h-[260px] lg:min-h-0">
        <div
          ref={mountRef}
          data-testid="rig3d-canvas-stage"
          data-pose={pose}
          data-weapon={weapon}
          data-shield={shield}
          data-skeleton={showSkeleton ? 'on' : 'off'}
          className="relative flex-1 min-h-[240px] sm:min-h-[320px] bg-abyss-ink border-2 border-ash-purple overflow-hidden"
        />

        {webglError && (
          <div className="bg-crypt-ink border border-rift-crimson px-3 py-2 text-xs text-porcelain">
            {webglError}
          </div>
        )}

        {/* Custom 3D Model & Texture Uploader Bar */}
        <div className="bg-crypt-ink border border-ash-purple p-2.5 flex flex-col gap-2 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-col gap-0.5">
              <span className="text-xs font-bold text-pale-gold">
                {customModelName ? `Modelo: ${customModelName}` : 'Cargar Modelo 3D (.glb / .gltf / .obj)'}
              </span>
              <span className="text-[10px] text-bone-gray">
                {customTextureName ? `Textura: ${customTextureName}` : 'Cargar Textura (.png / .jpg / .webp)'}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <label className="cursor-pointer bg-smoked-wood hover:bg-dark-oak border border-cold-stone text-porcelain text-xs font-bold px-2.5 py-1.5 transition-colors inline-flex items-center gap-1">
                <span>📦 Modelo</span>
                <input
                  type="file"
                  accept=".glb,.gltf,.obj"
                  onChange={handleModelUpload}
                  className="hidden"
                />
              </label>
              <label className="cursor-pointer bg-smoked-wood hover:bg-dark-oak border border-cold-stone text-porcelain text-xs font-bold px-2.5 py-1.5 transition-colors inline-flex items-center gap-1">
                <span>🎨 Textura</span>
                <input
                  type="file"
                  accept=".png,.jpg,.jpeg,.webp"
                  onChange={handleTextureUpload}
                  className="hidden"
                />
              </label>
            </div>
          </div>
          {autoRiggingStatus && (
            <div className="text-[11px] text-ki-cyan font-mono bg-smoked-wood/70 border border-ash-purple px-2 py-1 truncate">
              {autoRiggingStatus}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-1.5 bg-crypt-ink border border-ash-purple px-2 py-1.5 shrink-0">
          <div className="flex flex-wrap items-center gap-1">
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
                size="sm"
                variant={focus === item.id ? 'primary' : 'ghost'}
                showSelector={false}
                onClick={() => applyCameraFocus(item.id)}
              >
                {item.label}
              </PxButton>
            ))}
          </div>

          <PxButton
            size="sm"
            variant={showSkeleton ? 'success' : 'secondary'}
            showSelector={false}
            aria-pressed={showSkeleton}
            onClick={() => setShowSkeleton((prev) => !prev)}
          >
            {showSkeleton ? 'Ocultar Huesos y Nodos' : 'Ver Huesos y Nodos'}
          </PxButton>
        </div>
      </div>

      {/* Right: Rig Pose, Hand Socket Equipment & Container Controls */}
      <div className="min-h-0 overflow-y-auto touch-scroll pr-0.5 flex flex-col gap-1.5">
        {/* Pose Selector */}
        <section className="bg-crypt-ink border border-ash-purple p-1.5 space-y-1">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-[11px] font-extrabold uppercase tracking-wider text-resonant-gold">
              Pose del Esqueleto (20 huesos)
            </h3>
            <span className="text-[10px] text-bone-gray">Rest = Bind</span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-1">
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
        </section>

        {/* Right Hand Socket Node (Weapon) */}
        <section className="bg-crypt-ink border border-ash-purple p-1.5 space-y-1">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-[11px] font-extrabold uppercase tracking-wider text-ki-cyan">
              Mano Derecha · rightHandNode
            </h3>
            <span className="text-[10px] text-bone-gray">Hueso hand_R</span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-1">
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
        </section>

        {/* Left Hand Socket Node (Shield / Off-Hand) */}
        <section className="bg-crypt-ink border border-ash-purple p-1.5 space-y-1">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-[11px] font-extrabold uppercase tracking-wider text-pale-gold">
              Mano Izquierda · leftHandNode
            </h3>
            <span className="text-[10px] text-bone-gray">Hueso hand_L</span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-1">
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
        </section>

        {/* Body Container Finish */}
        <section className="bg-crypt-ink border border-ash-purple p-1.5 space-y-1">
          <h3 className="text-[11px] font-extrabold uppercase tracking-wider text-porcelain">
            Acabado del Cuerpo Contenedor
          </h3>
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
        </section>
      </div>
    </div>
  );
};
