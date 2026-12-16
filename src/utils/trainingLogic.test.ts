import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateDispenseAttempt,
  evaluateFilterPick,
  getSensorStatus,
} from './trainingLogic';
import type { InstalledFilters } from '../types';

test('Stage 2 filter assembly enforces exact 1 -> 2 -> 3 order', () => {
  const empty: InstalledFilters = { 1: null, 2: null, 3: null };

  // Wrong filter for slot 1 returns hint
  const wrong1 = evaluateFilterPick('ro', 1, empty);
  assert.equal(wrong1.status, 'wrong');
  assert.equal(wrong1.toastType, 'error');
  assert.ok(wrong1.toastText?.includes('Neo Sense Filter'));

  // Correct slot 1: neo
  const ok1 = evaluateFilterPick('neo', 1, empty);
  assert.equal(ok1.status, 'correct');
  assert.equal(ok1.nextActiveSlot, 2);
  assert.equal(ok1.completedStage2, false);
  assert.deepEqual(ok1.nextInstalled, { 1: 'neo', 2: null, 3: null });

  // Picking already installed filter is ignored
  const dup = evaluateFilterPick('neo', 2, ok1.nextInstalled!);
  assert.equal(dup.status, 'ignored');

  // Correct slot 2: ro
  const ok2 = evaluateFilterPick('ro', 2, ok1.nextInstalled!);
  assert.equal(ok2.status, 'correct');
  assert.equal(ok2.nextActiveSlot, 3);
  assert.equal(ok2.completedStage2, false);

  // Correct slot 3: plus completes stage 2
  const ok3 = evaluateFilterPick('plus', 3, ok2.nextInstalled!);
  assert.equal(ok3.status, 'correct');
  assert.equal(ok3.completedStage2, true);
  assert.deepEqual(ok3.nextInstalled, { 1: 'neo', 2: 'ro', 3: 'plus' });
});

test('Stage 4 dispensing validates switches, rotary knob, and hot safety lock', () => {
  // Order 0 (ambient): right lever with ambient knob succeeds
  const ambOk = evaluateDispenseAttempt({
    side: 'right',
    stage4Done: false,
    cupFill: 0,
    orderIdx: 0,
    knobMode: 'ambient',
    coldSwitchOn: false,
    hotSwitchOn: false,
    pushSafetyHeld: false,
  });
  assert.equal(ambOk.allowed, true);
  assert.equal(ambOk.dispensingType, 'ambient');

  // Order 1 (cold): fails if cold switch is OFF
  const coldNoSwitch = evaluateDispenseAttempt({
    side: 'right',
    stage4Done: false,
    cupFill: 0,
    orderIdx: 1,
    knobMode: 'cold',
    coldSwitchOn: false,
    hotSwitchOn: false,
    pushSafetyHeld: false,
  });
  assert.equal(coldNoSwitch.allowed, false);
  assert.ok(coldNoSwitch.errorText?.includes('สวิตช์น้ำเย็น'));

  // Order 1 (cold): succeeds when cold switch ON and knob set to cold
  const coldOk = evaluateDispenseAttempt({
    side: 'right',
    stage4Done: false,
    cupFill: 0,
    orderIdx: 1,
    knobMode: 'cold',
    coldSwitchOn: true,
    hotSwitchOn: false,
    pushSafetyHeld: false,
  });
  assert.equal(coldOk.allowed, true);
  assert.equal(coldOk.dispensingType, 'cold');

  // Order 2 (hot): fails without hot switch ON
  const hotNoSwitch = evaluateDispenseAttempt({
    side: 'left',
    forcePush: true,
    stage4Done: false,
    cupFill: 0,
    orderIdx: 2,
    knobMode: 'ambient',
    coldSwitchOn: false,
    hotSwitchOn: false,
    pushSafetyHeld: false,
  });
  assert.equal(hotNoSwitch.allowed, false);
  assert.ok(hotNoSwitch.errorText?.includes('สวิตช์น้ำร้อน'));

  // Order 2 (hot): fails without PUSH safety lock
  const hotNoPush = evaluateDispenseAttempt({
    side: 'left',
    forcePush: false,
    stage4Done: false,
    cupFill: 0,
    orderIdx: 2,
    knobMode: 'ambient',
    coldSwitchOn: false,
    hotSwitchOn: true,
    pushSafetyHeld: false,
  });
  assert.equal(hotNoPush.allowed, false);
  assert.ok(hotNoPush.errorText?.includes('PUSH'));

  // Order 2 (hot): succeeds with hot switch ON + forcePush
  const hotOk = evaluateDispenseAttempt({
    side: 'left',
    forcePush: true,
    stage4Done: false,
    cupFill: 0,
    orderIdx: 2,
    knobMode: 'ambient',
    coldSwitchOn: false,
    hotSwitchOn: true,
    pushSafetyHeld: false,
  });
  assert.equal(hotOk.allowed, true);
  assert.equal(hotOk.dispensingType, 'hot');
  assert.equal(hotOk.activatePushSafety, true);
});

test('Stage 5 sensor status activates exact thresholds at 25%, 70%, and 92%', () => {
  assert.ok(getSensorStatus(0).title.includes('ต่ำกว่าเกณฑ์'));
  assert.ok(getSensorStatus(24).title.includes('ต่ำกว่าเกณฑ์'));
  assert.ok(getSensorStatus(25).title.includes('สีขาวล่าง'));
  assert.ok(getSensorStatus(69).title.includes('สีขาวล่าง'));
  assert.ok(getSensorStatus(70).title.includes('สีม่วงกลาง'));
  assert.ok(getSensorStatus(91).title.includes('สีม่วงกลาง'));
  assert.ok(getSensorStatus(92).title.includes('สีเทาบน'));
  assert.ok(getSensorStatus(100).title.includes('สีเทาบน'));
});
