import { describe, expect, it } from 'vitest';
import { resolveSceneTime, scanSceneTime } from '../sceneTime/model';
import { elapsedSummary } from './SceneTimeHeader';

describe('scene time title-bar summary', () => {
    const when = '1881-03-04T17:00:00';
    const summary = (text: string) => elapsedSummary(resolveSceneTime(scanSceneTime(text), {}, when));

    it('counts one unreviewed phrase as "1 cue"', () => {
        expect(summary('Three hours later the ferry docked.')).toMatch(/ · 1 cue$/);
    });
    it('counts several unreviewed phrases as cues', () => {
        expect(summary('Forty-five minutes later the lamps came on.\n\nThree hours later the ferry docked.'))
            .toBe('Elapsed ~3h 45m · Written to ~8:45p · 2 cues');
    });
    it('leaves the count out once every phrase is decided', () => {
        const scan = scanSceneTime('Three hours later the ferry docked.');
        const snapshot = resolveSceneTime(scan, { [scan.cues[0].key]: { action: 'add', minutes: 180 } }, when);
        expect(elapsedSummary(snapshot)).not.toMatch(/cue/);
    });
});
