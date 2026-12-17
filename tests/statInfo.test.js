import { describe, expect, it } from 'vitest';
import { STAT_INFO, statInfo } from '../src/engine/statInfo.js';
import { TARGET_STATS } from '../src/engine/targets.js';
import { computeStats } from '../src/engine/stats.js';

describe('stat descriptions', () => {
  it('describe every stat that has a target, plus aggression factor', () => {
    TARGET_STATS.forEach(({ key }) => expect(statInfo(key), key).not.toBeNull());
    expect(statInfo('aggressionFactor')).not.toBeNull();
  });

  it('give each a name, how it is counted and how to read it', () => {
    Object.values(STAT_INFO).forEach(info => {
      expect(info.name.length).toBeGreaterThan(0);
      expect(info.counts.length).toBeGreaterThan(20);
      expect(info.reading.length).toBeGreaterThan(20);
    });
  });

  it('spell out the abbreviations', () => {
    expect(statInfo('wtsd').name).toContain('Went To ShowDown');
    expect(statInfo('vpip').name).toContain('Voluntarily Put money In Pot');
  });

  it('return null for an unknown stat', () => {
    expect(statInfo('nope')).toBeNull();
  });

  it('no longer include 3-bet defense anywhere', () => {
    expect(statInfo('threeBetDefense')).toBeNull();
    expect(TARGET_STATS.map(t => t.key)).not.toContain('threeBetDefense');
    expect(computeStats([])).not.toHaveProperty('threeBetDefense');
  });
});
