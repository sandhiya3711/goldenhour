import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeCrashWindow,
  buildDemoScenarioWindow,
} from '../shared/crashDetection.ts';

describe('Multi-sensor crash detection algorithm', () => {
  it('triggers confirmation for correlated high-G impact + rotation + tilt + GPS speed drop during active ride', () => {
    const input = buildDemoScenarioWindow('CRASH');
    const res = analyzeCrashWindow(input);

    assert.equal(res.classification, 'POSSIBLE_CRASH');
    assert.equal(res.shouldTriggerConfirmation, true);
    assert.ok(res.confidenceScore >= 68, `Expected >=68, got ${res.confidenceScore}`);
  });

  it('does NOT trigger when active ride is false', () => {
    const input = buildDemoScenarioWindow('CRASH');
    const res = analyzeCrashWindow({ ...input, activeRide: false });

    assert.equal(res.classification, 'IDLE');
    assert.equal(res.shouldTriggerConfirmation, false);
  });

  it('distinguishes phone drop (free-fall while stationary) from real crash', () => {
    const input = buildDemoScenarioWindow('PHONE_DROP');
    const res = analyzeCrashWindow(input);

    assert.equal(res.classification, 'PHONE_DROP');
    assert.equal(res.shouldTriggerConfirmation, false);
    assert.equal(res.metrics.freeFallDetected, true);
  });

  it('distinguishes road pothole (vertical impulse, speed maintained) from real crash', () => {
    const input = buildDemoScenarioWindow('ROAD_POTHOLE');
    const res = analyzeCrashWindow(input);

    assert.equal(res.classification, 'ROAD_POTHOLE');
    assert.equal(res.shouldTriggerConfirmation, false);
  });

  it('distinguishes normal braking and sudden turns from crashes', () => {
    const braking = analyzeCrashWindow(buildDemoScenarioWindow('NORMAL_BRAKING'));
    assert.equal(braking.classification, 'NORMAL_BRAKING');
    assert.equal(braking.shouldTriggerConfirmation, false);

    const turn = analyzeCrashWindow(buildDemoScenarioWindow('SUDDEN_TURN'));
    assert.equal(turn.classification, 'SUDDEN_TURN');
    assert.equal(turn.shouldTriggerConfirmation, false);
  });
});
