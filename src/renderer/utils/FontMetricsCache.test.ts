import { afterEach, expect, it, vi } from 'vitest';
import { clearFontMetricsCaches, getNumberSquareWidthFromCache } from './FontMetricsCache';
import { generateNumberSquareGroup } from '../../utils/numberSquareHelpers';

afterEach(() => {
    clearFontMetricsCaches();
    vi.unstubAllGlobals();
});

it('fits four tabular digits and scales both side margins with the label', () => {
    const text = {
        style: { fontSize: '' },
        getComputedTextLength: vi.fn(() => parseFloat(text.style.fontSize) * 0.64)
    };
    const svg = { setAttribute: vi.fn(), classList: { add: vi.fn() }, appendChild: vi.fn() };
    vi.stubGlobal('activeDocument', {
        win: { createSvg: (tag: string) => tag === 'svg' ? svg : text },
        body: { appendChild: vi.fn(), removeChild: vi.fn() }
    });
    const width = getNumberSquareWidthFromCache('1000');
    expect(text.style).toMatchObject({ fontSize: '16px', fontVariantNumeric: 'tabular-nums', fontWeight: '700' });
    expect((width - 4 * 16 * 0.64) / 2).toBeCloseTo(3.5);
    const calls = text.getComputedTextLength.mock.calls.length;
    expect(getNumberSquareWidthFromCache('1000', 1.5)).toBeCloseTo(width * 1.5);
    expect(text.getComputedTextLength).toHaveBeenCalledTimes(calls);
    const group = generateNumberSquareGroup(0, 0, { width, height: 18 }, 'rt-number-square', 's', '1000', 'rt-number-text');
    expect(group).toContain('dominant-baseline="alphabetic"');
    expect(group).toContain('dy="0.36em"');
});
