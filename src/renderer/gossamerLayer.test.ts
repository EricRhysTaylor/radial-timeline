import { describe, expect, it, vi } from 'vitest';
import type { TimelineItem } from '../types';
import { getRunColorWithSaturation } from '../utils/colour';
import type { GossamerBeat } from '../utils/gossamer';
import { renderGossamerLayer } from './gossamerLayer';

const polar = { innerRadius: 60, outerRadius: 210 };
const settings = { publishStageColors: { Zero: '#4080c0' } };

function wheel() {
  const tokens: Record<string, string> = {
    '--rt-gossamer-dot-historical': '5px',
    '--rt-color-muted-gray': '#818181',
    '--rt-gossamer-error-color': '#ff4444',
    '--rt-gossamer-band-opacity': '0.45'
  };
  const getPropertyValue = vi.fn((key: string) => tokens[key] ?? '');
  const getComputedStyle = vi.fn(() => ({ getPropertyValue }));
  // SAFE: Only the wheel's root and its window's computed style are used.
  const doc = { documentElement: {}, defaultView: { getComputedStyle } } as unknown as Document;
  return { doc, getComputedStyle, getPropertyValue, tokens };
}

function notes(count: number): TimelineItem[] {
  return Array.from({ length: count }, (_, i) => ({
    itemType: 'Beat', title: (i + 1) + ' Beat ' + (i + 1), path: 'Notes/Beat ' + (i + 1) + '.md'
  })) as TimelineItem[];
}

describe('Gossamer layer', () => {
  it('reads each token once per draw and refreshes it on the next draw', () => {
    const { doc, getComputedStyle, getPropertyValue, tokens } = wheel();
    const beats: GossamerBeat[] = Array.from({ length: 20 }, (_, i) => ({
      beat: 'Beat ' + (i + 1), score: 20 + i * 3, status: 'present', range: { min: 25, max: 70 }
    }));
    const history = Array.from({ length: 4 }, (_, j) => ({
      label: 'History', runIndex: j + 1,
      points: beats.map(({ beat, score }, i) => ({ beat, score: i % 6 === 0 ? 0 : Number(score) + j * 2 }))
    }));
    const find = vi.spyOn(beats, 'find');
    const draw = () => renderGossamerLayer(doc, notes(20), {
      settings, _gossamerLastRun: { beats }, _gossamerHistoricalRuns: history, _gossamerHasAnyScores: true
    }, polar, 190);
    const svg = draw();
    expect(getComputedStyle).toHaveBeenCalledTimes(1);
    const reads = getPropertyValue.mock.calls.map(([name]) => name);
    expect(new Set(reads).size).toBe(reads.length);
    expect(reads.length).toBeLessThanOrEqual(5);
    expect(find).not.toHaveBeenCalled();
    expect(svg.match(/class="rt-gossamer-dot-historical"/g)).toHaveLength(80);
    expect(svg.match(/class="rt-gossamer-ideal-range"/g)).toHaveLength(20);
    expect(svg).not.toMatch(/class="rt-gossamer-ideal-range"[^>]*stroke-width/);
    expect(svg).toMatch(/class="rt-gossamer-band"[^>]*fill-opacity="0.45"/);
    expect(svg).toContain('r="5px" fill="#ff4444"');
    expect(svg).toContain('r="5px" fill="#818181"');
    expect(svg).toContain('data-path="Notes%2FBeat%201.md"');
    tokens['--rt-gossamer-dot-historical'] = '7px';
    expect(draw()).toContain('r="7px" fill="#818181"');
  });

  it('keeps lone dots and their stage saturation in paint order, skipping unknown beats', () => {
    const { doc } = wheel();
    const history = ['Zero', undefined, 'Zero'].map((stage, i) => ({
      stage, label: 'History', runIndex: i + 1, points: [{ beat: 'Beat 1', score: 40 }, { beat: 'Gone', score: 70 }]
    }));
    const svg = renderGossamerLayer(doc, notes(1), {
      settings, _gossamerLastRun: { beats: [] }, _gossamerHistoricalRuns: history
    }, polar);
    expect(svg).not.toContain('rt-gossamer-overlay');
    expect(svg).not.toContain('Gone');
    expect([...svg.matchAll(/<circle [^>]*fill="([^"]+)"/g)].map(match => match[1])).toEqual([
      getRunColorWithSaturation('#4080c0', 1, 2), '#818181', getRunColorWithSaturation('#4080c0', 0, 2)
    ]);
  });

  it('keeps the first range and last numeric score, and only marks gaps once scores exist', () => {
    const { doc } = wheel();
    const beats: GossamerBeat[] = [
      { beat: 'Beat 1', status: 'present', score: 25, range: { min: 10, max: 55 } },
      { beat: 'Beat 1', status: 'present', score: 60 },
      { beat: 'Beat 2', status: 'outlineOnly' }
    ];
    const draw = () => renderGossamerLayer(doc, notes(2), {
      settings, _gossamerLastRun: { beats }, _gossamerHasAnyScores: beats.length > 1
    }, polar);
    const svg = draw();
    expect(svg).toContain('data-beat="Beat 1" data-score="60"');
    expect(svg).toContain('rt-above-range');
    expect(svg).toContain('data-beat="Beat 2" data-score="0"');
    beats.splice(0, 2);
    expect(draw()).not.toContain('rt-gossamer-score-text');
  });
});
