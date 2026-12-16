import type * as THREE from 'three';
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

export type StageNumber = 1 | 2 | 3 | 4 | 5;

export type Vec3Tuple = [number, number, number];

export type FilterId = 'neo' | 'ro' | 'plus';
export type FilterSlot = 1 | 2 | 3;

export type KnobMode = 'ambient' | 'cold';
export type DispenseType = 'ambient' | 'cold' | 'hot';
export type Stage5Step = 'slider' | 'quiz1' | 'quiz2' | 'done';

export interface CompletedStages {
  1: boolean;
  2: boolean;
  3: boolean;
  4: boolean;
  5: boolean;
}

export interface InstalledFilters {
  1: FilterId | null;
  2: FilterId | null;
  3: FilterId | null;
}

export interface ToastMessage {
  text: string;
  type: 'info' | 'success' | 'error';
}

export interface ExploreStep {
  id:
    | 'panel'
    | 'sideCover'
    | 'filters'
    | 'topCover'
    | 'ambientTank'
    | 'coldTank'
    | 'hotTank'
    | 'sensorsAndDrain';
  step: number;
  title: string;
  desc: string;
  camPos: Vec3Tuple;
  target: Vec3Tuple;
  autoXray: boolean;
  autoSideOpen: boolean;
  autoTopOpen: boolean;
}

export interface FilterData {
  id: FilterId;
  slot: FilterSlot;
  name: string;
  shortDesc: string;
  hint: string;
}

export interface WaterFlowStep {
  step: number;
  shortLabel: string;
  title: string;
  desc: string;
  camPos: Vec3Tuple;
  target: Vec3Tuple;
  tRange: [number, number];
  ambientFill: number;
  coldFill: number;
  hotFill: number;
}

export interface DispenseOrder {
  id: DispenseType;
  title: string;
  steps: string[];
  accent: string;
}

export interface SensorStatus {
  color: string;
  title: string;
  desc: string;
}

export interface SceneControlRefs {
  camera: THREE.PerspectiveCamera | null;
  controls: OrbitControls | null;
  targetCamPos: THREE.Vector3;
  targetLookAt: THREE.Vector3;
  isFlying: boolean;
  isPortrait: boolean;
}

export interface TrainingStateMirror {
  stage: StageNumber;
  exploreIdx: number;
  xrayOn: boolean;
  explodedOn: boolean;
  activeSlot: FilterSlot;
  installedFilters: InstalledFilters;
  wobbleFilterId: FilterId | null;
  flowStepIdx: number;
  flowPlaying: boolean;
  orderIdx: number;
  stage4Done: boolean;
  hotSwitchOn: boolean;
  coldSwitchOn: boolean;
  knobMode: KnobMode;
  pushSafetyHeld: boolean;
  dispensingType: DispenseType | null;
  cupFill: number;
  tankLevel: number;
  stage5Step: Stage5Step;
}
