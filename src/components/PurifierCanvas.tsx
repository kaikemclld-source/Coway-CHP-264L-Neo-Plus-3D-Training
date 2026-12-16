import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  EXPLORE_STEPS,
  FILTERS_DATA,
  TRAY_ORDER,
  WATER_FLOW_STEPS,
} from '../data/trainingContent';
import {
  createBrushedPanelTexture,
  createGrateTexture,
  createWhiteFilterLabelTexture,
} from '../three/textures';
import type {
  FilterId,
  FilterSlot,
  KnobMode,
  SceneControlRefs,
  ToastMessage,
  TrainingStateMirror,
} from '../types';

interface PurifierCanvasProps {
  sceneRefs: React.MutableRefObject<SceneControlRefs>;
  stateRef: React.MutableRefObject<TrainingStateMirror>;
  trayLabelRefs: React.MutableRefObject<Partial<Record<FilterId, HTMLButtonElement | null>>>;
  drainPinRef: React.MutableRefObject<HTMLButtonElement | null>;
  pickFilterRef: React.MutableRefObject<(filterId: FilterId) => void>;
  drainCallbackRef: React.MutableRefObject<() => void>;
  toastCallbackRef: React.MutableRefObject<(text: string, type?: ToastMessage['type']) => void>;
  onToggleHotSwitch: () => void;
  onToggleColdSwitch: () => void;
  onToggleKnobMode: () => void;
}

class HelixCurve extends THREE.Curve<THREE.Vector3> {
  constructor() {
    super();
  }

  getPoint(t: number): THREE.Vector3 {
    const turns = 5;
    const angle = t * Math.PI * 2 * turns;
    const radius = 0.102;
    return new THREE.Vector3(
      Math.cos(angle) * radius,
      (t - 0.5) * 0.25,
      Math.sin(angle) * radius
    );
  }
}

