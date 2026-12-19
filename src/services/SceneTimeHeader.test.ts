import { describe, expect, it } from 'vitest';
import { resolveSceneTime, scanSceneTime, type TimeDecision } from '../sceneTime/model';
import { sceneTimeLabel } from '../utils/sceneTimeLabel';
import { dialArc, sceneTimeBadge } from './SceneTimeHeader';

const when = '1881-03-04T17:00:00';
const badge = (text: string, duration?: string, decide: (keys: string[]) => Record<string, TimeDecision> = () => ({})) => {
    const scan = scanSceneTime(text);
    return sceneTimeBadge(sceneTimeLabel(when, duration), resolveSceneTime(scan, decide(scan.cues.map(cue => cue.key)), when, duration));
};
const ferry = 'Forty-five minutes later the lamps came on.\n\nThree hours later the ferry docked.';

describe('scene time title bar without a Duration', () => {
    it('counts one unreviewed phrase as "1 cue"', () => {
        expect(badge('Three hours later the ferry docked.').detail).toMatch(/ · 1 cue$/);
    });
    it('writes the elapsed total, where the writing has reached and the cues as words', () => {
        const drawn = badge(ferry);
        expect(drawn.meter).toBeNull();
        expect(drawn.figure).toBe('Elapsed ~3h 45m');
        expect(drawn.detail).toBe('Written to ~8:45p · 2 cues');
        expect(drawn.timing).toBeNull();
    });
    it('leaves the count out once every phrase is decided', () => {
        expect(badge('Three hours later the ferry docked.', undefined, ([key]) => ({ [key]: { action: 'add', minutes: 180 } })).detail).toBe('Written to 8p');
    });
    it('keeps the Duration and planned end as words when no cue snapshot exists', () => {
        const drawn = sceneTimeBadge(sceneTimeLabel(when, '6 hours'), null);
        expect(drawn.figure).toMatch(/^6 hours → 11:00/);
        expect(drawn.meter).toBeNull();
    });
});

describe('scene time title bar with a Duration', () => {
    it('fills the meter with confirmed time and marks a scene that fits its Duration', () => {
        const drawn = badge(ferry, '4 hours', ([first, second]) => ({ [first]: { action: 'add', minutes: 45 }, [second]: { action: 'add', minutes: 180 } }));
        expect(drawn.meter).toEqual({ confirmed: 0.9375, estimated: 0.9375, over: false });
        expect(drawn).toMatchObject({ figure: '3h 45m', of: 'of 4 hours' });
        expect(drawn.end).toMatch(/^9:00/);
        expect(drawn.detail).toBe('');
        expect(drawn.timing).toBe('match');
    });
    it('draws unconfirmed cues as the estimated share and counts them', () => {
        const drawn = badge(ferry, '6 hours', ([first]) => ({ [first]: { action: 'add', minutes: 45 } }));
        expect(drawn.meter).toEqual({ confirmed: 0.125, estimated: 0.625, over: false });
        expect(drawn).toMatchObject({ figure: '~3h 45m', of: 'of 6 hours' });
        expect(drawn.detail).toBe('1 cue');
        expect(drawn.timing).toBeNull();
    });
    it('holds the check mark back while a phrase is still unreviewed, even when the estimate fits', () => {
        const drawn = badge(ferry, '4 hours', ([first]) => ({ [first]: { action: 'add', minutes: 45 } }));
        expect(drawn.meter).toEqual({ confirmed: 0.1875, estimated: 0.9375, over: false });
        expect(drawn.timing).toBeNull();
    });
    it('shows the Duration alone until a cue counts', () => {
        const drawn = badge('The ferry docked.', '6 hours');
        expect(drawn.meter).toEqual({ confirmed: 0, estimated: 0, over: false });
        expect(drawn).toMatchObject({ figure: '6 hours', of: '' });
    });
    it('asks to check timing when unconfirmed cues run past the Duration, and says where the writing reached', () => {
        const drawn = badge(ferry, '75 minutes');
        expect(drawn.meter).toEqual({ confirmed: 0, estimated: 1, over: true });
        expect(drawn).toMatchObject({ figure: '~3h 45m', of: 'of 75 minutes' });
        expect(drawn.detail).toBe('→ ~8:45p · 2 cues');
        expect(drawn.timing).toBe('check');
        expect(drawn.description).toContain('Check timing: Unconfirmed time cues run past the declared 1h 15m duration.');
    });
    it('asks to review timing once confirmed time runs past the Duration', () => {
        const drawn = badge(ferry, '75 minutes', ([first, second]) => ({ [first]: { action: 'add', minutes: 45 }, [second]: { action: 'add', minutes: 180 } }));
        expect(drawn.meter).toEqual({ confirmed: 1, estimated: 1, over: true });
        expect(drawn.timing).toBe('review');
        expect(drawn.description).toMatch(/Review timing\.$/);
    });
    it('names where the writing has reached in the hover text even when the bar leaves it out', () => {
        expect(badge(ferry, '6 hours').description).toContain('Written to ~8:45p');
    });
});

describe('scene time dial', () => {
    it('puts noon at the top and runs clockwise, so 6 PM is at the right', () => {
        expect(dialArc(720, 1080)).toBe('M12.00 2.00A10 10 0 0 1 22.00 12.00');
    });
    it('marks a 75-minute evening scene on the lower right', () => {
        expect(dialArc(19 * 60, 19 * 60 + 75)).toBe('M21.66 14.59A10 10 0 0 1 20.31 17.56');
    });
    it('keeps a scene with no Duration visible as a short mark', () => {
        expect(dialArc(0, 0)).toBe('M12.00 22.00A10 10 0 0 1 9.58 21.70');
    });
    it('circles the dial once for a scene of a day or more', () => {
        expect(dialArc(720, 720 + 16 * 525600)).toMatch(/^M12\.00 2\.00A10 10 0 1 1 11\.98 2\.00$/);
    });
    it('draws no dial without a clock time', () => {
        expect(sceneTimeBadge(sceneTimeLabel('1811-10-09', '3 hours'), null).dial).toBeNull();
    });
});
