import React, { useState, useEffect, useRef, useCallback } from 'react';
import * as THREE from 'three';
import {
  RotateCcw,
  Eye,
  Layers,
  CheckCircle2,
  Star,
  Droplets,
  Snowflake,
  Flame,
  Lock,
  Unlock,
  Play,
  Pause,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Award,
  Sparkles,
  AlertCircle,
  ShieldCheck,
  Wrench,
  Hand,
  RefreshCw,
} from 'lucide-react';
import { PurifierCanvas } from './components/PurifierCanvas';
import {
  DISPENSE_ORDERS,
  EXPLORE_STEPS,
  FILTERS_DATA,
  STAGE_TABS,
  TRAY_ORDER,
  WATER_FLOW_STEPS,
} from './data/trainingContent';
import {
  evaluateDispenseAttempt,
  evaluateFilterPick,
  getSensorStatus,
} from './utils/trainingLogic';
import type {
  CompletedStages,
  DispenseType,
  FilterId,
  FilterSlot,
  InstalledFilters,
  KnobMode,
  SceneControlRefs,
  Stage5Step,
  StageNumber,
  ToastMessage,
  TrainingStateMirror,
  Vec3Tuple,
} from './types';

const ORDER_ICONS: Record<DispenseType, React.ComponentType<{ className?: string }>> = {
  ambient: Droplets,
  cold: Snowflake,
  hot: Flame,
};

// ============================================================================
// MAIN APPLICATION COMPONENT (ZERO AUDIO / ZERO TTS — PURE VISUAL LEARNING)
// ============================================================================

