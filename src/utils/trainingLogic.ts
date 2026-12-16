import { DISPENSE_ORDERS, FILTERS_DATA } from '../data/trainingContent';
import type {
  DispenseType,
  FilterId,
  FilterSlot,
  InstalledFilters,
  KnobMode,
  SensorStatus,
} from '../types';

export interface FilterPickResult {
  status: 'ignored' | 'correct' | 'wrong';
  nextInstalled?: InstalledFilters;
  nextActiveSlot?: FilterSlot;
  completedStage2?: boolean;
  toastText?: string;
  toastType?: 'success' | 'error';
}

export function evaluateFilterPick(
  filterId: FilterId,
  activeSlot: FilterSlot,
  installedFilters: InstalledFilters
): FilterPickResult {
  if (Object.values(installedFilters).includes(filterId)) {
    return { status: 'ignored' };
  }

  const filterObj = FILTERS_DATA.find((f) => f.id === filterId);
  if (!filterObj) {
    return { status: 'ignored' };
  }

  if (filterObj.slot === activeSlot) {
    const nextInstalled: InstalledFilters = {
      ...installedFilters,
      [activeSlot]: filterId,
    };
    if (activeSlot < 3) {
      return {
        status: 'correct',
        nextInstalled,
        nextActiveSlot: (activeSlot + 1) as FilterSlot,
        completedStage2: false,
        toastText: `ถูกต้อง! ใส่ ${filterObj.name} ลงช่องที่ ${activeSlot} เรียบร้อย`,
        toastType: 'success',
      };
    }
    return {
      status: 'correct',
      nextInstalled,
      nextActiveSlot: activeSlot,
      completedStage2: true,
      toastText: 'เยี่ยมมาก! ประกอบไส้กรองครบ 3 ขั้นตอนแล้ว',
      toastType: 'success',
    };
  }

  const needed = FILTERS_DATA.find((f) => f.slot === activeSlot);
  return {
    status: 'wrong',
    toastText: needed ? needed.hint : 'ลองเลือกไส้กรองให้ตรงกับช่องที่กะพริบนะครับ',
    toastType: 'error',
  };
}

export interface DispenseAttemptResult {
  allowed: boolean;
  dispensingType?: DispenseType;
  activatePushSafety?: boolean;
  errorText?: string;
}

export function evaluateDispenseAttempt(params: {
  side: 'left' | 'right';
  forcePush?: boolean;
  stage4Done: boolean;
  cupFill: number;
  orderIdx: number;
  knobMode: KnobMode;
  coldSwitchOn: boolean;
  hotSwitchOn: boolean;
  pushSafetyHeld: boolean;
}): DispenseAttemptResult {
  const {
    side,
    forcePush = false,
    stage4Done,
    cupFill,
    orderIdx,
    knobMode,
    coldSwitchOn,
    hotSwitchOn,
    pushSafetyHeld,
  } = params;

  if (stage4Done || cupFill >= 100) {
    return { allowed: false };
  }

  const currentOrder = DISPENSE_ORDERS[orderIdx];
  if (!currentOrder) {
    return { allowed: false };
  }

  if (side === 'right') {
    if (currentOrder.id === 'hot') {
      return {
        allowed: false,
        errorText: 'ออเดอร์นี้เป็นน้ำร้อน ต้องใช้คันโยกซ้ายนะครับ',
      };
    }
    if (knobMode === 'cold' && !coldSwitchOn) {
      return {
        allowed: false,
        errorText: 'กรุณากดเปิด "สวิตช์น้ำเย็น" ก่อนกดน้ำเย็นนะครับ',
      };
    }
    if (currentOrder.id === 'ambient' && knobMode !== 'ambient') {
      return {
        allowed: false,
        errorText: 'ลูกค้าสั่งน้ำปกติ กรุณาบิดปุ่มขวาไปรูปหยดน้ำ 💧',
      };
    }
    if (currentOrder.id === 'cold' && knobMode !== 'cold') {
      return {
        allowed: false,
        errorText: 'ลูกค้าสั่งน้ำเย็น กรุณาบิดปุ่มขวาไปรูปเกล็ดหิมะ ❄',
      };
    }
    return {
      allowed: true,
      dispensingType: knobMode,
    };
  }

  if (currentOrder.id !== 'hot') {
    return {
      allowed: false,
      errorText: 'ออเดอร์นี้ไม่ใช่น้ำร้อน กรุณาใช้คันโยกขวาครับ',
    };
  }
  if (!hotSwitchOn) {
    return {
      allowed: false,
      errorText: 'กรุณากดเปิด "สวิตช์น้ำร้อน" ก่อนกดน้ำร้อนนะครับ',
    };
  }
  if (!pushSafetyHeld && !forcePush) {
    return {
      allowed: false,
      errorText: 'ระบบกันลวกทำงาน! ต้องกดปุ่ม PUSH ค้างพร้อมคันโยกซ้าย',
    };
  }

  return {
    allowed: true,
    dispensingType: 'hot',
    activatePushSafety: forcePush,
  };
}

// Stage 5 Sensor Status Text (Short, Natural Thai)
export function getSensorStatus(tankLevel: number): SensorStatus {
  if (tankLevel >= 92) {
    return {
      color: 'bg-red-50 border-red-200 text-red-700',
      title: 'เซ็นเซอร์น้ำล้น (สีเทาบน) ทำงาน!',
      desc: 'ตัดน้ำเข้าทันที เพื่อป้องกันน้ำล้นออกจากเครื่อง',
    };
  }
  if (tankLevel >= 70) {
    return {
      color: 'bg-purple-50 border-purple-200 text-purple-700',
      title: 'เซ็นเซอร์น้ำเต็ม (สีม่วงกลาง) ทำงาน!',
      desc: 'น้ำเต็มถัง พร้อมใช้งานน้ำร้อนและน้ำเย็นเต็มที่',
    };
  }
  if (tankLevel >= 25) {
    return {
      color: 'bg-sky-50 border-sky-200 text-sky-700',
      title: 'เซ็นเซอร์น้ำต่ำ (สีขาวล่าง) ทำงาน!',
      desc: 'อนุญาตให้ระบบน้ำร้อน-เย็นเริ่มทำงานได้ (กันเครื่องไหม้)',
    };
  }
  return {
    color: 'bg-slate-50 border-slate-200 text-slate-600',
    title: 'ระดับน้ำต่ำกว่าเกณฑ์',
    desc: 'ระบบน้ำร้อน-เย็นยังไม่ทำงาน จนกว่าน้ำจะแตะเซ็นเซอร์สีขาวล่าง',
  };
}