function detectSoftwareWebGL(): boolean {
  try {
    const probeCanvas = document.createElement('canvas');
    const gl = probeCanvas.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

export function PurifierCanvas({
  sceneRefs,
  stateRef,
  trayLabelRefs,
  drainPinRef,
  pickFilterRef,
  drainCallbackRef,
  toastCallbackRef,
  onToggleHotSwitch,
  onToggleColdSwitch,
  onToggleKnobMode,
}: PurifierCanvasProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);

  const hotToggleRef = useRef(onToggleHotSwitch);
  hotToggleRef.current = onToggleHotSwitch;
  const coldToggleRef = useRef(onToggleColdSwitch);
  coldToggleRef.current = onToggleColdSwitch;
  const knobToggleRef = useRef(onToggleKnobMode);
  knobToggleRef.current = onToggleKnobMode;

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();

    // WebGL Renderer (Capped DPR <= 2 on GPU, 1 on software WebGL)
    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      alpha: false,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(
      isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2)
    );
    renderer.setSize(container.clientWidth, container.clientHeight, false);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.touchAction = 'none';
    renderer.domElement.setAttribute('data-testid', 'purifier-webgl-canvas');
    container.appendChild(renderer.domElement);

    const maxAniso = renderer.capabilities.getMaxAnisotropy();

    // Clean Studio Scene + PBR RoomEnvironment
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#eef2f6');
    scene.fog = new THREE.Fog('#eef2f6', 7.5, 16);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envRT = pmrem.fromScene(roomEnv, 0.04);
    scene.environment = envRT.texture;
    roomEnv.dispose();

    // Camera & OrbitControls
    const initialAspect =
      container.clientWidth / Math.max(1, container.clientHeight);
    sceneRefs.current.isPortrait = initialAspect < 0.85;

    const camera = new THREE.PerspectiveCamera(38, initialAspect, 0.1, 30);
    if (sceneRefs.current.isPortrait) {
      camera.position.set(0.39, 0.49, 2.66);
      sceneRefs.current.targetCamPos.set(0.39, 0.49, 2.66);
    } else {
      camera.position.set(0.32, 0.46, 2.25);
      sceneRefs.current.targetCamPos.set(0.32, 0.46, 2.25);
    }

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.075;
    controls.minDistance = 1.05;
    controls.maxDistance = 4.9;
    controls.maxPolarAngle = Math.PI * 0.53;
    controls.touches = {
      ONE: THREE.TOUCH.ROTATE,
      TWO: THREE.TOUCH.DOLLY_PAN,
    };
    controls.target.set(0, 0.34, 0.34);

    const onControlStart = () => {
      sceneRefs.current.isFlying = false;
    };
    controls.addEventListener('start', onControlStart);

    sceneRefs.current.camera = camera;
    sceneRefs.current.controls = controls;

    // Track disposable textures explicitly
    const createdTextures: THREE.Texture[] = [];
    const trackTex = <T extends THREE.Texture>(tex: T): T => {
      createdTextures.push(tex);
      return tex;
    };

    // Studio Lighting (Key + Cool Rim + Soft Fill)
    const keyLight = new THREE.DirectionalLight(0xffffff, 1.38);
    keyLight.position.set(3.2, 5.2, 4.2);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.bias = -0.0005;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xdbeafe, 0.78);
    rimLight.position.set(-3.8, 3.0, -2.5);
    scene.add(rimLight);

    const fillLight = new THREE.DirectionalLight(0xffffff, 0.48);
    fillLight.position.set(-2.5, 1.5, 3.0);
    scene.add(fillLight);

    // Soft Studio Floor
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(6.5, 64),
      new THREE.MeshStandardMaterial({
        color: '#e2e8f0',
        roughness: 0.78,
        metalness: 0.04,
      })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.82;
    floor.receiveShadow = true;
    scene.add(floor);

    // ========================================================================
    // BUILD SLIM PHOTOREALISTIC COWAY CHP-264L (NEO PLUS) — ZERO Z-FIGHTING
    // ========================================================================
    const machineGroup = new THREE.Group();
    scene.add(machineGroup);

    // Shared PBR Materials
    const outerBodyMat = new THREE.MeshPhysicalMaterial({
      color: '#f6f8fa',
      roughness: 0.16,
      metalness: 0.02,
      clearcoat: 0.88,
      clearcoatRoughness: 0.12,
      transparent: true,
      opacity: 1.0,
    });
    const sideCoverMat = outerBodyMat.clone();
    const topLidMat = outerBodyMat.clone();

    const frontPanelMat = new THREE.MeshStandardMaterial({
      map: trackTex(createBrushedPanelTexture(maxAniso)),
      roughness: 0.25,
      metalness: 0.82,
      emissive: '#0284c7',
      emissiveIntensity: 0,
    });

    const chromeMat = new THREE.MeshStandardMaterial({
      color: '#e2e8f0',
      roughness: 0.14,
      metalness: 0.95,
    });

    const creamTankMat = new THREE.MeshPhysicalMaterial({
      color: '#f5efe6',
      roughness: 0.28,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      emissive: '#0284c7',
      emissiveIntensity: 0,
    });

    const stainlessMat = new THREE.MeshStandardMaterial({
      color: '#cbd5e1',
      roughness: 0.24,
      metalness: 0.88,
      emissive: '#ea580c',
      emissiveIntensity: 0,
    });

    // 1. Slim, Tall, Deep Main Chassis (RoundedBoxGeometry, Cleanly Separated Seams)
    const bodyShell = new THREE.Mesh(
      new RoundedBoxGeometry(0.82, 1.52, 1.06, 6, 0.068),
      outerBodyMat
    );
    bodyShell.position.set(0, -0.04, 0);
    bodyShell.castShadow = true;
    bodyShell.receiveShadow = true;
    bodyShell.renderOrder = 10;
    bodyShell.userData = { isXrayShell: true };
    machineGroup.add(bodyShell);

    // Side Ventilation Louvers (Right side, safely offset from chassis surface)
    const louverMat = new THREE.MeshStandardMaterial({
      color: '#cbd5e1',
      roughness: 0.45,
    });
    const louverGeo = new RoundedBoxGeometry(0.016, 0.014, 0.44, 2, 0.004);
    for (let i = 0; i < 6; i++) {
      const louver = new THREE.Mesh(louverGeo, louverMat);
      louver.position.set(0.419, 0.42 - i * 0.038, -0.06);
      louver.userData = { isXrayShell: true };
      machineGroup.add(louver);
    }

    // 2. Removable Left Service Cover (Non-overlapping seam: chassis left=-0.41, cover inner=-0.413)
    const sideCover = new THREE.Mesh(
      new RoundedBoxGeometry(0.032, 0.88, 0.7, 4, 0.012),
      sideCoverMat
    );
    sideCover.position.set(-0.429, -0.18, 0.04);
    sideCover.castShadow = true;
    sideCover.renderOrder = 11;
    sideCover.userData = { isXrayShell: true };
    machineGroup.add(sideCover);

    // 3. Removable Top Cover (Non-overlapping seam: chassis top=+0.72, lid bottom=+0.723)
    const topLid = new THREE.Mesh(
      new RoundedBoxGeometry(0.83, 0.058, 1.07, 5, 0.022),
      topLidMat
    );
    topLid.position.set(0, 0.752, 0);
    topLid.castShadow = true;
    topLid.renderOrder = 11;
    topLid.userData = { isXrayShell: true };
    machineGroup.add(topLid);

    // 4. Front Control Fascia + Recessed Dispensing Alcove
    const frontPanelGroup = new THREE.Group();
    frontPanelGroup.position.set(0, 0.43, 0.545);
    machineGroup.add(frontPanelGroup);

    const panelPlate = new THREE.Mesh(
      new RoundedBoxGeometry(0.66, 0.46, 0.038, 4, 0.014),
      frontPanelMat
    );
    panelPlate.castShadow = true;
    frontPanelGroup.add(panelPlate);

    // Sleek Recessed Dispensing Alcove Backing Plate below fascia
    const alcoveBack = new THREE.Mesh(
      new RoundedBoxGeometry(0.62, 0.82, 0.02, 3, 0.008),
      new THREE.MeshStandardMaterial({
        color: '#dde3ea',
        roughness: 0.4,
        metalness: 0.12,
      })
    );
    alcoveBack.position.set(0, -0.64, -0.004);
    frontPanelGroup.add(alcoveBack);

    // LED Indicator Buttons (Hot & Cold)
    const ledGeo = new THREE.CylinderGeometry(0.028, 0.028, 0.016, 24);
    const hotLedMat = new THREE.MeshStandardMaterial({
      color: '#475569',
      emissive: '#f97316',
      emissiveIntensity: 0,
      roughness: 0.2,
    });
    const hotLed = new THREE.Mesh(ledGeo, hotLedMat);
    hotLed.rotation.x = Math.PI / 2;
    hotLed.position.set(-0.18, 0.06, 0.022);
    hotLed.userData = { interactive: 'hotSwitch' };
    frontPanelGroup.add(hotLed);

    const coldLedMat = new THREE.MeshStandardMaterial({
      color: '#475569',
      emissive: '#06b6d4',
      emissiveIntensity: 0,
      roughness: 0.2,
    });
    const coldLed = new THREE.Mesh(ledGeo, coldLedMat);
    coldLed.rotation.x = Math.PI / 2;
    coldLed.position.set(0.18, 0.06, 0.022);
    coldLed.userData = { interactive: 'coldSwitch' };
    frontPanelGroup.add(coldLed);

    // Red-Accented Cylindrical PUSH Safety Button (Left)
    const pushBtnGroup = new THREE.Group();
    pushBtnGroup.position.set(-0.17, -0.11, 0.032);
    frontPanelGroup.add(pushBtnGroup);

    const pushRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.044, 0.007, 12, 32),
      new THREE.MeshStandardMaterial({
        color: '#dc2626',
        roughness: 0.3,
        metalness: 0.4,
      })
    );
    pushBtnGroup.add(pushRing);

    const pushCap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.04, 0.042, 0.032, 28),
      chromeMat
    );
    pushCap.rotation.x = Math.PI / 2;
    pushCap.userData = { interactive: 'pushSafety' };
    pushBtnGroup.add(pushCap);

    // Metallic Rotary Selector Dial (Right: Water Drop vs Snowflake)
    const knobGroup = new THREE.Group();
    knobGroup.position.set(0.17, -0.11, 0.034);
    frontPanelGroup.add(knobGroup);

    const knobBase = new THREE.Mesh(
      new THREE.CylinderGeometry(0.048, 0.052, 0.034, 32),
      chromeMat
    );
    knobBase.rotation.x = Math.PI / 2;
    knobBase.userData = { interactive: 'rotaryKnob' };
    knobGroup.add(knobBase);

    const knobPointer = new THREE.Mesh(
      new THREE.BoxGeometry(0.011, 0.042, 0.042),
      new THREE.MeshStandardMaterial({ color: '#0284c7', roughness: 0.2 })
    );
    knobPointer.position.set(0, 0.02, 0.005);
    knobPointer.userData = { interactive: 'rotaryKnob' };
    knobGroup.add(knobPointer);

    // Translucent Polycarbonate Levers & Chrome Nozzles (Aligned on exact Z = 0.625 with Cup!)
    const leverMat = new THREE.MeshPhysicalMaterial({
      color: '#e2e8f0',
      roughness: 0.08,
      transmission: isSoftwareGl ? 0 : 0.65,
      transparent: true,
      opacity: isSoftwareGl ? 0.55 : 0.84,
    });
    const leverGeo = new RoundedBoxGeometry(0.13, 0.16, 0.022, 3, 0.006);
    const leftLever = new THREE.Mesh(leverGeo, leverMat);
    leftLever.position.set(-0.17, -0.34, 0.028);
    frontPanelGroup.add(leftLever);

    const rightLever = new THREE.Mesh(leverGeo, leverMat);
    rightLever.position.set(0.17, -0.34, 0.028);
    frontPanelGroup.add(rightLever);

    // Forward-extended Chrome Spout Housings + Nozzles (z local 0.08 -> world z 0.625)
    const spoutHousingGeo = new RoundedBoxGeometry(0.05, 0.04, 0.11, 3, 0.01);
    const leftSpoutH = new THREE.Mesh(spoutHousingGeo, outerBodyMat);
    leftSpoutH.position.set(-0.17, -0.22, 0.05);
    const rightSpoutH = new THREE.Mesh(spoutHousingGeo, outerBodyMat);
    rightSpoutH.position.set(0.17, -0.22, 0.05);
    frontPanelGroup.add(leftSpoutH, rightSpoutH);

    const nozzleGeo = new THREE.CylinderGeometry(0.015, 0.012, 0.055, 16);
    const leftNozzle = new THREE.Mesh(nozzleGeo, chromeMat);
    leftNozzle.position.set(-0.17, -0.255, 0.08);
    const rightNozzle = new THREE.Mesh(nozzleGeo, chromeMat);
    rightNozzle.position.set(0.17, -0.255, 0.08);
    frontPanelGroup.add(leftNozzle, rightNozzle);

    // 5. Protruding Front Drip Tray with Stainless Slotted Grate (Non-overlapping)
    const dripTrayGroup = new THREE.Group();
    dripTrayGroup.position.set(0, -0.71, 0.66);
    machineGroup.add(dripTrayGroup);

    const trayBody = new THREE.Mesh(
      new RoundedBoxGeometry(0.72, 0.092, 0.3, 4, 0.02),
      outerBodyMat
    );
    trayBody.castShadow = true;
    dripTrayGroup.add(trayBody);

    const trayGrate = new THREE.Mesh(
      new THREE.BoxGeometry(0.64, 0.008, 0.24),
      new THREE.MeshStandardMaterial({
        map: trackTex(createGrateTexture(maxAniso)),
        roughness: 0.25,
        metalness: 0.88,
      })
    );
    trayGrate.position.y = 0.051; // Cleanly above trayBody top (0.046)
    dripTrayGroup.add(trayGrate);

    // 6. 3D Glass Cup + Water Stream + Steam/Mist (Exact Z = 0.625 Alignment with Nozzles!)
    const cupGroup = new THREE.Group();
    cupGroup.position.set(0.17, -0.52, 0.625);
    machineGroup.add(cupGroup);

    const cupLathePoints = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.068, 0.0),
      new THREE.Vector2(0.084, 0.24),
      new THREE.Vector2(0.078, 0.24),
      new THREE.Vector2(0.064, 0.012),
      new THREE.Vector2(0.0, 0.012),
    ];
    const glassCup = new THREE.Mesh(
      new THREE.LatheGeometry(cupLathePoints, 32),
      new THREE.MeshPhysicalMaterial({
        color: '#ffffff',
        roughness: 0.06,
        transmission: isSoftwareGl ? 0 : 0.88,
        transparent: true,
        opacity: isSoftwareGl ? 0.36 : 0.48,
        ior: 1.48,
        depthWrite: false,
      })
    );
    glassCup.position.y = -0.14;
    glassCup.renderOrder = 9;
    cupGroup.add(glassCup);

    const cupWaterMat = new THREE.MeshPhysicalMaterial({
      color: '#38bdf8',
      roughness: 0.1,
      transparent: true,
      opacity: 0.78,
    });
    const cupWater = new THREE.Mesh(
      new THREE.CylinderGeometry(0.074, 0.062, 0.21, 24),
      cupWaterMat
    );
    cupWater.position.y = -0.13;
    cupWater.scale.y = 0.001;
    cupWater.renderOrder = 8;
    cupGroup.add(cupWater);

    // Water Stream pours straight from Nozzle (y = 0.15, z = 0.625) into Glass Cup (y = -0.60, z = 0.625)
    const streamMat = new THREE.MeshPhysicalMaterial({
      color: '#7dd3fc',
      roughness: 0.06,
      transparent: true,
      opacity: 0.86,
    });
    const waterStream = new THREE.Mesh(
      new THREE.CylinderGeometry(0.009, 0.011, 0.72, 12),
      streamMat
    );
    waterStream.position.set(0.17, -0.21, 0.625);
    waterStream.visible = false;
    waterStream.renderOrder = 7;
    machineGroup.add(waterStream);

    const steamGroup = new THREE.Group();
    const steamMeshes: THREE.Mesh[] = [];
    const steamMat = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    for (let i = 0; i < 10; i++) {
      const p = new THREE.Mesh(
        new THREE.SphereGeometry(0.018 + (i % 3) * 0.006, 10, 10),
        steamMat
      );
      p.position.set(
        ((i % 5) - 2) * 0.02,
        (i / 10) * 0.22,
        ((i % 3) - 1) * 0.02
      );
      steamGroup.add(p);
      steamMeshes.push(p);
    }
    steamGroup.visible = false;
    cupGroup.add(steamGroup);

    // ========================================================================
    // INTERNAL ASSEMBLIES (Clean Transparency RenderOrder 1..6)
    // ========================================================================
    const internalGroup = new THREE.Group();
    machineGroup.add(internalGroup);

    // A. Top Inner Cover + Orange Silicone Sealing Gasket + Antibacterial Cartridge
    const innerCoverGroup = new THREE.Group();
    innerCoverGroup.position.set(0, 0.68, -0.02);
    internalGroup.add(innerCoverGroup);

    const innerCoverPlate = new THREE.Mesh(
      new RoundedBoxGeometry(0.66, 0.032, 0.78, 3, 0.01),
      creamTankMat
    );
    innerCoverPlate.renderOrder = 5;
    innerCoverGroup.add(innerCoverPlate);

    const gasketMat = new THREE.MeshStandardMaterial({
      color: '#f97316',
      roughness: 0.38,
    });
    const gasket = new THREE.Mesh(
      new THREE.TorusGeometry(0.29, 0.011, 10, 40),
      gasketMat
    );
    gasket.rotation.x = Math.PI / 2;
    gasket.scale.set(1.02, 1.24, 1);
    gasket.position.y = -0.016;
    innerCoverGroup.add(gasket);

    const antiBacGroup = new THREE.Group();
    antiBacGroup.position.set(0, -0.14, 0);
    innerCoverGroup.add(antiBacGroup);
    const antiBacCore = new THREE.Mesh(
      new THREE.CylinderGeometry(0.038, 0.038, 0.21, 20),
      new THREE.MeshStandardMaterial({ color: '#f1f5f9', roughness: 0.3 })
    );
    antiBacGroup.add(antiBacCore);
    const ribGeo = new THREE.TorusGeometry(0.041, 0.005, 8, 20);
    for (let r = 0; r < 6; r++) {
      const rib = new THREE.Mesh(ribGeo, gasketMat);
      rib.rotation.x = Math.PI / 2;
      rib.position.y = -0.08 + r * 0.032;
      antiBacGroup.add(rib);
    }

    // B. Ambient Water Tank + Animated Water Mesh
    const ambientTank = new THREE.Mesh(
      new RoundedBoxGeometry(0.62, 0.32, 0.74, 4, 0.02),
      creamTankMat
    );
    ambientTank.position.set(0, 0.5, -0.02);
    ambientTank.renderOrder = 4;
    internalGroup.add(ambientTank);

    const ambientWaterMat = new THREE.MeshPhysicalMaterial({
      color: '#38bdf8',
      roughness: 0.12,
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
    });
    const ambientWaterMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.56, 0.26, 0.68),
      ambientWaterMat
    );
    ambientWaterMesh.position.set(0, 0.44, -0.02);
    ambientWaterMesh.renderOrder = 2;
    internalGroup.add(ambientWaterMesh);

    // 3 Water Level Sensors (Bottom White, Middle Purple, Top Light-Grey)
    const sensorBodyGeo = new THREE.BoxGeometry(0.04, 0.03, 0.11);
    const sensorHaloGeo = new THREE.SphereGeometry(0.046, 16, 16);
    const makeSensor = (yPos: number, baseColor: string, label: string) => {
      const grp = new THREE.Group();
      grp.position.set(0.06, yPos, 0.24);
      const body = new THREE.Mesh(
        sensorBodyGeo,
        new THREE.MeshStandardMaterial({ color: baseColor, roughness: 0.3 })
      );
      body.userData = { interactive: 'sensor', sensorLabel: label };
      const haloMat = new THREE.MeshBasicMaterial({
        color: baseColor,
        transparent: true,
        opacity: 0.2,
        depthWrite: false,
      });
      const halo = new THREE.Mesh(sensorHaloGeo, haloMat);
      halo.renderOrder = 3;
      grp.add(body, halo);
      internalGroup.add(grp);
      return { grp, haloMat };
    };
    const sensorLow = makeSensor(
      0.41,
      '#f8fafc',
      'เซ็นเซอร์สีขาว (ล่าง): อนุญาตให้ระบบน้ำร้อน-เย็นทำงาน'
    );
    const sensorFull = makeSensor(
      0.52,
      '#a855f7',
      'เซ็นเซอร์สีม่วง (กลาง): ระดับน้ำเต็มพร้อมใช้งาน'
    );
    const sensorOverflow = makeSensor(
      0.62,
      '#94a3b8',
      'เซ็นเซอร์สีเทา (บนสุด): ตัดน้ำทันทีเพื่อป้องกันน้ำล้น'
    );

    // C. Cold Tank + Helical Cooling Coil
    const coilMat = new THREE.MeshStandardMaterial({
      color: '#cbd5e1',
      roughness: 0.18,
      metalness: 0.92,
      emissive: '#0284c7',
      emissiveIntensity: 0.12,
    });
    const coolingCoil = new THREE.Mesh(
      new THREE.TubeGeometry(new HelixCurve(), 96, 0.013, 12, false),
      coilMat
    );
    coolingCoil.position.set(0.14, 0.21, 0.06);
    internalGroup.add(coolingCoil);

    const coldWaterMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.126, 0.126, 0.27, 24),
      new THREE.MeshPhysicalMaterial({
        color: '#0ea5e9',
        roughness: 0.1,
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
      })
    );
    coldWaterMesh.position.set(0.14, 0.21, 0.06);
    coldWaterMesh.renderOrder = 2;
    internalGroup.add(coldWaterMesh);

    // D. Brushed Stainless Steel Hot Water Tank + Heating Coil
    const hotTankGroup = new THREE.Group();
    hotTankGroup.position.set(-0.06, 0.19, -0.31);
    internalGroup.add(hotTankGroup);

    const hotTankBody = new THREE.Mesh(
      new RoundedBoxGeometry(0.36, 0.25, 0.21, 4, 0.02),
      stainlessMat
    );
    hotTankGroup.add(hotTankBody);

    const hotGlowMat = new THREE.MeshStandardMaterial({
      color: '#f97316',
      emissive: '#ea580c',
      emissiveIntensity: 0.2,
      transparent: true,
      opacity: 0.85,
    });
    const hotCoilBase = new THREE.Mesh(
      new THREE.BoxGeometry(0.3, 0.042, 0.17),
      hotGlowMat
    );
    hotCoilBase.position.y = -0.09;
    hotTankGroup.add(hotCoilBase);

    // E. 3 Realistic White 3D Filter Cartridges (NO COLOR CODING!) + 3D Presentation Tray
    const slotPositions: Record<FilterSlot, THREE.Vector3> = {
      1: new THREE.Vector3(-0.23, -0.24, 0.24),
      2: new THREE.Vector3(-0.23, -0.24, 0.04),
      3: new THREE.Vector3(-0.23, -0.24, -0.16),
    };

    const trayGroup = new THREE.Group();
    trayGroup.position.set(-1.14, -0.78, 0.04);
    trayGroup.visible = false;
    scene.add(trayGroup);

    const trayBase = new THREE.Mesh(
      new RoundedBoxGeometry(0.34, 0.05, 0.88, 4, 0.015),
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        roughness: 0.28,
        metalness: 0.06,
      })
    );
    trayBase.castShadow = true;
    trayBase.receiveShadow = true;
    trayGroup.add(trayBase);

    const trayFilterPositions: Record<FilterId, THREE.Vector3> = {
      neo: new THREE.Vector3(),
      ro: new THREE.Vector3(),
      plus: new THREE.Vector3(),
    };
    TRAY_ORDER.forEach((fid, idx) => {
      trayFilterPositions[fid] = new THREE.Vector3(
        -1.14,
        -0.49,
        0.26 - idx * 0.22
      );
    });

    const filterObjects = {} as Record<
      FilterId,
      { group: THREE.Group; mat: THREE.MeshPhysicalMaterial }
    >;
    const filterLatheProfile = [
      new THREE.Vector2(0.0, -0.25),
      new THREE.Vector2(0.068, -0.25),
      new THREE.Vector2(0.072, -0.23),
      new THREE.Vector2(0.072, 0.21),
      new THREE.Vector2(0.058, 0.235),
      new THREE.Vector2(0.058, 0.265),
      new THREE.Vector2(0.036, 0.275),
      new THREE.Vector2(0.036, 0.295),
      new THREE.Vector2(0.0, 0.295),
    ];
    const filterBodyGeo = new THREE.LatheGeometry(filterLatheProfile, 36);
    const bayonetRibGeo = new THREE.CylinderGeometry(0.062, 0.062, 0.014, 24);
    const bayonetRibMat = new THREE.MeshStandardMaterial({
      color: '#e2e8f0',
      roughness: 0.3,
    });

    FILTERS_DATA.forEach((fData) => {
      const fGrp = new THREE.Group();
      const fTex = trackTex(
        createWhiteFilterLabelTexture(fData.name, fData.shortDesc, maxAniso)
      );
      const fMat = new THREE.MeshPhysicalMaterial({
        map: fTex,
        color: '#ffffff',
        roughness: 0.34,
        clearcoat: 0.25,
        emissive: '#0284c7',
        emissiveIntensity: 0,
      });
      const mesh = new THREE.Mesh(filterBodyGeo, fMat);
      mesh.castShadow = true;
      mesh.userData = { interactive: 'filter3D', filterId: fData.id };
      fGrp.add(mesh);

      const rib = new THREE.Mesh(bayonetRibGeo, bayonetRibMat);
      rib.position.y = 0.245;
      rib.userData = { interactive: 'filter3D', filterId: fData.id };
      fGrp.add(rib);

      // Orient crisp black text label directly toward left-front viewer
      fGrp.rotation.y = -Math.PI * 0.35;
      fGrp.position.copy(slotPositions[fData.slot]);
      machineGroup.add(fGrp);
      filterObjects[fData.id] = { group: fGrp, mat: fMat };
    });

    // Glowing Target Bracket for Active Slot in Stage 2
    const targetBracket = new THREE.Mesh(
      new THREE.CylinderGeometry(0.078, 0.078, 0.54, 24, 1, true),
      new THREE.MeshBasicMaterial({
        color: '#0284c7',
        wireframe: true,
        transparent: true,
        opacity: 0.58,
      })
    );
    targetBracket.visible = false;
    machineGroup.add(targetBracket);

    // F. Solenoid Control Valves & Water Pipes
    const valveMat = new THREE.MeshStandardMaterial({
      color: '#1e293b',
      roughness: 0.35,
      metalness: 0.5,
    });
    const valveGeo = new THREE.CylinderGeometry(0.036, 0.036, 0.082, 16);
    const valve1 = new THREE.Mesh(valveGeo, valveMat);
    valve1.position.set(-0.02, 0.02, 0.27);
    const valve2 = new THREE.Mesh(valveGeo, valveMat);
    valve2.position.set(0.08, 0.02, 0.27);
    internalGroup.add(valve1, valve2);

    const pipeCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.4, -0.52, 0.24),
      new THREE.Vector3(-0.23, 0.06, 0.24),
      new THREE.Vector3(-0.02, 0.06, 0.27),
      new THREE.Vector3(-0.23, 0.06, 0.04),
      new THREE.Vector3(-0.23, 0.06, -0.16),
      new THREE.Vector3(0.0, 0.52, 0.04),
      new THREE.Vector3(0.14, 0.22, 0.06),
      new THREE.Vector3(-0.06, 0.19, -0.31),
    ]);
    const pipeMesh = new THREE.Mesh(
      new THREE.TubeGeometry(pipeCurve, 96, 0.011, 10, false),
      new THREE.MeshStandardMaterial({
        color: '#7dd3fc',
        roughness: 0.25,
        transparent: true,
        opacity: 0.68,
      })
    );
    pipeMesh.renderOrder = 3;
    internalGroup.add(pipeMesh);

    // Luminous Water Flow Beads for Stage 3
    const flowBeads: Array<{ mesh: THREE.Mesh; offset: number }> = [];
    const beadGeo = new THREE.SphereGeometry(0.024, 12, 12);
    const beadMat = new THREE.MeshBasicMaterial({ color: '#0284c7' });
    for (let i = 0; i < 16; i++) {
      const b = new THREE.Mesh(beadGeo, beadMat);
      b.visible = false;
      b.renderOrder = 6;
      internalGroup.add(b);
      flowBeads.push({ mesh: b, offset: i / 16 });
    }

    // G. Red Drain Valve (ช่องระบายน้ำร้อนตกค้างสีแดง — Generous Tap Hitbox)
    const drainGroup = new THREE.Group();
    drainGroup.position.set(-0.425, -0.58, -0.22);
    machineGroup.add(drainGroup);

    const drainMat = new THREE.MeshStandardMaterial({
      color: '#dc2626',
      roughness: 0.25,
      emissive: '#ef4444',
      emissiveIntensity: 0.18,
    });
    const drainValve = new THREE.Mesh(
      new THREE.CylinderGeometry(0.044, 0.044, 0.058, 20),
      drainMat
    );
    drainValve.rotation.z = Math.PI / 2;
    drainValve.userData = { interactive: 'drainValve' };
    drainGroup.add(drainValve);

    const drainHandle = new THREE.Mesh(
      new THREE.BoxGeometry(0.024, 0.115, 0.024),
      drainMat
    );
    drainHandle.position.x = -0.032;
    drainHandle.userData = { interactive: 'drainValve' };
    drainGroup.add(drainHandle);

    // Pre-warm shaders on GPU
    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // ========================================================================
    // SMART RAYCASTER: X-RAY TRANSPARENCY PASSTHROUGH + DRAG VS. TAP (< 6px)
    // ========================================================================
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let hoveredFilterId: FilterId | null = null;
    let pointerDownXY: { x: number; y: number } | null = null;

    const updatePointer = (e: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    };

    // Resolves the first valid hit, ignoring transparent X-Ray outer shells so internal parts are never blocked
    const pickTopInteractive = (): THREE.Object3D | null => {
      const st = stateRef.current;
      const xrayActive =
        st.xrayOn || st.explodedOn || st.stage === 3 || st.stage === 5;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(machineGroup.children, true);

      for (const hit of hits) {
        const obj = hit.object;
        if (!obj.visible) continue;

        const meshMat = (obj as THREE.Mesh).material as
          | THREE.Material
          | undefined;

        // When X-Ray is ON, completely ignore outer transparent shells & transparent tank walls
        if (
          xrayActive &&
          (obj.userData?.isXrayShell || (meshMat && meshMat.opacity < 0.85))
        ) {
          continue;
        }

        if (obj.userData?.interactive) {
          return obj;
        }

        // If hit an opaque non-interactive mesh (e.g., solid body shell when X-Ray is OFF), stop ray
        if (!meshMat?.transparent || meshMat.opacity >= 0.9) {
          return null;
        }
      }
      return null;
    };

    const onPointerMove = (e: PointerEvent) => {
      if (stateRef.current.stage !== 2) {
        if (hoveredFilterId !== null) {
          hoveredFilterId = null;
          renderer.domElement.style.cursor = 'grab';
        }
        return;
      }
      updatePointer(e);
      const hitObj = pickTopInteractive();
      hoveredFilterId =
        hitObj?.userData?.interactive === 'filter3D'
          ? (hitObj.userData.filterId as FilterId)
          : null;
      renderer.domElement.style.cursor = hoveredFilterId ? 'pointer' : 'grab';
    };

    const onPointerDown = (e: PointerEvent) => {
      pointerDownXY = { x: e.clientX, y: e.clientY };
    };

    const onPointerUp = (e: PointerEvent) => {
      if (!pointerDownXY) return;
      const dist = Math.hypot(
        e.clientX - pointerDownXY.x,
        e.clientY - pointerDownXY.y
      );
      pointerDownXY = null;

      // STRICT DRAG VS. TAP CHECK: Ignore orbit drags (>= 6px movement)
      if (dist >= 6) return;

      updatePointer(e);
      const hitObj = pickTopInteractive();
      if (!hitObj) return;

      const tag = hitObj.userData.interactive as string;
      const st = stateRef.current;

      if (tag === 'filter3D' && st.stage === 2) {
        pickFilterRef.current(hitObj.userData.filterId as FilterId);
      } else if (tag === 'drainValve') {
        if (st.stage === 5 && st.stage5Step === 'quiz2') {
          drainCallbackRef.current();
        } else {
          toastCallbackRef.current(
            'วาล์วสีแดงด้านล่างซ้าย: ใช้สำหรับระบายน้ำร้อนตกค้างเท่านั้น',
            'info'
          );
        }
      } else if (tag === 'sensor' && st.stage === 5) {
        toastCallbackRef.current(
          String(hitObj.userData.sensorLabel || ''),
          'info'
        );
      } else if (tag === 'hotSwitch') {
        hotToggleRef.current();
      } else if (tag === 'coldSwitch') {
        coldToggleRef.current();
      } else if (tag === 'rotaryKnob') {
        knobToggleRef.current();
      } else if (tag === 'pushSafety') {
        toastCallbackRef.current(
          'ปุ่ม PUSH กันน้ำร้อนลวก: กดค้างที่ปุ่มสีส้มด้านล่างเพื่อกดน้ำร้อนได้เลย',
          'info'
        );
      }
    };

    const onContextLost = (e: Event) => {
      e.preventDefault();
    };

    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);

    // ========================================================================
    // LOCKED 60FPS ANIMATION LOOP (ZERO REACT setState CALLS!)
    // ========================================================================
    let frameId = 0;
    let disposed = false;
    const clock = new THREE.Clock();
    const tmpVec = new THREE.Vector3();
    const tmpTargetPos = new THREE.Vector3();
    const damp = THREE.MathUtils.damp;

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (typeof gl.fenceSync === 'function') {
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (disposed) {
            if (sync) gl.deleteSync(sync);
            return;
          }
          const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
          if (state === gl.UNSIGNALED) {
            frameId = window.setTimeout(poll, 5);
          } else {
            if (sync) gl.deleteSync(sync);
            frameId = window.setTimeout(cb, 80);
          }
        };
        frameId = window.setTimeout(poll, 5);
      } else {
        frameId = window.setTimeout(cb, 80);
      }
    };

    const animate = () => {
      if (disposed) return;

      const dt = Math.min(clock.getDelta(), isSoftwareGl ? 0.35 : 0.05);
      const elapsed = clock.getElapsedTime();
      const st = stateRef.current;

      // Frame-rate independent smooth ease-out camera glide
      if (sceneRefs.current.isFlying) {
        const alpha = 1 - Math.exp(-5.5 * dt);
        camera.position.lerp(sceneRefs.current.targetCamPos, alpha);
        controls.target.lerp(sceneRefs.current.targetLookAt, alpha);
        if (
          camera.position.distanceTo(sceneRefs.current.targetCamPos) < 0.015 &&
          controls.target.distanceTo(sceneRefs.current.targetLookAt) < 0.015
        ) {
          camera.position.copy(sceneRefs.current.targetCamPos);
          controls.target.copy(sceneRefs.current.targetLookAt);
          sceneRefs.current.isFlying = false;
        }
      }
      controls.update();

      // 1. X-Ray Shell Opacity (Auto-active whenever Exploded View is ON)
      const isXrayActive =
        st.xrayOn || st.explodedOn || st.stage === 3 || st.stage === 5;
      const targetOpacity = isXrayActive ? 0.14 : 1.0;
      outerBodyMat.opacity = damp(outerBodyMat.opacity, targetOpacity, 7.5, dt);
      outerBodyMat.depthWrite = outerBodyMat.opacity > 0.65;
      sideCoverMat.opacity = outerBodyMat.opacity;
      sideCoverMat.depthWrite = outerBodyMat.depthWrite;
      topLidMat.opacity = outerBodyMat.opacity;
      topLidMat.depthWrite = outerBodyMat.depthWrite;

      // 2. Smooth Exploded View & Automatic Cover Opening
      const exploreStepObj = EXPLORE_STEPS[st.exploreIdx];
      const isSideOpen =
        st.stage === 2 || (st.stage === 1 && exploreStepObj.autoSideOpen);
      const isTopOpen = st.stage === 1 && exploreStepObj.autoTopOpen;

      const targetSideX = st.explodedOn ? -1.14 : isSideOpen ? -0.94 : -0.429;
      const targetSideZ = isSideOpen && !st.explodedOn ? 0.3 : 0.04;
      sideCover.position.x = damp(sideCover.position.x, targetSideX, 7.5, dt);
      sideCover.position.z = damp(sideCover.position.z, targetSideZ, 7.5, dt);

      const targetTopY = st.explodedOn ? 1.32 : isTopOpen ? 1.18 : 0.752;
      topLid.position.y = damp(topLid.position.y, targetTopY, 7.5, dt);

      const targetInnerY = st.explodedOn ? 1.04 : isTopOpen ? 0.94 : 0.68;
      innerCoverGroup.position.y = damp(
        innerCoverGroup.position.y,
        targetInnerY,
        7.5,
        dt
      );

      const targetPanelZ = st.explodedOn ? 0.92 : 0.545;
      frontPanelGroup.position.z = damp(
        frontPanelGroup.position.z,
        targetPanelZ,
        7.5,
        dt
      );

      const targetTrayZ = st.explodedOn ? 1.04 : 0.66;
      dripTrayGroup.position.z = damp(
        dripTrayGroup.position.z,
        targetTrayZ,
        7.5,
        dt
      );

      // Stage 1 Single Active Component Subtle Highlight
      const pulse = 0.22 + Math.sin(elapsed * 4.5) * 0.12;
      frontPanelMat.emissiveIntensity =
        st.stage === 1 && exploreStepObj.id === 'panel' ? pulse : 0;
      creamTankMat.emissiveIntensity =
        st.stage === 1 && exploreStepObj.id === 'ambientTank' ? pulse : 0;
      stainlessMat.emissiveIntensity =
        st.stage === 1 && exploreStepObj.id === 'hotTank' ? pulse : 0;

      // 3. Stage 2: 3D White Filters on Tray -> Smooth Glide & Twist-Lock into Slot
      trayGroup.visible = st.stage === 2;
      targetBracket.visible = st.stage === 2 && !st.installedFilters[3];
      if (targetBracket.visible && slotPositions[st.activeSlot]) {
        targetBracket.position.copy(slotPositions[st.activeSlot]);
        targetBracket.rotation.y += dt * 1.15;
      }

      const canvasW = container.clientWidth;
      const canvasH = container.clientHeight;

      FILTERS_DATA.forEach((fData) => {
        const obj = filterObjects[fData.id];
        const isInstalled = Object.values(st.installedFilters).includes(
          fData.id
        );
        tmpTargetPos.copy(slotPositions[fData.slot]);

        if (st.stage === 2) {
          if (!isInstalled) {
            tmpTargetPos.copy(trayFilterPositions[fData.id]);
            if (hoveredFilterId === fData.id) tmpTargetPos.y += 0.055;
            if (st.wobbleFilterId === fData.id) {
              tmpTargetPos.x += Math.sin(elapsed * 44) * 0.032;
            }
          }
        } else if (st.explodedOn) {
          tmpTargetPos.x -= 0.45;
        }

        const fAlpha = 1 - Math.exp(-8.5 * dt);
        obj.group.position.lerp(tmpTargetPos, fAlpha);

        // Smooth 90-degree twist-lock rotation when snapped into slot
        const targetRotY =
          st.stage === 2 && isInstalled ? Math.PI * 0.15 : -Math.PI * 0.35;
        obj.group.rotation.y = damp(obj.group.rotation.y, targetRotY, 8.5, dt);

        obj.mat.emissiveIntensity =
          st.stage === 1 && exploreStepObj.id === 'filters'
            ? pulse
            : hoveredFilterId === fData.id
              ? 0.16
              : 0;

        // Direct DOM projection for 2D nameplate (ZERO React setState!)
        const labelEl = trayLabelRefs.current[fData.id];
        if (labelEl) {
          if (st.stage === 2 && !isInstalled) {
            tmpVec.copy(obj.group.position);
            tmpVec.y += 0.36;
            tmpVec.project(camera);
            if (tmpVec.z < 1) {
              const x = (tmpVec.x * 0.5 + 0.5) * canvasW;
              const y = (-tmpVec.y * 0.5 + 0.5) * canvasH;
              labelEl.style.transform = `translate3d(${x}px, ${y}px, 0) translate(-50%, -100%)`;
              labelEl.style.opacity = '1';
              labelEl.style.pointerEvents = 'auto';
            } else {
              labelEl.style.opacity = '0';
              labelEl.style.pointerEvents = 'none';
            }
          } else {
            labelEl.style.opacity = '0';
            labelEl.style.pointerEvents = 'none';
          }
        }
      });

      // 4. Stage 3: Dedicated Water Flow Beads
      const flowObj = WATER_FLOW_STEPS[st.flowStepIdx];
      flowBeads.forEach((b) => {
        b.mesh.visible = st.stage === 3;
        if (st.stage === 3) {
          const [tMin, tMax] = flowObj.tRange;
          const span = Math.max(0.05, tMax - tMin);
          const t = tMin + ((elapsed * 0.36 + b.offset) % 1) * span;
          pipeCurve.getPointAt(Math.min(1, Math.max(0, t)), b.mesh.position);
        }
      });

      // 5. Front Panel LEDs, Knob, PUSH Button & Levers
      hotLedMat.emissiveIntensity = st.hotSwitchOn ? 1.6 : 0;
      coldLedMat.emissiveIntensity = st.coldSwitchOn ? 1.6 : 0;
      coilMat.emissiveIntensity =
        st.coldSwitchOn ||
        (st.stage === 1 && exploreStepObj.id === 'coldTank') ||
        (st.stage === 3 && st.flowStepIdx >= 4)
          ? 0.72 + Math.sin(elapsed * 4) * 0.2
          : 0.12;
      hotGlowMat.emissiveIntensity =
        st.hotSwitchOn || (st.stage === 3 && st.flowStepIdx === 5)
          ? 1.3 + Math.sin(elapsed * 5) * 0.25
          : 0.15;

      const targetKnobRot =
        (st.knobMode as KnobMode) === 'cold' ? -Math.PI * 0.45 : 0;
      knobGroup.rotation.z = damp(knobGroup.rotation.z, targetKnobRot, 12, dt);

      const targetPushZ = st.pushSafetyHeld ? 0.018 : 0.032;
      pushBtnGroup.position.z = damp(
        pushBtnGroup.position.z,
        targetPushZ,
        16,
        dt
      );

      leftLever.rotation.x = damp(
        leftLever.rotation.x,
        st.dispensingType === 'hot' ? 0.26 : 0,
        14,
        dt
      );
      rightLever.rotation.x = damp(
        rightLever.rotation.x,
        st.dispensingType === 'ambient' || st.dispensingType === 'cold'
          ? 0.26
          : 0,
        14,
        dt
      );

      // 6. Stage 4: Glass Cup, Centered Pouring Water Stream & Steam
      cupGroup.visible = st.stage === 4;
      if (st.stage === 4) {
        const targetCupX =
          st.dispensingType === 'hot' || st.orderIdx === 2 ? -0.17 : 0.17;
        cupGroup.position.x = damp(cupGroup.position.x, targetCupX, 10, dt);

        const fillScale = Math.max(0.001, st.cupFill / 100);
        cupWater.scale.y = damp(cupWater.scale.y, fillScale, 12, dt);
        cupWater.position.y = -0.13 + (cupWater.scale.y * 0.21) / 2;

        waterStream.visible = Boolean(st.dispensingType);
        waterStream.position.x = st.dispensingType === 'hot' ? -0.17 : 0.17;
        if (st.dispensingType === 'hot') {
          streamMat.color.set('#fb923c');
          cupWaterMat.color.set('#fdba74');
        } else if (st.dispensingType === 'cold') {
          streamMat.color.set('#06b6d4');
          cupWaterMat.color.set('#38bdf8');
        } else {
          streamMat.color.set('#bae6fd');
          cupWaterMat.color.set('#7dd3fc');
        }

        steamGroup.visible =
          st.dispensingType === 'hot' || st.dispensingType === 'cold';
        if (steamGroup.visible) {
          steamMeshes.forEach((m, idx) => {
            m.position.y += dt * (st.dispensingType === 'hot' ? 0.28 : 0.12);
            if (m.position.y > 0.3) m.position.y = 0.04 + (idx % 3) * 0.03;
          });
        }
      } else {
        waterStream.visible = false;
      }

      // 7. Tank Water Levels & 3 Sensors Glow
      const ambLvl =
        st.stage === 5
          ? st.tankLevel / 100
          : st.stage === 3
            ? flowObj.ambientFill
            : 0.65;
      ambientWaterMesh.scale.y = damp(
        ambientWaterMesh.scale.y,
        Math.max(0.01, ambLvl),
        8.5,
        dt
      );
      ambientWaterMesh.position.y =
        0.36 + (ambientWaterMesh.scale.y * 0.26) / 2;

      const coldLvl = st.stage === 3 ? flowObj.coldFill : 0.85;
      coldWaterMesh.scale.y = damp(
        coldWaterMesh.scale.y,
        Math.max(0.01, coldLvl),
        8.5,
        dt
      );

      sensorLow.haloMat.opacity = ambLvl >= 0.25 ? 0.88 : 0.14;
      sensorFull.haloMat.opacity = ambLvl >= 0.7 ? 0.88 : 0.14;
      sensorOverflow.haloMat.opacity = ambLvl >= 0.92 ? 0.95 : 0.14;

      // Red Drain Valve Pulse & Direct DOM Cue Projection in Stage 5 Quiz 2 (ZERO React setState!)
      drainMat.emissiveIntensity =
        (st.stage === 5 && st.stage5Step === 'quiz2') ||
        (st.stage === 1 && exploreStepObj.id === 'sensorsAndDrain')
          ? 0.85 + Math.sin(elapsed * 6) * 0.45
          : 0.15;

      const drainEl = drainPinRef.current;
      if (drainEl) {
        if (st.stage === 5 && st.stage5Step === 'quiz2') {
          tmpVec.set(-0.425, -0.58, -0.22).project(camera);
          if (tmpVec.z < 1) {
            const x = (tmpVec.x * 0.5 + 0.5) * canvasW;
            const y = (-tmpVec.y * 0.5 + 0.5) * canvasH;
            drainEl.style.transform = `translate3d(${x}px, ${y}px, 0) translate(-50%, -50%)`;
            drainEl.style.opacity = '1';
            drainEl.style.pointerEvents = 'auto';
          } else {
            drainEl.style.opacity = '0';
            drainEl.style.pointerEvents = 'none';
          }
        } else {
          drainEl.style.opacity = '0';
          drainEl.style.pointerEvents = 'none';
        }
      }

      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(animate);
      } else {
        frameId = requestAnimationFrame(animate);
      }
    };

    animate();

    // Reliable ResizeObserver for Desktop, Orientation Changes & Mobile Dynamic Viewports
    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        if (width <= 0 || height <= 0) continue;
        const aspect = width / height;
        const nextPortrait = aspect < 0.85;
        if (nextPortrait !== sceneRefs.current.isPortrait) {
          const factor = nextPortrait ? 1.22 : 1 / 1.22;
          const offset = sceneRefs.current.targetCamPos
            .clone()
            .sub(sceneRefs.current.targetLookAt)
            .multiplyScalar(factor);
          sceneRefs.current.targetCamPos
            .copy(sceneRefs.current.targetLookAt)
            .add(offset);
          sceneRefs.current.isFlying = true;
          sceneRefs.current.isPortrait = nextPortrait;
        }
        camera.aspect = aspect;
        camera.updateProjectionMatrix();
        renderer.setPixelRatio(
          isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2)
        );
        renderer.setSize(width, height, false);
      }
    });
    resizeObserver.observe(container);

    // Thorough GPU Memory Cleanup on Unmount
    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      controls.removeEventListener('start', onControlStart);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener(
        'webglcontextlost',
        onContextLost
      );
      controls.dispose();

      // Dispose all geometries and materials in scene graph
      const disposedGeos = new Set<THREE.BufferGeometry>();
      const disposedMats = new Set<THREE.Material>();
      scene.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.geometry && !disposedGeos.has(mesh.geometry)) {
          mesh.geometry.dispose();
          disposedGeos.add(mesh.geometry);
        }
        if (mesh.material) {
          const mats = Array.isArray(mesh.material)
            ? mesh.material
            : [mesh.material];
          mats.forEach((m) => {
            if (!disposedMats.has(m)) {
              m.dispose();
              disposedMats.add(m);
            }
          });
        }
      });

      createdTextures.forEach((t) => t.dispose());
      envRT.dispose();
      pmrem.dispose();
      renderer.dispose();

      if (container.contains(renderer.domElement)) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [
    drainCallbackRef,
    drainPinRef,
    pickFilterRef,
    sceneRefs,
    stateRef,
    toastCallbackRef,
    trayLabelRefs,
  ]);

  return (
    <div
      ref={mountRef}
      data-testid="purifier-canvas-container"
      className="w-full h-full touch-none cursor-grab active:cursor-grabbing"
    />
  );
}