export default function App() {
  // 5-Stage Progress & UI State
  const [stage, setStage] = useState<StageNumber>(1);
  const [completedStages, setCompletedStages] = useState<CompletedStages>({
    1: false,
    2: false,
    3: false,
    4: false,
    5: false,
  });
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [showCertModal, setShowCertModal] = useState(false);
  const [cardCollapsed, setCardCollapsed] = useState(false);

  // Stage 1: Guided Tour + Combined X-Ray Exploded View
  const [exploreIdx, setExploreIdx] = useState(0);
  const [xrayOn, setXrayOn] = useState(false);
  const [explodedOn, setExplodedOn] = useState(false);

  // Stage 2: 3D White Filter Assembly (Zero Color Hints)
  const [activeSlot, setActiveSlot] = useState<FilterSlot>(1);
  const [installedFilters, setInstalledFilters] = useState<InstalledFilters>({
    1: null,
    2: null,
    3: null,
  });
  const [wobbleFilterId, setWobbleFilterId] = useState<FilterId | null>(null);

  // Stage 3: Dedicated Water Flow Timeline
  const [flowStepIdx, setFlowStepIdx] = useState(0);
  const [flowPlaying, setFlowPlaying] = useState(true);

  // Stage 4: Guided Dispensing Simulator
  const [orderIdx, setOrderIdx] = useState(0);
  const [stage4Done, setStage4Done] = useState(false);
  const [hotSwitchOn, setHotSwitchOn] = useState(false);
  const [coldSwitchOn, setColdSwitchOn] = useState(false);
  const [knobMode, setKnobMode] = useState<KnobMode>('ambient');
  const [pushSafetyHeld, setPushSafetyHeld] = useState(false);
  const [dispensingType, setDispensingType] = useState<DispenseType | null>(null);
  const [cupFill, setCupFill] = useState(0);

  // Stage 5: Sensor Simulator + 2-Step Check
  const [tankLevel, setTankLevel] = useState(45);
  const [stage5Step, setStage5Step] = useState<Stage5Step>('slider');

  // DOM Refs for Zero-Re-Render 2D Projected Labels (Decoupled from React State!)
  const trayLabelRefs = useRef<Partial<Record<FilterId, HTMLButtonElement | null>>>({});
  const drainPinRef = useRef<HTMLButtonElement | null>(null);
  const wobbleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Three.js Camera Control Refs
  const sceneRefs = useRef<SceneControlRefs>({
    camera: null,
    controls: null,
    targetCamPos: new THREE.Vector3(0.32, 0.46, 2.25),
    targetLookAt: new THREE.Vector3(0, 0.34, 0.34),
    isFlying: false,
    isPortrait: false,
  });

  // Latest React State Mirror for 60fps WebGL Loop
  const stateRef = useRef<TrainingStateMirror>({
    stage,
    exploreIdx,
    xrayOn,
    explodedOn,
    activeSlot,
    installedFilters,
    wobbleFilterId,
    flowStepIdx,
    flowPlaying,
    orderIdx,
    stage4Done,
    hotSwitchOn,
    coldSwitchOn,
    knobMode,
    pushSafetyHeld,
    dispensingType,
    cupFill,
    tankLevel,
    stage5Step,
  });
  stateRef.current = {
    stage,
    exploreIdx,
    xrayOn,
    explodedOn,
    activeSlot,
    installedFilters,
    wobbleFilterId,
    flowStepIdx,
    flowPlaying,
    orderIdx,
    stage4Done,
    hotSwitchOn,
    coldSwitchOn,
    knobMode,
    pushSafetyHeld,
    dispensingType,
    cupFill,
    tankLevel,
    stage5Step,
  };

  const showToast = useCallback(
    (text: string, type: ToastMessage['type'] = 'info') => {
      setToast({ text, type });
    },
    []
  );

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3600);
    return () => clearTimeout(t);
  }, [toast]);

  // Smooth Camera Glide with Automatic Mobile Portrait Distance Framing
  const flyCameraTo = useCallback((posArr: Vec3Tuple, targetArr: Vec3Tuple) => {
    const tVec = new THREE.Vector3(...targetArr);
    const pVec = new THREE.Vector3(...posArr);
    if (sceneRefs.current.isPortrait) {
      // Pull camera back ~22% on narrow portrait phones so machine never clips
      const offset = pVec.clone().sub(tVec).multiplyScalar(1.22);
      pVec.copy(tVec).add(offset);
    }
    sceneRefs.current.targetCamPos.copy(pVec);
    sceneRefs.current.targetLookAt.copy(tVec);
    sceneRefs.current.isFlying = true;
  }, []);

  // Reset Camera per active stage
  const resetCamera = useCallback(() => {
    if (stage === 1) {
      if (explodedOn) {
        flyCameraTo([2.2, 0.95, 2.55], [0, 0.12, 0]);
      } else {
        const s = EXPLORE_STEPS[exploreIdx];
        flyCameraTo(s.camPos, s.target);
      }
    } else if (stage === 2) {
      flyCameraTo([-2.42, 0.24, 1.62], [-0.58, -0.26, 0.05]);
    } else if (stage === 3) {
      const fs = WATER_FLOW_STEPS[flowStepIdx];
      flyCameraTo(fs.camPos, fs.target);
    } else if (stage === 4) {
      flyCameraTo([0.05, 0.28, 2.22], [0, 0.2, 0.42]);
    } else if (stage === 5) {
      if (stage5Step === 'quiz2') {
        flyCameraTo([-1.85, -0.18, -1.28], [-0.42, -0.56, -0.22]);
      } else {
        flyCameraTo([1.5, 1.1, 1.55], [0.05, 0.52, 0.05]);
      }
    }
  }, [stage, exploreIdx, explodedOn, flowStepIdx, stage5Step, flyCameraTo]);

  // Stage 1: Go to Explore Step
  const goToExploreStep = useCallback(
    (idx: number) => {
      const clamped = Math.max(0, Math.min(EXPLORE_STEPS.length - 1, idx));
      setExploreIdx(clamped);
      const stepObj = EXPLORE_STEPS[clamped];
      if (!explodedOn) {
        setXrayOn(stepObj.autoXray);
      }
      flyCameraTo(stepObj.camPos, stepObj.target);
      if (clamped === EXPLORE_STEPS.length - 1) {
        setCompletedStages((cs) => ({ ...cs, 1: true }));
      }
    },
    [explodedOn, flyCameraTo]
  );

  // Stage 1: X-Ray Toggle (Synced cleanly with Exploded View)
  const toggleXray = useCallback(() => {
    if (explodedOn) {
      // Turning off X-Ray while Exploded View is active cleanly exits Exploded View too
      setExplodedOn(false);
      setXrayOn(false);
      const stepObj = EXPLORE_STEPS[exploreIdx];
      flyCameraTo(stepObj.camPos, stepObj.target);
    } else {
      setXrayOn((v) => !v);
    }
  }, [explodedOn, exploreIdx, flyCameraTo]);

  // Stage 1: Combined Exploded View + X-Ray Toggle (ALWAYS activates X-Ray)
  const toggleExplodedWithXray = useCallback(() => {
    setExplodedOn((prev) => {
      const next = !prev;
      if (next) {
        setXrayOn(true);
        flyCameraTo([2.2, 0.95, 2.55], [0, 0.12, 0]);
      } else {
        const stepObj = EXPLORE_STEPS[exploreIdx];
        setXrayOn(stepObj.autoXray);
        flyCameraTo(stepObj.camPos, stepObj.target);
      }
      return next;
    });
  }, [exploreIdx, flyCameraTo]);

  // Switch Stage Handler
  const handleSelectStage = useCallback(
    (newStage: StageNumber) => {
      setStage(newStage);
      setCardCollapsed(false);
      setDispensingType(null);
      setPushSafetyHeld(false);
      setToast(null);

      if (newStage === 1) {
        setExplodedOn(false);
        const s = EXPLORE_STEPS[exploreIdx];
        setXrayOn(s.autoXray);
        flyCameraTo(s.camPos, s.target);
      } else if (newStage === 2) {
        setExplodedOn(false);
        setXrayOn(false);
        flyCameraTo([-2.42, 0.24, 1.62], [-0.58, -0.26, 0.05]);
      } else if (newStage === 3) {
        setExplodedOn(false);
        setXrayOn(true);
        setFlowStepIdx(0);
        setFlowPlaying(true);
        flyCameraTo(WATER_FLOW_STEPS[0].camPos, WATER_FLOW_STEPS[0].target);
      } else if (newStage === 4) {
        setExplodedOn(false);
        setXrayOn(false);
        flyCameraTo([0.05, 0.28, 2.22], [0, 0.2, 0.42]);
      } else if (newStage === 5) {
        setExplodedOn(false);
        setXrayOn(true);
        if (stage5Step === 'quiz2') {
          flyCameraTo([-1.85, -0.18, -1.28], [-0.42, -0.56, -0.22]);
        } else {
          flyCameraTo([1.5, 1.1, 1.55], [0.05, 0.52, 0.05]);
        }
      }
    },
    [exploreIdx, stage5Step, flyCameraTo]
  );

  // ============================================================================
  // STAGE 2, 3, 4, 5 INTERACTIVE GAMEPLAY HANDLERS (ZERO SOFT-LOCKS)
  // ============================================================================

  // Stage 2: Replay Filter Assembly
  const replayStage2 = useCallback(() => {
    setInstalledFilters({ 1: null, 2: null, 3: null });
    setActiveSlot(1);
    setWobbleFilterId(null);
    flyCameraTo([-2.42, 0.24, 1.62], [-0.58, -0.26, 0.05]);
  }, [flyCameraTo]);

  // Stage 2: Select a 3D White Filter
  const handlePickFilter = useCallback(
    (filterId: FilterId) => {
      if (stage !== 2) return;
      const result = evaluateFilterPick(filterId, activeSlot, installedFilters);
      if (result.status === 'ignored') return;

      if (result.status === 'correct' && result.nextInstalled && result.nextActiveSlot) {
        setInstalledFilters(result.nextInstalled);
        if (result.completedStage2) {
          setCompletedStages((cs) => ({ ...cs, 2: true }));
        } else {
          setActiveSlot(result.nextActiveSlot);
        }
        if (result.toastText) {
          showToast(result.toastText, result.toastType ?? 'success');
        }
      } else if (result.status === 'wrong') {
        if (wobbleTimerRef.current) clearTimeout(wobbleTimerRef.current);
        setWobbleFilterId(filterId);
        wobbleTimerRef.current = setTimeout(() => setWobbleFilterId(null), 550);
        if (result.toastText) {
          showToast(result.toastText, 'error');
        }
      }
    },
    [stage, activeSlot, installedFilters, showToast]
  );

  const pickFilterRef = useRef(handlePickFilter);
  pickFilterRef.current = handlePickFilter;

  useEffect(() => {
    return () => {
      if (wobbleTimerRef.current) clearTimeout(wobbleTimerRef.current);
    };
  }, []);

  // Stage 3: Play/Pause with Clean Restart from Step 1 if already at Step 6
  const handleToggleFlowPlay = useCallback(() => {
    setFlowPlaying((wasPlaying) => {
      if (!wasPlaying && flowStepIdx >= WATER_FLOW_STEPS.length - 1) {
        setFlowStepIdx(0);
        flyCameraTo(WATER_FLOW_STEPS[0].camPos, WATER_FLOW_STEPS[0].target);
      }
      return !wasPlaying;
    });
  }, [flowStepIdx, flyCameraTo]);

  // Stage 3: Auto-Play 6-Step Water Flow Timeline
  useEffect(() => {
    if (stage !== 3 || !flowPlaying) return;
    const timer = setInterval(() => {
      setFlowStepIdx((prev) => {
        if (prev >= WATER_FLOW_STEPS.length - 1) {
          return prev;
        }
        return prev + 1;
      });
    }, 3300);
    return () => clearInterval(timer);
  }, [stage, flowPlaying]);

  // Sync camera & completion cleanly when flowStepIdx advances
  useEffect(() => {
    if (stage !== 3) return;
    const fs = WATER_FLOW_STEPS[flowStepIdx];
    if (fs) {
      flyCameraTo(fs.camPos, fs.target);
    }
    if (flowStepIdx === WATER_FLOW_STEPS.length - 1) {
      setCompletedStages((cs) => (cs[3] ? cs : { ...cs, 3: true }));
      if (flowPlaying) {
        const stopTimer = setTimeout(() => setFlowPlaying(false), 2600);
        return () => clearTimeout(stopTimer);
      }
    }
  }, [stage, flowStepIdx, flowPlaying, flyCameraTo]);

  // Stage 4: Replay Dispensing Simulator
  const replayStage4 = useCallback(() => {
    setOrderIdx(0);
    setStage4Done(false);
    setCupFill(0);
    setDispensingType(null);
    setPushSafetyHeld(false);
    setHotSwitchOn(false);
    setColdSwitchOn(false);
    setKnobMode('ambient');
  }, []);

  // Stage 4: Dispensing Simulator Logic (Single-Finger Effortless PUSH + Left Lever)
  const attemptDispense = useCallback(
    (side: 'left' | 'right', forcePush = false) => {
      const result = evaluateDispenseAttempt({
        side,
        forcePush,
        stage4Done,
        cupFill,
        orderIdx,
        knobMode,
        coldSwitchOn,
        hotSwitchOn,
        pushSafetyHeld,
      });

      if (!result.allowed) {
        if (result.errorText) showToast(result.errorText, 'error');
        return;
      }

      if (result.activatePushSafety) setPushSafetyHeld(true);
      if (result.dispensingType) setDispensingType(result.dispensingType);
    },
    [
      stage4Done,
      cupFill,
      orderIdx,
      knobMode,
      coldSwitchOn,
      hotSwitchOn,
      pushSafetyHeld,
      showToast,
    ]
  );

  const stopDispense = useCallback(() => {
    setDispensingType(null);
    setPushSafetyHeld(false);
  }, []);

  // Pure fill interval (NO side-effects inside state updater!)
  useEffect(() => {
    if (!dispensingType || stage !== 4) return;
    const timer = setInterval(() => {
      setCupFill((prev) => Math.min(100, prev + 5));
    }, 55);
    return () => clearInterval(timer);
  }, [dispensingType, stage]);

  // Clean Order Completion Effect (Zero React StrictMode Double-Trigger Bugs!)
  useEffect(() => {
    if (stage !== 4 || cupFill < 100 || stage4Done) return;

    setDispensingType(null);
    setPushSafetyHeld(false);

    if (orderIdx < DISPENSE_ORDERS.length - 1) {
      showToast(`เสิร์ฟ${DISPENSE_ORDERS[orderIdx].title}เรียบร้อย!`, 'success');
      const nextTimer = setTimeout(() => {
        setOrderIdx((i) => i + 1);
        setCupFill(0);
      }, 850);
      return () => clearTimeout(nextTimer);
    } else {
      setStage4Done(true);
      setCompletedStages((cs) => ({ ...cs, 4: true }));
      showToast('เก่งมาก! คุณกดน้ำได้ครบทั้ง 3 อุณหภูมิอย่างถูกต้องแล้ว', 'success');
    }
  }, [stage, cupFill, orderIdx, stage4Done, showToast]);

  // Stage 5: Red Drain Valve Found & Replay
  const handleDrainValveFound = useCallback(() => {
    if (stage !== 5 || stage5Step !== 'quiz2') return;
    setStage5Step('done');
    setCompletedStages((cs) => ({ ...cs, 5: true }));
    setShowCertModal(true);
  }, [stage, stage5Step]);

  const replayStage5 = useCallback(() => {
    setStage5Step('slider');
    setTankLevel(45);
    flyCameraTo([1.5, 1.1, 1.55], [0.05, 0.52, 0.05]);
  }, [flyCameraTo]);

  const drainCallbackRef = useRef(handleDrainValveFound);
  drainCallbackRef.current = handleDrainValveFound;

  const toastCallbackRef = useRef(showToast);
  toastCallbackRef.current = showToast;

  const handleToggleHotSwitch = useCallback(() => {
    setHotSwitchOn((v) => !v);
  }, []);

  const handleToggleColdSwitch = useCallback(() => {
    setColdSwitchOn((v) => !v);
  }, []);

  const handleToggleKnobMode = useCallback(() => {
    setKnobMode((m) => (m === 'ambient' ? 'cold' : 'ambient'));
  }, []);

  // Non-invasive Desktop Keyboard Shortcuts Wrapper (Arrow keys, 1-5, R, X, E, H)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.key === 'r' || e.key === 'R') {
        resetCamera();
      } else if (e.key === 'h' || e.key === 'H') {
        setCardCollapsed((v) => !v);
      } else if (e.key === 'x' || e.key === 'X') {
        if (stage === 1) toggleXray();
      } else if (e.key === 'e' || e.key === 'E') {
        if (stage === 1) toggleExplodedWithXray();
      } else if (e.key === 'ArrowRight' && stage === 1) {
        goToExploreStep(exploreIdx + 1);
      } else if (e.key === 'ArrowLeft' && stage === 1) {
        goToExploreStep(exploreIdx - 1);
      } else if (e.key >= '1' && e.key <= '5') {
        handleSelectStage(Number(e.key) as StageNumber);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    stage,
    exploreIdx,
    resetCamera,
    toggleXray,
    toggleExplodedWithXray,
    goToExploreStep,
    handleSelectStage,
  ]);

  const currentExplore = EXPLORE_STEPS[exploreIdx];
  const currentFlow = WATER_FLOW_STEPS[flowStepIdx];
  const currentOrder = DISPENSE_ORDERS[orderIdx];
  const CurrentOrderIcon = currentOrder ? ORDER_ICONS[currentOrder.id] : Droplets;
  const sensorStatus = getSensorStatus(tankLevel);
  const totalStars = Object.values(completedStages).filter(Boolean).length;
  const allFiltersInstalled = Boolean(
    installedFilters[1] && installedFilters[2] && installedFilters[3]
  );

  return (
    <div
      data-stage={stage}
      data-xray={xrayOn || explodedOn || stage === 3 || stage === 5 ? 'on' : 'off'}
      data-exploded={explodedOn ? 'on' : 'off'}
      className="relative w-full h-[100dvh] overflow-hidden bg-slate-100 font-sans select-none"
    >
      {/* 3D WebGL Studio Canvas */}
      <PurifierCanvas
        sceneRefs={sceneRefs}
        stateRef={stateRef}
        trayLabelRefs={trayLabelRefs}
        drainPinRef={drainPinRef}
        pickFilterRef={pickFilterRef}
        drainCallbackRef={drainCallbackRef}
        toastCallbackRef={toastCallbackRef}
        onToggleHotSwitch={handleToggleHotSwitch}
        onToggleColdSwitch={handleToggleColdSwitch}
        onToggleKnobMode={handleToggleKnobMode}
      />

      {/* STAGE 2: ZERO-RE-RENDER WHITE TEXT NAMEPLATES ABOVE 3D FILTERS (NO COLOR CODING!) */}
      {stage === 2 &&
        TRAY_ORDER.map((fid) => {
          const fObj = FILTERS_DATA.find((f) => f.id === fid)!;
          return (
            <button
              key={fid}
              type="button"
              ref={(el) => {
                trayLabelRefs.current[fid] = el;
              }}
              onClick={() => handlePickFilter(fid)}
              style={{ opacity: 0, pointerEvents: 'none', willChange: 'transform' }}
              className="absolute top-0 left-0 z-10 px-2.5 py-1.5 min-h-[34px] rounded-lg bg-white/95 border border-slate-300 shadow-md text-[11px] font-bold text-slate-900 hover:bg-slate-50 active:scale-95 transition-opacity whitespace-nowrap"
            >
              {fObj.name}
            </button>
          );
        })}

      {/* STAGE 5 QUIZ 2: ZERO-RE-RENDER PULSING CUE ON RED DRAIN VALVE */}
      {stage === 5 && stage5Step === 'quiz2' && (
        <button
          type="button"
          ref={drainPinRef}
          onClick={handleDrainValveFound}
          style={{ opacity: 0, pointerEvents: 'none', willChange: 'transform' }}
          className="absolute top-0 left-0 z-20 px-3 py-1.5 min-h-[38px] rounded-full bg-red-600 text-white text-xs font-bold shadow-xl border-2 border-white flex items-center gap-1 active:scale-95"
        >
          <Hand className="w-3.5 h-3.5" /> แตะจุดนี้
        </button>
      )}

      {/* ====================================================================
          COMPACT TOP HEADER & 5-STAGE STEPPER (Leaves >= 65% Open on Mobile)
      ==================================================================== */}
      <header className="absolute top-0 left-0 right-0 z-20 p-2 sm:p-3.5 safe-top pointer-events-none flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-2 pointer-events-auto">
          <div className="bg-white/95 border border-slate-200/90 shadow-sm rounded-2xl px-3 py-1.5 flex items-center gap-2 min-w-0">
            <div className="w-7 h-7 rounded-lg bg-sky-600 text-white flex items-center justify-center font-black text-xs shrink-0">
              C
            </div>
            <div className="min-w-0">
              <h1 className="text-xs sm:text-sm font-bold text-slate-800 leading-tight truncate">
                Coway CHP-264L <span className="text-sky-600">Neo Plus</span>
              </h1>
              <div className="flex items-center gap-1.5 text-[10px] sm:text-[11px] text-slate-500 tabular-nums whitespace-nowrap overflow-hidden">
                <span className="inline-flex items-center gap-1 shrink-0">
                  <Star className="w-3 h-3 text-amber-400 fill-amber-400 shrink-0" />
                  <span>ผ่านแล้ว {totalStars}/5 ด่าน</span>
                </span>
                <span aria-hidden="true" className="text-slate-300">·</span>
                <span className="text-slate-500 font-medium truncate">
                  ข้อมูลสำหรับการอบรมภายใน
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={resetCamera}
            aria-label="รีเซ็ตมุมกล้อง"
            className="min-h-[44px] px-3 rounded-2xl bg-white/95 border border-slate-200 text-slate-700 shadow-sm flex items-center gap-1.5 text-xs font-bold hover:bg-white active:scale-95 transition whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-4 h-4 text-sky-600 shrink-0" />
            <span className="hidden sm:inline">รีเซ็ตมุมกล้อง</span>
          </button>
        </div>

        {/* 5 Clean Horizontal Stage Tabs */}
        <nav
          aria-label="ด่านการอบรม 5 ขั้นตอน"
          className="flex gap-1.5 overflow-x-auto pb-0.5 pointer-events-auto no-scrollbar"
        >
          {STAGE_TABS.map((tab) => {
            const active = stage === tab.id;
            const done = completedStages[tab.id];
            return (
              <button
                key={tab.id}
                type="button"
                aria-current={active ? 'step' : undefined}
                onClick={() => handleSelectStage(tab.id)}
                className={`shrink-0 min-h-[38px] px-3 py-1 rounded-xl text-xs font-bold border transition flex items-center gap-1 shadow-sm whitespace-nowrap ${
                  active
                    ? 'bg-sky-600 text-white border-sky-700'
                    : done
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : 'bg-white/95 text-slate-700 border-slate-200 hover:bg-white'
                }`}
              >
                {done && <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />}
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>
      </header>

      {/* FEEDBACK TOAST */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="absolute top-[104px] sm:top-28 left-1/2 -translate-x-1/2 z-30 w-[92%] max-w-md pointer-events-none"
        >
          <div
            className={`px-3.5 py-2 rounded-2xl shadow-lg border flex items-center gap-2 text-xs sm:text-sm font-semibold ${
              toast.type === 'success'
                ? 'bg-emerald-600 text-white border-emerald-400'
                : toast.type === 'error'
                  ? 'bg-rose-600 text-white border-rose-400'
                  : 'bg-slate-800 text-white border-slate-600'
            }`}
          >
            {toast.type === 'success' ? (
              <Sparkles className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{toast.text}</span>
          </div>
        </div>
      )}

      {/* ====================================================================
          ONE CLEAN COLLAPSIBLE FLOATING BOTTOM CARD (Mobile-First Minimal UX)
      ==================================================================== */}
      <section
        aria-label="แผงควบคุมการเรียนรู้"
        className="absolute bottom-0 left-0 right-0 z-20 p-2 sm:p-3.5 safe-bottom pointer-events-none flex justify-center"
      >
        <div className="w-full max-w-2xl bg-white/95 border border-slate-200/90 shadow-xl rounded-3xl p-3 sm:p-4 pointer-events-auto transition-all">
          {/* Compact Collapse/Expand Handle for Mobile & Zen 3D Viewing */}
          {cardCollapsed ? (
            <button
              type="button"
              onClick={() => setCardCollapsed(false)}
              className="w-full min-h-[44px] flex items-center justify-between px-2 text-xs font-bold text-slate-700"
            >
              <span>แสดงแถบควบคุมด่านที่ {stage}</span>
              <span className="flex items-center gap-1 text-sky-600">
                ขยาย <ChevronUp className="w-4 h-4" />
              </span>
            </button>
          ) : (
            <div className="relative">
              <button
                type="button"
                onClick={() => setCardCollapsed(true)}
                aria-label="ย่อแถบด้านล่าง"
                className="absolute -top-1 right-0 w-9 h-9 rounded-full hover:bg-slate-100 text-slate-400 flex items-center justify-center"
              >
                <ChevronDown className="w-4 h-4" />
              </button>

              {/* ---------------- STAGE 1: GUIDED TOUR + COMBINED X-RAY EXPLODED ---------------- */}
              {stage === 1 && (
                <div className="flex flex-col gap-2.5">
                  <div className="pr-9">
                    <div className="text-[11px] font-bold text-sky-600 tabular-nums">
                      ชิ้นส่วนที่ {currentExplore.step} / {EXPLORE_STEPS.length}
                    </div>
                    <h2 className="text-sm sm:text-base font-bold text-slate-800 leading-snug">
                      {currentExplore.title}
                    </h2>
                    <p className="text-xs sm:text-sm text-slate-600 mt-0.5 leading-snug">
                      {currentExplore.desc}
                    </p>
                  </div>

                  {/* Step Dots */}
                  <div className="flex items-center gap-1.5">
                    {EXPLORE_STEPS.map((s, idx) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => goToExploreStep(idx)}
                        aria-label={`ชิ้นส่วนที่ ${idx + 1}`}
                        className={`h-2 rounded-full transition-all ${
                          idx === exploreIdx
                            ? 'w-7 bg-sky-600'
                            : 'w-2.5 bg-slate-300 hover:bg-slate-400'
                        }`}
                      />
                    ))}
                  </div>

                  {/* Prev / Next + X-Ray + Combined Exploded+X-Ray */}
                  <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-2">
                    <div className="grid grid-cols-2 sm:flex items-center gap-1.5 sm:gap-2">
                      <button
                        type="button"
                        onClick={() => goToExploreStep(exploreIdx - 1)}
                        disabled={exploreIdx === 0}
                        className="min-h-[44px] px-3 rounded-xl border border-slate-200 bg-slate-50 text-slate-700 disabled:opacity-40 text-xs font-bold flex items-center justify-center gap-1 active:scale-95 transition whitespace-nowrap"
                      >
                        <ChevronLeft className="w-4 h-4" /> ก่อนหน้า
                      </button>

                      {exploreIdx < EXPLORE_STEPS.length - 1 ? (
                        <button
                          type="button"
                          onClick={() => goToExploreStep(exploreIdx + 1)}
                          className="min-h-[44px] px-4 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold flex items-center justify-center gap-1 active:scale-95 transition whitespace-nowrap"
                        >
                          ถัดไป <ChevronRight className="w-4 h-4" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleSelectStage(2)}
                          className="min-h-[44px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center justify-center gap-1 active:scale-95 transition whitespace-nowrap"
                        >
                          ไปด่าน 2 <ChevronRight className="w-4 h-4" />
                        </button>
                      )}
                    </div>

                    <div className="hidden sm:block sm:flex-1" />

                    <div className="grid grid-cols-2 sm:flex items-center gap-1.5 sm:gap-2">
                      <button
                        type="button"
                        aria-pressed={xrayOn || explodedOn}
                        onClick={toggleXray}
                        className={`min-h-[44px] px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-1 transition active:scale-95 whitespace-nowrap ${
                          xrayOn || explodedOn
                            ? 'bg-sky-100 text-sky-800 border-sky-300'
                            : 'bg-slate-50 text-slate-700 border-slate-200'
                        }`}
                      >
                        <Eye className="w-4 h-4" /> X-Ray
                      </button>

                      <button
                        type="button"
                        aria-pressed={explodedOn}
                        onClick={toggleExplodedWithXray}
                        className={`min-h-[44px] px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition active:scale-95 whitespace-nowrap ${
                          explodedOn
                            ? 'bg-slate-800 text-white border-slate-900'
                            : 'bg-slate-50 text-slate-700 border-slate-200'
                        }`}
                      >
                        <Layers className="w-4 h-4" /> ระเบิดชิ้นส่วน + X-Ray
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* ---------------- STAGE 2: 3D WHITE FILTER ASSEMBLY (NO COLOR CODING!) ---------------- */}
              {stage === 2 && (
                <div className="flex flex-col gap-2">
                  {!allFiltersInstalled ? (
                    <>
                      <div className="flex items-center justify-between gap-2 pr-9">
                        <div>
                          <div className="text-xs sm:text-sm font-bold text-slate-800">
                            เลือกไส้กรองที่ถูกต้องใส่ลง{' '}
                            <span className="text-sky-600">
                              ช่องที่ {activeSlot}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-500">
                            แตะที่ตัวไส้กรอง 3D ด้านซ้าย หรือแตะชื่อด้านล่าง
                          </p>
                        </div>
                        <div className="text-xs font-bold text-slate-500 shrink-0 tabular-nums">
                          {Object.values(installedFilters).filter(Boolean).length}/3
                        </div>
                      </div>

                      {/* Uniform White Cards — Text Only, Zero Color Hints */}
                      <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
                        {TRAY_ORDER.map((fid) => {
                          const f = FILTERS_DATA.find((item) => item.id === fid)!;
                          const used = Object.values(installedFilters).includes(fid);
                          return (
                            <button
                              key={fid}
                              type="button"
                              disabled={used}
                              onClick={() => handlePickFilter(fid)}
                              className={`min-h-[52px] p-2 rounded-xl border text-left transition ${
                                used
                                  ? 'bg-slate-100 border-slate-200 opacity-45'
                                  : 'bg-white border-slate-300 hover:border-slate-500 active:scale-95 shadow-sm'
                              }`}
                            >
                              <div className="text-[11px] sm:text-xs font-bold text-slate-900 truncate">
                                {f.name}
                              </div>
                              <div className="text-[10px] text-slate-500 mt-0.5 line-clamp-2">
                                {f.shortDesc}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </>
                  ) : (
                    <div className="flex flex-col sm:flex-row items-center justify-between gap-2.5 pr-9 sm:pr-9">
                      <div>
                        <div className="text-sm font-bold text-emerald-700 flex items-center gap-1.5">
                          <CheckCircle2 className="w-4 h-4" /> ใส่ไส้กรองครบทั้ง 3 ขั้นตอนแล้ว!
                        </div>
                        <p className="text-xs text-slate-600 mt-0.5">
                          ไปด่านถัดไปเพื่อดูเส้นทางน้ำไหลจริงผ่านไส้กรองทั้ง 3 ตัว
                        </p>
                      </div>
                      <div className="flex w-full sm:w-auto gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={replayStage2}
                          className="min-h-[44px] px-3 rounded-xl border border-slate-200 bg-slate-50 text-slate-700 text-xs font-bold flex items-center justify-center gap-1 active:scale-95 whitespace-nowrap"
                        >
                          <RefreshCw className="w-3.5 h-3.5" /> ลองใหม่
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSelectStage(3)}
                          className="flex-1 sm:flex-none min-h-[44px] px-4 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-1 active:scale-95 whitespace-nowrap"
                        >
                          ไปด่าน 3: เส้นทางน้ำ <ChevronRight className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* ---------------- STAGE 3: DEDICATED WATER FLOW TIMELINE ---------------- */}
              {stage === 3 && (
                <div className="flex flex-col gap-2">
                  <div className="flex items-start justify-between gap-2 pr-9">
                    <div>
                      <div className="text-xs sm:text-sm font-bold text-sky-700">
                        {currentFlow.title}
                      </div>
                      <p className="text-xs text-slate-600 mt-0.5 leading-snug">
                        {currentFlow.desc}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleToggleFlowPlay}
                      className="min-h-[44px] px-3.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold flex items-center gap-1.5 shrink-0 active:scale-95 whitespace-nowrap"
                    >
                      {flowPlaying ? (
                        <Pause className="w-3.5 h-3.5" />
                      ) : (
                        <Play className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {flowPlaying
                          ? 'หยุด'
                          : flowStepIdx >= WATER_FLOW_STEPS.length - 1
                            ? 'เล่นซ้ำ'
                            : 'เล่น'}
                      </span>
                    </button>
                  </div>

                  {/* 6-Step Clickable Timeline */}
                  <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                    {WATER_FLOW_STEPS.map((fs, idx) => (
                      <button
                        key={fs.step}
                        type="button"
                        onClick={() => {
                          setFlowPlaying(false);
                          setFlowStepIdx(idx);
                          flyCameraTo(fs.camPos, fs.target);
                          if (idx === WATER_FLOW_STEPS.length - 1) {
                            setCompletedStages((cs) => ({ ...cs, 3: true }));
                          }
                        }}
                        className={`min-h-[40px] px-1.5 rounded-xl text-[11px] font-bold border transition truncate ${
                          idx === flowStepIdx
                            ? 'bg-sky-600 text-white border-sky-700'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {fs.shortLabel}
                      </button>
                    ))}
                  </div>

                  {completedStages[3] && (
                    <button
                      type="button"
                      onClick={() => handleSelectStage(4)}
                      className="w-full min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 active:scale-95"
                    >
                      ไปด่าน 4: ฝึกกดน้ำ 3 อุณหภูมิ{' '}
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  )}
                </div>
              )}

              {/* ---------------- STAGE 4: GUIDED DISPENSING SIMULATOR ---------------- */}
              {stage === 4 && (
                <div className="flex flex-col gap-2">
                  {!stage4Done && currentOrder ? (
                    <>
                      <div
                        className={`rounded-2xl border p-2 pr-9 flex items-center justify-between gap-2 ${currentOrder.accent}`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <CurrentOrderIcon className="w-5 h-5 shrink-0" />
                          <div className="min-w-0">
                            <div className="text-xs sm:text-sm font-bold truncate">
                              {currentOrder.title}
                            </div>
                            <div className="text-[11px] opacity-90 truncate">
                              {currentOrder.steps.join(' • ')}
                            </div>
                          </div>
                        </div>
                        <div className="text-right shrink-0 tabular-nums">
                          <div className="text-[10px] font-bold">ในแก้ว</div>
                          <div className="text-sm font-black">
                            {Math.round(cupFill)}%
                          </div>
                        </div>
                      </div>

                      {/* Thumb-Friendly Switch & Rotary Knob Row */}
                      <div className="grid grid-cols-3 gap-1.5">
                        <button
                          type="button"
                          aria-pressed={hotSwitchOn}
                          onClick={handleToggleHotSwitch}
                          className={`min-h-[44px] rounded-xl border text-xs font-bold flex items-center justify-center gap-1 transition active:scale-95 whitespace-nowrap ${
                            hotSwitchOn
                              ? 'bg-orange-500 text-white border-orange-600'
                              : 'bg-slate-50 text-slate-700 border-slate-200'
                          }`}
                        >
                          <Flame className="w-4 h-4 shrink-0" /> ร้อน:{' '}
                          {hotSwitchOn ? 'ON' : 'OFF'}
                        </button>

                        <button
                          type="button"
                          aria-pressed={coldSwitchOn}
                          onClick={handleToggleColdSwitch}
                          className={`min-h-[44px] rounded-xl border text-xs font-bold flex items-center justify-center gap-1 transition active:scale-95 whitespace-nowrap ${
                            coldSwitchOn
                              ? 'bg-cyan-500 text-white border-cyan-600'
                              : 'bg-slate-50 text-slate-700 border-slate-200'
                          }`}
                        >
                          <Snowflake className="w-4 h-4 shrink-0" /> เย็น:{' '}
                          {coldSwitchOn ? 'ON' : 'OFF'}
                        </button>

                        <button
                          type="button"
                          onClick={handleToggleKnobMode}
                          className="min-h-[44px] rounded-xl border border-sky-200 bg-sky-50 text-sky-800 text-xs font-bold flex items-center justify-center gap-1 active:scale-95 whitespace-nowrap"
                        >
                          ปุ่มบิด: {knobMode === 'ambient' ? '💧 ปกติ' : '❄ เย็น'}
                        </button>
                      </div>

                      {/* Single-Finger / Single-Click Effortless Press-and-Hold Levers */}
                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onPointerDown={(e) => {
                            e.preventDefault();
                            attemptDispense('left', true);
                          }}
                          onPointerUp={stopDispense}
                          onPointerLeave={stopDispense}
                          onPointerCancel={stopDispense}
                          onContextMenu={(e) => e.preventDefault()}
                          className="min-h-[48px] px-2 rounded-xl bg-orange-600 hover:bg-orange-700 active:scale-[0.98] text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-sm touch-none whitespace-nowrap"
                        >
                          {pushSafetyHeld ? (
                            <Unlock className="w-4 h-4 shrink-0" />
                          ) : (
                            <Lock className="w-4 h-4 shrink-0" />
                          )}
                          <span>กดค้าง: PUSH + ซ้าย</span>
                        </button>

                        <button
                          type="button"
                          onPointerDown={(e) => {
                            e.preventDefault();
                            attemptDispense('right');
                          }}
                          onPointerUp={stopDispense}
                          onPointerLeave={stopDispense}
                          onPointerCancel={stopDispense}
                          onContextMenu={(e) => e.preventDefault()}
                          className="min-h-[48px] px-2 rounded-xl bg-sky-600 hover:bg-sky-700 active:scale-[0.98] text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-sm touch-none whitespace-nowrap"
                        >
                          <Droplets className="w-4 h-4 shrink-0" />
                          <span>กดค้าง: คันโยกขวา</span>
                        </button>
                      </div>
                    </>
                  ) : (
                    <div className="flex flex-col sm:flex-row items-center justify-between gap-2.5 pr-9">
                      <div>
                        <div className="text-sm font-bold text-emerald-700 flex items-center gap-1.5">
                          <CheckCircle2 className="w-4 h-4" /> เสิร์ฟครบทั้ง 3 อุณหภูมิแล้ว!
                        </div>
                        <p className="text-xs text-slate-600 mt-0.5">
                          ไปด่านสุดท้ายเพื่อเรียนรู้เซ็นเซอร์ 3 ระดับ และวาล์วระบายน้ำร้อน
                        </p>
                      </div>
                      <div className="flex w-full sm:w-auto gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={replayStage4}
                          className="min-h-[44px] px-3 rounded-xl border border-slate-200 bg-slate-50 text-slate-700 text-xs font-bold flex items-center justify-center gap-1 active:scale-95 whitespace-nowrap"
                        >
                          <RefreshCw className="w-3.5 h-3.5" /> ฝึกซ้ำ
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSelectStage(5)}
                          className="flex-1 sm:flex-none min-h-[44px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center justify-center gap-1 active:scale-95 whitespace-nowrap"
                        >
                          ไปด่าน 5 <ChevronRight className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* ---------------- STAGE 5: SENSOR SIMULATOR + 2-STEP CHECK ---------------- */}
              {stage === 5 && (
                <div className="flex flex-col gap-2.5">
                  {stage5Step === 'slider' && (
                    <>
                      <div
                        className={`rounded-2xl border p-2.5 pr-9 ${sensorStatus.color}`}
                      >
                        <div className="text-xs sm:text-sm font-bold flex items-center gap-1.5">
                          <ShieldCheck className="w-4 h-4 shrink-0" />{' '}
                          {sensorStatus.title}
                        </div>
                        <p className="text-xs mt-0.5">{sensorStatus.desc}</p>
                      </div>

                      <div className="px-1">
                        <div className="flex justify-between text-xs font-bold text-slate-600 mb-1">
                          <label htmlFor="tank-level-slider">
                            เลื่อนจำลองระดับน้ำในถัง
                          </label>
                          <span className="text-sky-600 tabular-nums">
                            {tankLevel}%
                          </span>
                        </div>
                        <input
                          id="tank-level-slider"
                          type="range"
                          min={0}
                          max={100}
                          value={tankLevel}
                          onChange={(e) => setTankLevel(Number(e.target.value))}
                          className="w-full h-3 bg-slate-200 rounded-lg accent-sky-600 cursor-pointer"
                        />
                      </div>

                      <button
                        type="button"
                        onClick={() => setStage5Step('quiz1')}
                        className="w-full min-h-[44px] rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 active:scale-95"
                      >
                        เข้าใจแล้ว! ทำแบบทดสอบสั้นๆ 2 ข้อ{' '}
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </>
                  )}

                  {stage5Step === 'quiz1' && (
                    <div className="flex flex-col gap-2">
                      <div className="text-xs sm:text-sm font-bold text-slate-800 pr-9">
                        คำถาม 1/2: เซ็นเซอร์ตัวไหนสั่งตัดน้ำทันทีเมื่อน้ำล้น?
                      </div>
                      <div className="grid grid-cols-3 gap-2">
                        {[
                          { label: 'สีขาว (ล่าง)', ok: false },
                          { label: 'สีม่วง (กลาง)', ok: false },
                          { label: 'สีเทา (บนสุด)', ok: true },
                        ].map((opt) => (
                          <button
                            key={opt.label}
                            type="button"
                            onClick={() => {
                              if (opt.ok) {
                                showToast(
                                  'ถูกต้อง! เซ็นเซอร์สีเทาบนสุดจะตัดน้ำทันทีเพื่อกันน้ำล้น',
                                  'success'
                                );
                                setStage5Step('quiz2');
                                flyCameraTo(
                                  [-1.85, -0.18, -1.28],
                                  [-0.42, -0.56, -0.22]
                                );
                              } else {
                                showToast(
                                  'ยังไม่ใช่นะครับ ลองเลือกเซ็นเซอร์ที่อยู่บนสุดของถัง',
                                  'error'
                                );
                              }
                            }}
                            className="min-h-[44px] rounded-xl border border-slate-200 bg-slate-50 hover:bg-sky-50 hover:border-sky-400 text-xs font-bold text-slate-800 transition active:scale-95"
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {stage5Step === 'quiz2' && (
                    <div className="bg-amber-50 border border-amber-300 rounded-2xl p-2.5 pr-9 flex items-center justify-between gap-2.5">
                      <div className="flex items-center gap-2.5">
                        <Wrench className="w-6 h-6 text-amber-600 shrink-0" />
                        <div>
                          <div className="text-xs sm:text-sm font-bold text-amber-900">
                            คำถาม 2/2: แตะ "วาล์วระบายน้ำร้อนสีแดง" บนเครื่อง 3D
                          </div>
                          <p className="text-xs text-amber-800">
                            อยู่ด้านล่างซ้ายของเครื่อง ใช้ระบายน้ำร้อนตกค้างเท่านั้น
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          flyCameraTo(
                            [-1.85, -0.18, -1.28],
                            [-0.42, -0.56, -0.22]
                          )
                        }
                        className="min-h-[44px] px-2.5 rounded-xl bg-white border border-amber-300 text-amber-800 text-[11px] font-bold shrink-0 whitespace-nowrap"
                      >
                        ซูมดูจุด
                      </button>
                    </div>
                  )}

                  {stage5Step === 'done' && (
                    <div className="flex gap-2 pr-9">
                      <button
                        type="button"
                        onClick={replayStage5}
                        className="min-h-[46px] px-3.5 rounded-xl border border-slate-200 bg-slate-50 text-slate-700 text-xs font-bold flex items-center justify-center gap-1 active:scale-95 whitespace-nowrap"
                      >
                        <RefreshCw className="w-4 h-4" /> ทำใหม่
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowCertModal(true)}
                        className="flex-1 min-h-[46px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 active:scale-95"
                      >
                        <Award className="w-5 h-5" /> ดูใบประกาศนียบัตร
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      {/* COMPLETION CERTIFICATE MODAL */}
      {showCertModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="cert-modal-title"
          className="fixed inset-0 z-50 bg-slate-900/65 flex items-center justify-center p-4"
        >
          <div className="bg-white rounded-3xl max-w-md w-full p-6 text-center shadow-2xl border border-slate-200">
            <div className="w-16 h-16 rounded-2xl bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto mb-3">
              <Award className="w-10 h-10" />
            </div>
            <h2
              id="cert-modal-title"
              className="text-xl font-black text-slate-800"
            >
              ผ่านการอบรมครบทั้ง 5 ด่าน!
            </h2>
            <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
              คุณเข้าใจชิ้นส่วนภายใน ไส้กรอง 3 ขั้นตอน เส้นทางน้ำไหล การกดน้ำ 3 อุณหภูมิ และเซ็นเซอร์ของ{' '}
              <span className="font-bold text-sky-600">
                Coway CHP-264L Neo Plus
              </span>{' '}
              ครบถ้วนแล้ว
            </p>
            <div className="flex justify-center gap-1.5 my-4">
              {[1, 2, 3, 4, 5].map((s) => (
                <Star
                  key={s}
                  className="w-6 h-6 text-amber-400 fill-amber-400"
                />
              ))}
            </div>
            <button
              type="button"
              onClick={() => setShowCertModal(false)}
              className="w-full min-h-[46px] rounded-xl bg-sky-600 hover:bg-sky-700 text-white font-bold text-sm transition active:scale-95"
            >
              กลับไปสำรวจเครื่องต่อ
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
