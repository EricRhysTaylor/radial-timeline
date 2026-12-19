import { describe, expect, it } from 'vitest';
import { sceneTimeLabel } from './sceneTimeLabel';

describe('scene time header label', () => {
    it('shows clock timing and a derived end time', () => {
        const label = sceneTimeLabel('2085-04-13T03:12:00', '25 min');
        expect(label.when).toContain('3:12');
        expect(label.duration).toBe('25 min');
        expect(label.end).toContain('3:37');
        expect(label.dial).toEqual({ start: 192, end: 217 });
        expect(label.description).toContain('2085-04-13');
        expect(label.description).toContain('24-hour clock');
    });
    it('makes midnight rollover explicit', () => {
        expect(sceneTimeLabel('2085-04-13T23:50:00', '25 min').end).toContain('(2085-04-14)');
    });
    it('gives the start weekday apart from the clock time', () => {
        const when = '2085-04-21T17:00:00';
        const weekday = new Date(2085, 3, 21).toLocaleDateString([], { weekday: 'short' });
        const label = sceneTimeLabel(when, '31 hours');
        expect(label.day).toBe(weekday);
        expect(label.when).not.toContain(weekday);
        expect(label.dial).toEqual({ start: 1020, end: 1020 + 31 * 60 });
    });
    it.each(['2085', '2085-04', 'April 2085'])('preserves date precision for %s', when => {
        expect(sceneTimeLabel(when, '25 min')).toMatchObject({ when, day: '', dial: null, duration: '25 min', end: '' });
    });
    it('reads a date-only When as the scene date, with no clock or end time', () => {
        expect(sceneTimeLabel('1811-10-09', '3 hours')).toMatchObject({ when: 'Wed Oct 9, 1811', day: '', dial: null, duration: '3 hours', end: '' });
    });
    it.each(['1811-10-09', '1811/10/09', '10/9/1811', 'October 9, 1811', '9 October 1811'])('reads %s as the same day', when => {
        expect(sceneTimeLabel(when, undefined).when).toBe('Wed Oct 9, 1811');
    });
    it('leaves an empty Duration out of the bar and names it in the description', () => {
        const label = sceneTimeLabel('1811-10-09', undefined);
        expect(label.duration).toBe('');
        expect(label.description).toBe('When: 1811-10-09 · Duration: Not set');
        expect(sceneTimeLabel('2085-04-13T20:00:00', '')).toMatchObject({ duration: '', end: '', dial: { start: 1200, end: 1200 } });
    });
    it('preserves ongoing or unrecognized durations without calculating an end', () => {
        expect(sceneTimeLabel('2085-04-13T12:00:00', 'ongoing').end).toBe('');
        expect(sceneTimeLabel('2085-04-13T12:00:00', 'a while')).toMatchObject({ duration: 'a while', end: '' });
    });
    it('shows missing timing explicitly and preserves unparsed dates', () => {
        expect(sceneTimeLabel(undefined, undefined)).toMatchObject({ when: 'When not set', duration: '' });
        expect(sceneTimeLabel(undefined, '2 hours')).toMatchObject({ when: 'When not set', duration: '2 hours', end: '' });
        expect(sceneTimeLabel('tomorrow', '2 hours')).toMatchObject({ when: 'tomorrow', duration: '2 hours', dial: null });
    });
    it('handles zero duration and retains seconds', () => {
        expect(sceneTimeLabel('2085-04-13T12:00:15', 0)).toMatchObject({ duration: '0', end: expect.stringContaining('12:00:15') });
        expect(sceneTimeLabel('2085-04-13T12:00:15', '45 seconds').end).toContain('12:01');
    });
});
