// 1.12: the in-game timer overlay has a size setting (small / medium / large / extra large).
import { describe, expect, it } from 'vitest';
import { createDefaultData, normalizeData } from '../src/renderer/lib/journal';
import { overlayScale } from '../src/shared/model';

describe('overlay size', () => {
  it('defaults to medium', () => {
    expect(createDefaultData().settings.overlaySize).toBe('medium');
  });

  it('old journals get medium, and a saved size is kept', () => {
    const old = createDefaultData() as any;
    delete old.settings.overlaySize;
    expect(normalizeData(old).settings.overlaySize).toBe('medium');
    const big = createDefaultData();
    big.settings.overlaySize = 'xlarge';
    expect(normalizeData(big).settings.overlaySize).toBe('xlarge');
  });

  it('an unknown size falls back to medium', () => {
    const bad = createDefaultData() as any;
    bad.settings.overlaySize = 'huge';
    expect(normalizeData(bad).settings.overlaySize).toBe('medium');
    bad.settings.overlaySize = 'toString';
    expect(normalizeData(bad).settings.overlaySize).toBe('medium');
  });

  it('scales the overlay', () => {
    expect(overlayScale('small')).toBeLessThan(1);
    expect(overlayScale('medium')).toBe(1);
    expect(overlayScale('large')).toBeGreaterThan(1);
    expect(overlayScale('xlarge')).toBeGreaterThan(overlayScale('large'));
    expect(overlayScale(undefined)).toBe(1);
    expect(overlayScale('constructor')).toBe(1);
  });
});
