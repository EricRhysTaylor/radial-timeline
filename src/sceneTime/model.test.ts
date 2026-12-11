import { describe, expect, it } from 'vitest';
import { clockBefore, clockOfDay, cueMarkerLabel, cueState, elapsedLabel, maskNonProse, parseClockText, resolveSceneTime, scanSceneTime, storyClockLabel, type TimeDecision } from './model';

const weekday = (date: string): string => new Date(`${date}T12:00:00`).toLocaleDateString([], { weekday: 'short' });
const monthDay = (date: string): string => new Date(`${date}T12:00:00`).toLocaleDateString([], { month: 'short', day: 'numeric' });

describe('scene time clock: a scene shaped like Eric\'s "2 Repairing Char" (2026-12-01 bug)', () => {
    // When 9 pm; a vague "Ninety minutes to the concert" showed +90m but the clock stayed on 9p to the end.
    const source = [
        'The fire had burned low when Holmes set down his pipe.',
        '“You have been watching the clock,” he said.',
        'Ninety minutes to the concert. The clock on the mantel ticked.',
        'Holmes fetched his violin, then thought better of it.',
        'A second later, a knock came at the door.',
        'Then the cab, and then a week in which every paper carried the story.',
    ].join('\n\n');
    const snapshot = resolveSceneTime(scanSceneTime(source), {}, '2085-03-31T21:00:00', '35 min');
    it('moves the clock past every key that shows an amount', () => {
        expect(snapshot.cues.map(cue => [cueMarkerLabel(cue), cue.clockLabel])).toEqual([
            ['+90m', '10:30p'], ['+1s', '10:30p'], ['+1wk', `${monthDay('2085-04-07')} 10:30p`],
        ]);
        for (const cue of snapshot.cues) {
            if (cueMarkerLabel(cue)?.startsWith('+') && (cue.suggestedMinutes ?? 0) >= 1) expect(cue.clockMoves).toBe(true);
        }
    });
    it('carries the moved clock to the paragraphs after it', () => {
        expect(clockBefore(snapshot, 0)).toEqual({ label: '9p', estimated: false });
        expect(clockBefore(snapshot, 6)).toEqual({ label: '10:30p', estimated: true });
        expect(snapshot.clock).toMatchObject({ startLabel: '9p', endEstimated: true });
    });
    it('names the start day and year for the first tick', () => {
        const expected = new Date('2085-03-31T12:00:00').toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }).replace(/,/g, '');
        expect(snapshot.clock.startDateLabel).toBe(expected);
        expect(snapshot.clock.startDateLabel).toContain('2085');
        expect(resolveSceneTime(scanSceneTime('Prose.'), {}, undefined).clock.startDateLabel).toBeNull();
    });
    it('names the end time and the actual end day for the end row (Eric, 2026-12-03)', () => {
        const day = (date: string): string => new Date(`${date}T12:00:00`).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }).replace(/,/g, '');
        // "a week in which every paper carried the story" ends the scene a week after its When.
        expect(snapshot.clock).toMatchObject({ endTimeLabel: '10:30p', endDateLabel: day('2085-04-07'), endEstimated: true });
        const pastMidnight = resolveSceneTime(scanSceneTime('They talked.\n\nThree hours later the fire was out.'), {}, '2085-03-31T22:00:00');
        expect(pastMidnight.clock).toMatchObject({ endTimeLabel: '1a', endDateLabel: day('2085-04-01') });
        const noTime = resolveSceneTime(scanSceneTime('Prose.'), {}, '2085-03-31');
        expect(noTime.clock).toMatchObject({ endTimeLabel: null, endDateLabel: day('2085-03-31') });
        expect(resolveSceneTime(scanSceneTime('Prose.'), {}, undefined).clock).toMatchObject({ endTimeLabel: null, endDateLabel: null });
    });
});

describe('scene time clock: dialogue and spelled-out hours (Eric, 2026-12-01)', () => {
    it('leaves the clock alone for times spoken in dialogue until the author confirms one', () => {
        const scan = scanSceneTime('By eleven, Holmes had found the line.\n\n“Lunch at noon?” Watson asked. “We leave in two hours.”\n\nForty minutes later they ate.');
        const snapshot = resolveSceneTime(scan, {}, '2026-12-01T09:00:00');
        expect(snapshot.cues.map(cue => [cue.quote, !!cue.dialogue])).toEqual([['By eleven', false], ['noon', true], ['in two hours', true], ['Forty minutes later', false]]);
        expect(snapshot.cues.map(cue => cue.clockLabel)).toEqual(['11a', undefined, undefined, '11:40a']);
        expect(snapshot.estimated).toBe(40);
        const noon = scan.cues[1];
        const confirmed = resolveSceneTime(scan, { [noon.key]: { action: 'clock', minutes: 720 } }, '2026-12-01T09:00:00');
        expect(confirmed.cues.map(cue => cue.clockLabel)).toEqual(['11a', '12p', undefined, '12:40p']);
    });
    it('reads a spelled-out hour, taking whichever one comes next', () => {
        const labels = (text: string, when: string) => resolveSceneTime(scanSceneTime(text), {}, when).cues.map(cue => [cueMarkerLabel(cue), cue.clockLabel]);
        expect(labels('At nine sharp, Mara badged in.', '2026-12-01T08:30:00')).toEqual([['9a', '9a']]);
        expect(labels('At nine sharp, Mara badged in.', '2026-12-01T15:00:00')).toEqual([['9p', '9p']]);
        expect(labels('They met at half nine. The bell rang at nine in the evening.', '2026-12-01T08:00:00')).toEqual([['9:30a', '9:30a'], ['9p', '9p']]);
        expect(labels('She left before ten.', '2026-12-01T08:00:00')).toEqual([['10a', '10a']]);
        expect(labels('By eleven o’clock everything was ready.', '2026-12-01T08:00:00')).toEqual([['11a', '11a']]);
        // No clock to follow: the morning for 7 to 11, otherwise the afternoon or evening.
        expect(labels('At nine sharp, Mara badged in. At two, she ate.', '2026-12-01')).toEqual([['9a', '9a'], ['2p', '2p']]);
    });
    it('does not read a count as an hour', () => {
        expect(scanSceneTime('She smiled at two people. He arrived at one point. They voted by nine votes.').cues).toHaveLength(0);
    });
});

// Ported from Community's lib/scene-time.test.ts (PR 345, 2026-12-09), with the same sentences.
// Eric, 2026-12-06 and 2026-12-09: in The Salt Clock's scene 3 (story time starts at 6:15a) "half past seven",
// "twenty to seven" and "At nine" made no mark, and "a quarter past six" read as 6 in the evening.
describe('scene time clock: spoken clock times (Community first, 2026-12-09)', () => {
    const saltClock = '2026-12-01T06:15:00';
    const clockAt = (text: string, start = saltClock) => resolveSceneTime(scanSceneTime(text), {}, start).cues.map(cue => [cue.quote, cueMarkerLabel(cue), cue.clockLabel]);
    const clockQuotes = (text: string) => scanSceneTime(text).cues.filter(cue => cue.kind === 'clock').map(cue => cue.quote);
    const nextDay = weekday('2026-12-02');

    it('reads half past, quarter to and minutes to or past an hour', () => {
        expect(clockAt('At half past seven the ferry left.')).toEqual([['half past seven', '7:30a', '7:30a']]);
        expect(clockAt('She was on the quay by half seven.')).toEqual([['half seven', '7:30a', '7:30a']]);
        expect(clockAt('By quarter to eight the tide had turned.')).toEqual([['quarter to eight', '7:45a', '7:45a']]);
        expect(clockAt('It was twenty to seven when Ada woke.')).toEqual([['twenty to seven', '6:40a', '6:40a']]);
        expect(clockAt('The church clock struck ten past nine.')).toEqual([['ten past nine', '9:10a', '9:10a']]);
        expect(clockAt('At five and twenty past four she rang the bell.')).toEqual([['five and twenty past four', '4:25p', '4:25p']]);
        expect(clockAt('It was twenty-five minutes to eight, and raining.')).toEqual([['twenty-five minutes to eight', '7:35a', '7:35a']]);
        expect(clockAt('At ten to midnight the lamps went out.')).toEqual([['ten to midnight', '11:50p', '11:50p']]);
    });

    it('a quarter past six is the next 6:15 after the story clock, not the evening one', () => {
        expect(clockAt('The bell rang at a quarter past six.')).toEqual([['a quarter past six', '6:15a', '6:15a']]);
        expect(clockAt('It was a quarter past six when we left Baker Street.')).toEqual([['a quarter past six', '6:15a', '6:15a']]);
        // Once 6:15 in the morning has passed, the next one is the evening's.
        expect(clockAt('The bell rang at a quarter past six.', '2026-12-01T07:00:00')).toEqual([['a quarter past six', '6:15p', '6:15p']]);
        expect(clockAt('It was half past seven in the evening.')).toEqual([['half past seven in the evening', '7:30p', '7:30p']]);
    });

    // Code review 2026-12-09 (CR-2026-12-09): "am" was dropped after a spoken clock time, and a coin handed "to one kid" read as 12:45.
    it('keeps a.m. or p.m. after a spoken clock time', () => {
        expect(clockAt('The bell rang at a quarter past 9 am.', '2026-12-01T13:00:00')).toEqual([['a quarter past 9 am', '9:15a', `${nextDay} 9:15a`]]);
        expect(clockAt('It was ten past 6 pm when she left.')).toEqual([['ten past 6 pm', '6:10p', '6:10p']]);
        expect(clockAt('It was ten past 6pm when she left.')).toEqual([['ten past 6pm', '6:10p', '6:10p']]);
        expect(clockAt('They met at a quarter to 1 p.m. on the quay.')).toEqual([['a quarter to 1 p.m', '12:45p', '12:45p']]);
        expect(clockAt('It was a quarter to 12 am.')).toEqual([['a quarter to 12 am', '11:45p', '11:45p']]);
        expect(clockAt('They left at nine pm.')).toEqual([['at nine pm', '9p', '9p']]);
    });

    it('does not read a coin handed to someone as a quarter to an hour', () => {
        expect(clockQuotes('He handed a quarter to one kid and a dime to the other.')).toEqual([]);
        expect(clockQuotes('She gave a quarter to two boys outside.')).toEqual([]);
        expect(clockAt('It was a quarter to one when she woke.')).toEqual([['a quarter to one', '12:45p', '12:45p']]);
        expect(clockAt('A quarter to nine, she thought.')).toEqual([['A quarter to nine', '8:45a', '8:45a']]);
        // A day word after the hour still makes it a time (code review 2026-12-11).
        expect(clockQuotes('The train left a quarter to nine yesterday.')).toEqual(['a quarter to nine']);
        expect(clockQuotes('We sail at ten to six tomorrow.')).toEqual(['ten to six']);
        // After a colon, as 8.10.0 read it (release review 2026-12-11).
        expect(clockQuotes('He checked his watch: a quarter to nine already.')).toEqual(['a quarter to nine']);
    });

    it('reads an hour after at or by, and a clock time without a.m. or p.m.', () => {
        expect(clockAt('At nine the ferry docked.')).toEqual([['At nine', '9a', '9a']]);
        expect(clockAt('By eight the market had opened.')).toEqual([['By eight', '8a', '8a']]);
        expect(clockAt('They met at 7:30 on the quay.')).toEqual([['7:30', '7:30a', '7:30a']]);
        expect(clockAt('They met at 7:30 on the quay.', '2026-12-01T12:00:00')).toEqual([['7:30', '7:30p', '7:30p']]);
        expect(clockAt('The tower clock showed 7 o\'clock.')).toEqual([['7 o\'clock', '7a', '7a']]);
    });

    it('keeps the clock running forward through a scene of spoken clock times', () => {
        const scene = ['At a quarter past six Ada woke.', 'It was twenty to seven when she found the boat.',
            'At half past seven the ferry left.', 'At nine the ferry docked.', 'She was home by eight.'].join('\n\n');
        expect(clockAt(scene).map(([, , clock]) => clock)).toEqual(['6:15a', '6:40a', '7:30a', '9a', '8p']);
    });

    it('leaves the clock alone for a clock phrase in dialogue', () => {
        const snapshot = resolveSceneTime(scanSceneTime('“Meet me at half past seven,” Ada said.\n\nTwenty minutes later she left.'), {}, saltClock);
        expect(snapshot.cues.map(cue => [cue.quote, !!cue.dialogue, cue.clockLabel])).toEqual([['half past seven', true, undefined], ['Twenty minutes later', false, '6:35a']]);
    });

    it('does not read words that only look like a time', () => {
        const text = ['Half the night was gone.', 'A quarter of the town came out.', 'Nine of them stayed.', 'Five to ten people waited.',
            'The odds were ten to one.', 'It rained from five to ten.', 'At two people a table, they sat.', 'She ate half one and kept the rest.',
            'Only a quarter of nine applicants passed.', 'Ten past nine people had signed.', 'It took ten to twelve hours.',
            // From Community's 2026-12-09 code review.
            'The vote was five to four.', 'At Seven Dials the crowd thinned.', 'At one with the sea, she floated.',
            'At one in four houses the lamps were lit.'].join(' ');
        expect(clockQuotes(text)).toEqual([]);
    });

    // From Community's 2026-12-09 code review: a phrase that can't be a time of day must not stop the clock.
    it('leaves the clock running after a phrase that is not a time of day', () => {
        expect(clockAt('He waited 60 minutes past nine. Ten minutes later he left.')).toEqual([['waited 60 minutes', '+60m', '7:15a'], ['past nine', '9a', '9a'], ['Ten minutes later', '+10m', '9:10a']]);
        expect(clockAt('The clock showed 13 o\'clock. Ten minutes later he left.')).toEqual([['Ten minutes later', '+10m', '6:25a']]);
    });

    // From Community's 2026-12-09 fresh review.
    it('does not read odds, scores and counts as times', () => {
        const text = ['Ten to one he\'s lying.', 'Ten to one, she\'d say no.', 'It was ten to one that he\'d fail.', 'Twenty to one the horse came in last.',
            'The motion passed by five to four.', 'They won by five to four.', 'It was five to four at halftime.', 'Five of ten, I\'d say.',
            'Half one, half the other, the crowd split.', 'One by one, they left.', 'Two by two, the animals came.'].join(' ');
        expect(clockQuotes(text)).toEqual([]);
        // The same words with a time's own lead-in still read.
        expect(clockAt('It was ten to one when the bell rang.')).toEqual([['ten to one', '12:50p', '12:50p']]);
        expect(clockAt('The bell rang at ten to one.')).toEqual([['ten to one', '12:50p', '12:50p']]);
    });

    it('treats British single quotes as dialogue, and an apostrophe inside them is not their end', () => {
        const snapshot = resolveSceneTime(scanSceneTime('‘Meet me at twenty past nine,’ she said.\n\n‘It’s at half past seven,’ he said.\n\nAda’s boat left at ten past six.'), {}, saltClock);
        expect(snapshot.cues.map(cue => [cue.quote, !!cue.dialogue])).toEqual([['twenty past nine', true], ['half past seven', true], ['ten past six', false]]);
        expect(snapshot.cues.map(cue => cue.clockLabel)).toEqual([undefined, undefined, '6:10p']);
    });

    // From the 2026-12-09 review of the spoken clock times; the same sentences are in Community's scene-time.test.ts.
    it('does not read "after one" or "before one" naming a person or a thing as 1 o\'clock', () => {
        const text = ['After one the others followed.', 'Before one could answer, the door opened.', 'About one in ten stayed.',
            'Past one the road narrowed.'].join(' ');
        expect(clockQuotes(text)).toEqual([]);
        // An hour still reads with a word like o'clock, at a sentence's end, or after at, by, until or till.
        expect(clockAt('She left after one.')).toEqual([['after one', '1p', '1p']]);
        expect(clockAt('After one o\'clock the others followed.')).toEqual([['After one o\'clock', '1p', '1p']]);
        expect(clockAt('At one the bell rang.')).toEqual([['At one', '1p', '1p']]);
        expect(clockAt('After nine the others followed.')).toEqual([['After nine', '9a', '9a']]);
    });

    it('does not let a shortened word or a plural possessive open or close a quote', () => {
        const dialogue = (text: string) => scanSceneTime(text).cues.map(cue => [cue.quote, !!cue.dialogue]);
        expect(dialogue('Go and tell ‘em the boat leaves at ten past six.')).toEqual([['ten past six', false]]);
        expect(dialogue('Go and tell \'em the boat leaves at ten past six.')).toEqual([['ten past six', false]]);
        expect(dialogue('Back in the ‘90s the boat left at ten past six.')).toEqual([['ten past six', false]]);
        expect(dialogue('‘The Joneses’ boat leaves at half past seven,’ she said.')).toEqual([['half past seven', true]]);
        expect(dialogue('‘Not the Joneses’ he said, and left at half past seven.')).toEqual([['half past seven', false]]);
        expect(dialogue('‘Tis half past seven, and the boat is late.')).toEqual([['half past seven', false]]);
        // From the fresh review: scare quotes close, and more shortened words open nothing.
        expect(dialogue('She called them ‘the regulars’ and left at ten past six.')).toEqual([['ten past six', false]]);
        expect(dialogue('‘Go to the docks’ was all he wrote at ten past six.')).toEqual([['ten past six', false]]);
        expect(dialogue('The so-called \'experts\' arrived at ten past six.')).toEqual([['ten past six', false]]);
        expect(dialogue('I left \'cause it was ten past six.')).toEqual([['ten past six', false]]);
        expect(dialogue('We waited \'til ten past six.')).toEqual([['ten past six', false]]);
        expect(dialogue('\'Twas ten past six.')).toEqual([['ten past six', false]]);
    });

    it('still reads "one" after "it was", before "when" or before a comma mid-sentence as 1 o\'clock', () => {
        expect(clockAt('It was past one when she woke.')).toEqual([['past one', '1p', '1p']]);
        expect(clockAt('It was just after one when the phone rang.')).toEqual([['after one', '1p', '1p']]);
        expect(clockAt('She left after one, and the house was quiet.')).toEqual([['after one', '1p', '1p']]);
        expect(clockAt('We got home around one, tired.')).toEqual([['around one', '1p', '1p']]);
        expect(clockAt('Around one the rain began.')).toEqual([['Around one', '1p', '1p']]);
    });

    it('treats straight single quotes as dialogue, and an apostrophe inside them is not their end', () => {
        const snapshot = resolveSceneTime(scanSceneTime('\'Meet me at twenty past nine,\' she said.\n\n\'It\'s at half past seven,\' he said.\n\nAda\'s boat left at ten past six.'), {}, saltClock);
        expect(snapshot.cues.map(cue => [cue.quote, !!cue.dialogue])).toEqual([['twenty past nine', true], ['half past seven', true], ['ten past six', false]]);
        expect(snapshot.cues.map(cue => cue.clockLabel)).toEqual([undefined, undefined, '6:10p']);
    });

    // 8.9.0 read "past six" and "forty-five minutes" on their own; an author's choice saved on those keys.
    it('keeps a choice saved on part of a spoken clock time in 8.9.0 or earlier', () => {
        const partKey = (line: string, part: string) => JSON.stringify([line, line.indexOf(part), part]);
        const resolveWith = (text: string, decisions: Record<string, TimeDecision>) => resolveSceneTime(scanSceneTime(text), decisions, saltClock).cues
            .map(cue => [cue.quote, cue.decision, cue.clockLabel]);
        const bell = 'The bell rang at a quarter past six.';
        // "past six" set to 6 in the evening: the whole phrase is 6:15 in the evening.
        expect(resolveWith(bell, { [partKey(bell, 'past six')]: { action: 'clock', minutes: 18 * 60 } }))
            .toEqual([['a quarter past six', { action: 'clock', minutes: 18 * 60 + 15 }, '6:15p']]);
        expect(resolveWith(bell, { [partKey(bell, 'past six')]: { action: 'exclude', minutes: 0 } }))
            .toEqual([['a quarter past six', { action: 'exclude', minutes: 0 }, undefined]]);
        const arrival = 'She arrived at forty-five minutes past nine.';
        expect(resolveWith(arrival, { [partKey(arrival, 'forty-five minutes')]: { action: 'exclude', minutes: 0 } }))
            .toEqual([['forty-five minutes past nine', { action: 'exclude', minutes: 0 }, undefined]]);
        // A duration confirmed on "forty-five minutes" doesn't carry: the phrase is now a time of day.
        expect(resolveWith(arrival, { [partKey(arrival, 'forty-five minutes')]: { action: 'add', minutes: 45 } }))
            .toEqual([['forty-five minutes past nine', undefined, '9:45a']]);
        // From the fresh review: "till twelve" set to noon makes "ten till twelve" 11:50 in the morning, not the evening.
        const midday = 'It was ten till twelve.';
        expect(resolveWith(midday, { [partKey(midday, 'till twelve')]: { action: 'clock', minutes: 720 } }))
            .toEqual([['ten till twelve', { action: 'clock', minutes: 710 }, '11:50a']]);
        // 8.9.0 read "six in the morning" and "6 pm" on their own too.
        const dawn = 'It was ten to six in the morning.';
        expect(resolveWith(dawn, { [partKey(dawn, 'six in the morning')]: { action: 'exclude', minutes: 0 } }))
            .toEqual([['ten to six in the morning', { action: 'exclude', minutes: 0 }, undefined]]);
        const evening = 'The bell rang at a quarter past 6 pm.';
        expect(resolveWith(evening, { [partKey(evening, '6 pm')]: { action: 'clock', minutes: 18 * 60 } }))
            .toEqual([['a quarter past 6 pm', { action: 'clock', minutes: 18 * 60 + 15 }, '6:15p']]);
        // 8.10.0 read the phrase without its "pm": a choice saved then still applies (code review 2026-12-11).
        const saved810 = JSON.stringify([evening, evening.indexOf('a quarter'), 'a quarter past 6']);
        expect(resolveWith(evening, { [saved810]: { action: 'exclude', minutes: 0 } }))
            .toEqual([['a quarter past 6 pm', { action: 'exclude', minutes: 0 }, undefined]]);
        // A choice saved on the whole phrase wins.
        const scan = scanSceneTime(bell);
        expect(resolveWith(bell, { [partKey(bell, 'past six')]: { action: 'exclude', minutes: 0 }, [scan.cues[0].key]: { action: 'clock', minutes: 6 * 60 + 15 } }))
            .toEqual([['a quarter past six', { action: 'clock', minutes: 6 * 60 + 15 }, '6:15a']]);
    });

    it('reads twelve at night as just after midnight, and a 24-hour time as written', () => {
        expect(clockAt('It was a quarter past twelve at night.')).toEqual([['a quarter past twelve at night', '12:15a', `${nextDay} 12:15a`]]);
        expect(clockAt('It was ten to one at night.')).toEqual([['ten to one at night', '12:50a', `${nextDay} 12:50a`]]);
        expect(clockAt('They left at eleven at night.')).toEqual([['at eleven at night', '11p', '11p']]);
        expect(clockAt('At 00:30 the alarm sounded.')).toEqual([['00:30', '12:30a', `${nextDay} 12:30a`]]);
        expect(clockAt('At 07:30 the alarm sounded.')).toEqual([['07:30', '7:30a', '7:30a']]);
    });

    it('reads any minute count before past or to', () => {
        expect(clockAt('She arrived at forty-five minutes past nine.')).toEqual([['forty-five minutes past nine', '9:45a', '9:45a']]);
        expect(clockAt('It was a minute past nine.')).toEqual([['a minute past nine', '9:01a', '9:01a']]);
    });

    it('still reads a time after from or between, and a score earlier in the sentence doesn\'t hide one', () => {
        expect(clockAt('It ran from ten past nine until noon.')).toEqual([['ten past nine', '9:10a', '9:10a'], ['noon', '12p', '12p']]);
        expect(clockAt('She checked the score, and at twenty to seven she left.')).toEqual([['twenty to seven', '6:40a', '6:40a']]);
    });
});

describe('scene time clock and units', () => {
    const when = '2026-12-01T09:00:00';
    it('runs a clock from the When time, keyed to the prose', () => {
        const source = 'At 9 am sharp, Mara badged in.\n\nTwo hours later, the numbers balanced.\n\nShe thought of the interview, three weeks ago.\n\nForty minutes later she ate.';
        const snapshot = resolveSceneTime(scanSceneTime(source), {}, when);
        expect(snapshot.cues.map(cue => [cueMarkerLabel(cue), cue.clockLabel])).toEqual([
            ['9a', '9a'], ['+2h', '11a'], ['−3wk', monthDay('2026-11-10')], ['+40m', '11:40a']
        ]);
        expect(snapshot.cues.map(cue => !!cue.clockMoves)).toEqual([false, true, false, true]);
        expect(snapshot.clock).toMatchObject({ start: 540, startLabel: '9a', end: 700, endLabel: '11:40a', endEstimated: true });
        // A paragraph with no time word carries the clock before it; a memory does not move it.
        expect(clockBefore(snapshot, 4)).toEqual({ label: '11a', estimated: true });
        expect(clockBefore(snapshot, 0)).toEqual({ label: '9a', estimated: false });
    });
    it('repeats the unit the prose used', () => {
        const labels = (text: string) => resolveSceneTime(scanSceneTime(text), {}).cues.map(cueMarkerLabel);
        expect(labels('Two weeks later.')).toEqual(['+2wk']);
        expect(labels('Fourteen days later.')).toEqual(['+14d']);
        expect(labels('Ninety minutes later.')).toEqual(['+90m']);
        expect(labels('It happened 1.5 years ago.')).toEqual(['−1.5y']);
        expect(labels('Two months later.')).toEqual(['+2mo']);
    });
    it('does not read an age as story time', () => {
        expect(scanSceneTime('He was forty years old. A five-year-old ran past. The baby, three months old, slept.').cues).toHaveLength(0);
    });
    it('switches units past the thresholds for totals and typed durations', () => {
        expect([90, 71 * 60, 72 * 60, 13 * 1440, 14 * 1440, 51 * 10080, 52 * 10080, 1.5 * 525960].map(elapsedLabel))
            .toEqual(['1h 30m', '71h', '3d', '13d', '2wk', '51wk', '1y', '1.5y']);
        // Under an hour, seconds instead of a decimal: "for a second" and "after a minute" together read 1m 1s, not 1.02m.
        expect([0, 0.75, 1, 61 / 60, 40, 59 + 59.6 / 60, 60 + 0.5 / 60].map(elapsedLabel))
            .toEqual(['0m', '45s', '1m', '1m 1s', '40m', '1h', '1h']);
        const scan = scanSceneTime('Two weeks later.');
        // The author's own figure, not the prose's, once they differ.
        expect(cueMarkerLabel(resolveSceneTime(scan, { [scan.cues[0].key]: { action: 'add', minutes: 3 * 1440 } }).cues[0])).toBe('+3d');
    });
    it('shows the weekday nearby and the date further off', () => {
        const base = new Date('2026-12-01T00:00:00');
        expect(storyClockLabel(540, base)).toBe('9a');
        expect(storyClockLabel(1440 + 540, base)).toBe(`${weekday('2026-12-02')} 9a`);
        expect(storyClockLabel(14 * 1440 + 900, base)).toBe(`${monthDay('2026-12-15')} 3p`);
        expect(storyClockLabel(-21 * 1440, base, true)).toBe(monthDay('2026-11-10'));
        expect(storyClockLabel(1440 + 60, null)).toBe('+1d 1a');
    });
    it('names the year when the clock reaches another year than the When (Eric, 2026-12-03)', () => {
        const base = new Date('1847-05-04T00:00:00');
        const yearOf = (date: string): string => new Date(`${date}T12:00:00`).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' }).replace(/,/g, '');
        // Thirty-five years on: "May 7 3p" alone read as 1847.
        const later = Math.round((new Date('1882-05-07T15:00:00').getTime() - base.getTime()) / 60000);
        expect(storyClockLabel(later, base)).toBe(yearOf('1882-05-07'));
        expect(storyClockLabel(later, base, true)).toBe(yearOf('1882-05-07'));
        // Weeks into the same year keep the short date and time.
        expect(storyClockLabel(14 * 1440 + 900, base)).toBe(`${monthDay('1847-05-18')} 3p`);
        expect([0, 720, 675, 1439].map(clockOfDay)).toEqual(['12a', '12p', '11:15a', '11:59p']);
    });
    it('keeps the weekday and time across New Year: a Dec 31 scene that runs past midnight', () => {
        // When 2085-12-31 10p, "Three hours later": Jan 1 1a is the next day, not a far-off date.
        const base = new Date('2085-12-31T00:00:00');
        expect(storyClockLabel(22 * 60 + 180, base)).toBe(`${weekday('2086-01-01')} 1a`);
        expect(storyClockLabel(-1440 + 600, new Date('2086-01-01T00:00:00'))).toBe(`${weekday('2085-12-31')} 10a`);
    });
    it('starts the clock at the first clock word when When has only a date', () => {
        const snapshot = resolveSceneTime(scanSceneTime('Two hours later.\n\nAt 11:15 am she found it.\n\nAn hour later.'), {}, '2026-12-01');
        expect(snapshot.cues.map(cue => cue.clockLabel)).toEqual([undefined, '11:15a', '12:15p']);
    });
    it('sets the clock where the author says it reads, and counts the time to it', () => {
        const scan = scanSceneTime('At 11:15 am she found it.\n\nTwo hours later.');
        const snapshot = resolveSceneTime(scan, { [scan.cues[0].key]: { action: 'clock', minutes: 15 * 60 } }, when);
        expect(cueMarkerLabel(snapshot.cues[0])).toBe('3p');
        expect(snapshot.cues.map(cue => cue.clockLabel)).toEqual(['3p', '5p']);
        expect(snapshot.cues[0].clockEstimated).toBe(false);
        expect(snapshot.elapsed).toBe(360);
    });
    it.each([['3pm', 900], ['3 p.m.', 900], ['15:30', 930], ['11:15 am', 675], ['noon', 720], ['midnight', 0], ['3', null], ['25:00', null], ['13pm', null]])
    ('reads a typed clock: %s', (text, minutes) => {
        expect(parseClockText(text)).toBe(minutes);
    });
});

describe('scene time detection', () => {
    it.each([
        ['thirty-one days', 31 * 1440],
        ['Thirty-One days', 31 * 1440],
        ['thirty‐one days', 31 * 1440],
        ['thirty‑one days', 31 * 1440],
        ['thirty one days', 31 * 1440],
        ['twenty-four hours', 24 * 60],
        ['forty-five minutes', 45],
        ['ninety-nine seconds', 99 / 60],
        ['thirteen days', 13 * 1440],
        ['seventy hours', 70 * 60],
        ['twenty-one day', 21 * 1440]
    ])('reads the whole written quantity: %s', (phrase, minutes) => {
        const source = `Period covered, ${phrase}.`;
        const scan = scanSceneTime(source);
        expect(scan.cues).toHaveLength(1);
        expect(scan.cues[0]).toMatchObject({ quote: phrase, suggestedMinutes: minutes, kind: 'uncertain' });
        expect(source.slice(scan.cues[0].from, scan.cues[0].to)).toBe(phrase);
        expect(resolveSceneTime(scan, {}).elapsed).toBe(0);
    });
    it('keeps compound advances and checkpoints distinct from bare occasions', () => {
        const scan = scanSceneTime('Twenty-one days later.\nThirty-one days had passed since departure.\nOne day, she returned.');
        expect(scan.cues.map(cue => [cue.kind, cue.suggestedMinutes])).toEqual([
            ['advance', 21 * 1440], ['checkpoint', 31 * 1440], ['uncertain', null]
        ]);
        expect(cueMarkerLabel(resolveSceneTime(scan, {}).cues[0])).toBe('+21d');
    });
    it.each(['one-hundred-and-one days', 'one hundred and one days', 'one hundred thirty-one days'])('does not salvage a misleading suffix from unsupported quantities: %s', phrase => {
        expect(scanSceneTime(phrase).cues).toHaveLength(0);
    });
    it('does not reuse an old partial-match decision for the corrected duration', () => {
        const source = 'Period covered, thirty-one days.';
        const oldKey = JSON.stringify([source, source.indexOf('one days'), 'one days']);
        const result = resolveSceneTime(scanSceneTime(source), { [oldKey]: { action: 'add', minutes: 1440 } });
        expect(result.cues[0].quote).toBe('thirty-one days');
        expect(cueMarkerLabel(result.cues[0])).toBe('+31d');
        expect(result.cues[0].decision).toBeUndefined();
        expect(result.elapsed).toBe(0);
    });
    it.each([
        'One day, the timeouts rolled over instead of expiring.',
        'One day he left the city.',
        'Perhaps one day she would return.',
        'Years ago, he nearly died. One day, the timeouts rolled over.'
    ])('does not quantify an unspecified occasion: %s', source => {
        const scan = scanSceneTime(source);
        expect(scan.cues).toHaveLength(1);
        expect(scan.cues[0]).toMatchObject({ kind: 'uncertain', suggestedMinutes: null });
        const snapshot = resolveSceneTime(scan, {}, '2085-04-21T17:00:00');
        expect(cueMarkerLabel(snapshot.cues[0])).toBeNull();
        expect(snapshot.elapsed).toBe(0);
        expect(snapshot.cues[0].clockLabel).toBe('5p');
    });
    it.each([
        ['One day later, he returned.', 'advance'],
        ['One day earlier, he left.', 'backward'],
        ['One day had passed since departure.', 'checkpoint'],
        ['She waited for one day.', 'advance'],
        ['They leave in one day.', 'uncertain'],
        ['The journey took one day.', 'uncertain']
    ])('keeps explicitly quantified days: %s', (source, kind) => {
        const cues = scanSceneTime(source).cues;
        expect(cues).toHaveLength(1);
        expect(cues[0]).toMatchObject({ kind, suggestedMinutes: 1440 });
    });
    it('preserves an author decision for an unquantified occasion', () => {
        const scan = scanSceneTime('One day, he returned.');
        const result = resolveSceneTime(scan, { [scan.cues[0].key]: { action: 'exclude', minutes: 0 } });
        expect(result.cues[0].decision?.action).toBe('exclude');
        expect(result.elapsed).toBe(0);
        expect(cueMarkerLabel(result.cues[0])).toBeNull();
    });
    it('keeps quantified marker labels independent of start time and inferred clock', () => {
        const scan = scanSceneTime('Three hours later, she leaves.');
        const decisions = { [scan.cues[0].key]: { action: 'add' as const, minutes: 180 } };
        for (const when of [undefined, '2085-04-21', '2085-04-21T17:00:00']) {
            expect(cueMarkerLabel(resolveSceneTime(scan, decisions, when).cues[0])).toBe('+3h');
        }
        const unknown = resolveSceneTime(scanSceneTime('A few minutes later, she leaves.'), {});
        expect(cueMarkerLabel(unknown.cues[0])).toBeNull();
        const clock = resolveSceneTime(scanSceneTime('It is 3 am.'), {});
        expect(cueMarkerLabel(clock.cues[0])).toBe('3a');
    });
    it('shows the story clock after confirmed advances and midnight rollover', () => {
        const scan = scanSceneTime('Three hours later, she leaves.\nShe sleeps for six hours.');
        const result = resolveSceneTime(scan, Object.fromEntries(scan.cues.map(cue => [cue.key, { action: 'add', minutes: cue.suggestedMinutes! }])), '2085-04-21T17:00:00');
        expect(result.cues.map(cue => cue.clockLabel)).toEqual(['8p', `${weekday('2085-04-22')} 2a`]);
        expect(result.cues.every(cue => !cue.clockEstimated)).toBe(true);
    });
    it('estimates forward from explicit clock anchors without changing confirmed accounting', () => {
        const scan = scanSceneTime('It is 3 am.\nTwo hours later, she leaves.');
        const result = resolveSceneTime(scan, {}, '2085-04-21T17:00:00');
        // 3 am comes after 5 pm only on the next day: the clock never runs backward.
        expect(result.cues.map(cue => cue.clockLabel)).toEqual([`${weekday('2085-04-22')} 3a`, `${weekday('2085-04-22')} 5a`]);
        expect(result.cues[1].clockEstimated).toBe(true);
        expect(result.elapsed).toBe(0);
    });
    it('does not invent a clock for a date-only start or dawn', () => {
        expect(resolveSceneTime(scanSceneTime('Two hours later, she leaves.'), {}, '2085-04-21').cues[0].clockLabel).toBeUndefined();
        const result = resolveSceneTime(scanSceneTime('Dawn. Two hours later, she leaves.'), {}, '2085-04-21T17:00:00');
        expect(result.cues.every(cue => cue.clockLabel === undefined)).toBe(true);
    });
    it('anchors paragraph highlighting to the exact occurrence of a repeated phrase', () => {
        const source = 'Two hours later, she waits. Two hours later, she leaves.';
        const { cues } = scanSceneTime(source);
        expect(cues).toHaveLength(2);
        expect(cues[0].contextOffset).toBe(0);
        expect(cues[1].contextOffset).toBe(source.lastIndexOf('Two hours later'));
        for (const cue of cues) expect(cue.context.slice(cue.contextOffset, cue.contextOffset + cue.quote.length)).toBe(cue.quote);
    });
    it('retains every occurrence in prose order, including identical phrases', () => {
        const source = 'Two hours later, they arrive.\n\nShe sleeps for six hours.\n\nTwo hours later, she leaves.';
        const cues = scanSceneTime(source).cues;
        expect(cues.map(cue => cue.suggestedMinutes)).toEqual([120, 360, 120]);
        expect(cues.map(cue => cue.line)).toEqual([0, 2, 4]);
        cues.forEach(cue => expect(source.slice(cue.from, cue.to)).toBe(cue.quote));
    });
    it('does not turn plans, backward references or vague wording into confirmed time', () => {
        const scan = scanSceneTime('“We leave in two hours.”\nTwo hours earlier, he fell.\nA few hours later, she wakes.\nAt midnight, the bell rings.');
        expect(scan.cues.map(cue => cue.kind)).toEqual(['uncertain', 'backward', 'uncertain', 'clock']);
        const result = resolveSceneTime(scan, {});
        expect(result.elapsed).toBe(0);
        expect(result.pending).toBe(4);
    });
    it('recognizes cumulative checkpoints without also matching their duration', () => {
        const scan = scanSceneTime('Eight hours had passed since departure.');
        expect(scan.cues).toHaveLength(1);
        expect(scan.cues[0]).toMatchObject({ kind: 'checkpoint', suggestedMinutes: 480 });
    });
    it('handles numeric, fractional, written and zero durations', () => {
        const scan = scanSceneTime('2.5 hours later.\nHalf an hour later.\nAn hour later.\n0 minutes later.\n45 seconds later.');
        expect(scan.cues.map(cue => cue.suggestedMinutes)).toEqual([150, 30, 60, 0, 0.75]);
    });
    it('ignores frontmatter, comments, headings, links and fenced code while preserving offsets', () => {
        const source = '---\nSynopsis: Two hours later\n---\n# Six hours later\n%% Two hours later %%\n<!-- 3 hours later -->\n```text\n4 hours later\n```\n[5 hours later](elsewhere)\n`7 hours later`\n\nTwo hours later, she leaves.\n';
        const masked = maskNonProse(source);
        expect(masked.length).toBe(source.length);
        const scan = scanSceneTime(source);
        expect(scan.cues).toHaveLength(1);
        expect(scan.firstLine).toBe(12);
        expect(scan.lastLine).toBe(12);
        expect(source.slice(scan.cues[0].from, scan.cues[0].to)).toBe('Two hours later');
    });
    it('ignores an unfinished fenced block while an author is typing', () => {
        expect(scanSceneTime('Prose.\n```\nTwo hours later.').cues).toHaveLength(0);
    });
    it('does not drop the same words inside two different paragraphs', () => {
        const scan = scanSceneTime('Two hours later, she leaves.\n\nTwo hours later, he leaves.');
        expect(scan.cues[0].key).not.toBe(scan.cues[1].key);
        expect(new Set(scan.cues.map(cue => cue.key)).size).toBe(scan.cues.length);
    });
});

describe('author controlled elapsed time', () => {
    const source = 'Two hours later, she arrives.\n\nShe sleeps for six hours.\n\nEight hours had passed since departure.';
    it('adds advances but reconciles a checkpoint without double counting', () => {
        const scan = scanSceneTime(source);
        const decisions: Record<string, TimeDecision> = {
            [scan.cues[0].key]: { action: 'add', minutes: 120 },
            [scan.cues[1].key]: { action: 'add', minutes: 360 },
            [scan.cues[2].key]: { action: 'checkpoint', minutes: 480 }
        };
        const result = resolveSceneTime(scan, decisions);
        expect(result.elapsed).toBe(480);
        expect(result.pending).toBe(0);
        expect(result.conflict).toBe(false);
        expect(result.cues.map(cue => cue.elapsed)).toEqual([120, 480, 480]);
    });
    it('flags a backward checkpoint rather than silently subtracting elapsed time', () => {
        const scan = scanSceneTime(source);
        const result = resolveSceneTime(scan, {
            [scan.cues[0].key]: { action: 'add', minutes: 120 },
            [scan.cues[2].key]: { action: 'checkpoint', minutes: 60 }
        });
        expect(result.elapsed).toBe(120);
        expect(result.conflict).toBe(true);
        expect(cueState(result.cues[2])).toBe('conflict');
    });
    it('estimates a provisional total from unconfirmed forward cues', () => {
        const result = resolveSceneTime(scanSceneTime('She waited for thirty minutes.\n\nThree days earlier, he left.\n\nIn two hours the ship docks.'), {});
        expect(result.elapsed).toBe(0);
        expect(result.estimated).toBe(150);
    });
    it('reconciles unconfirmed estimates with confirmed decisions', () => {
        const scan = scanSceneTime(source);
        const result = resolveSceneTime(scan, { [scan.cues[0].key]: { action: 'add', minutes: 120 } });
        expect(result.elapsed).toBe(120);
        expect(result.estimated).toBe(480);
    });
    it('ignores excluded cues and keeps remaining cues pending', () => {
        const scan = scanSceneTime(source);
        const result = resolveSceneTime(scan, { [scan.cues[0].key]: { action: 'exclude', minutes: 0 } });
        expect(result.elapsed).toBe(0);
        expect(result.confirmed).toBe(0);
        expect(result.pending).toBe(2);
        expect(cueState(result.cues[0])).toBe('excluded');
    });
    it('keeps the minus on a backward phrase the author excluded', () => {
        const scan = scanSceneTime('Two days earlier she would have burned the letter.');
        const key = scan.cues[0].key;
        expect(cueMarkerLabel(resolveSceneTime(scan, {}).cues[0])).toBe('−2d');
        expect(cueMarkerLabel(resolveSceneTime(scan, { [key]: { action: 'exclude', minutes: 0 } }).cues[0])).toBe('−2d');
        // Confirmed as time passing, it adds.
        expect(cueMarkerLabel(resolveSceneTime(scan, { [key]: { action: 'add', minutes: 2 * 1440 } }).cues[0])).toBe('+2d');
    });
    it('keeps the equals sign on an elapsed-since-start phrase the author excluded', () => {
        const scan = scanSceneTime('Eight hours had passed since departure.');
        const key = scan.cues[0].key;
        expect(cueMarkerLabel(resolveSceneTime(scan, {}).cues[0])).toBe('=8h');
        expect(cueMarkerLabel(resolveSceneTime(scan, { [key]: { action: 'exclude', minutes: 0 } }).cues[0])).toBe('=8h');
        // Confirmed as time added, it adds.
        expect(cueMarkerLabel(resolveSceneTime(scan, { [key]: { action: 'add', minutes: 480 } }).cues[0])).toBe('+8h');
    });
    it('retains decisions when paragraphs move but invalidates changed context', () => {
        const scan = scanSceneTime(source);
        const decisions = { [scan.cues[0].key]: { action: 'add' as const, minutes: 120 } };
        expect(resolveSceneTime(scanSceneTime(`New paragraph.\n\n${source}`), decisions).elapsed).toBe(120);
        expect(resolveSceneTime(scanSceneTime(source.replace('she arrives', 'he arrives')), decisions).elapsed).toBe(0);
    });
    it('keeps indistinguishable repeats separate and leaves choices detached when one is removed', () => {
        const scan = scanSceneTime('Two hours later.\n\nTwo hours later.');
        const decisions = { [scan.cues[0].key]: { action: 'add' as const, minutes: 120 } };
        expect(resolveSceneTime(scan, decisions).cues.map(cueState)).toEqual(['confirmed', 'detected']);
        const inserted = scanSceneTime('The lights come on.\n\nTwo hours later.\n\nTwo hours later.');
        expect(resolveSceneTime(inserted, decisions).cues.map(cueState)).toEqual(['confirmed', 'detected']);
        expect(resolveSceneTime(scanSceneTime('Two hours later.'), decisions).elapsed).toBe(0);
    });
    it('treats an empty scene as no prose and no evidence, not a duration mismatch', () => {
        expect(scanSceneTime('---\nClass: Scene\n---\n')).toMatchObject({ firstLine: -1, lastLine: -1, cues: [] });
    });
});

describe('declared duration check (title bar)', () => {
    const source = 'Two hours later, she arrives.\n\nShe sleeps for six hours.\n\nThe ship docks.';
    it('stops at the first cue whose running total passes the declared duration', () => {
        const scan = scanSceneTime(source);
        const snapshot = resolveSceneTime(scan, {}, undefined, '3 hours');
        expect(snapshot.cues.map(cue => cue.estimated)).toEqual([120, 480]);
        expect(snapshot.duration).toEqual({ planned: 180, reached: 480, status: 'over', confirmed: false, quantified: true,
            stop: { line: 2, from: scan.cues[1].from, key: scan.cues[1].key } });
    });
    it('turns solid only once confirmed time alone runs past the declared duration', () => {
        const scan = scanSceneTime(source);
        const confirmedFirst = resolveSceneTime(scan, { [scan.cues[0].key]: { action: 'add', minutes: 120 } }, undefined, '3 hours');
        expect(confirmedFirst.duration).toMatchObject({ status: 'over', confirmed: false });
        const both = resolveSceneTime(scan, { [scan.cues[0].key]: { action: 'add', minutes: 120 },
            [scan.cues[1].key]: { action: 'add', minutes: 360 } }, undefined, '3 hours');
        expect(both.duration).toMatchObject({ status: 'over', confirmed: true });
    });
    it('falls short when the prose accounts for less than the declared duration', () => {
        const snapshot = resolveSceneTime(scanSceneTime(source), {}, undefined, '10 hours');
        expect(snapshot.duration).toMatchObject({ status: 'short', stop: null });
    });
    it('knows when no time phrase measures the scene', () => {
        const snapshot = resolveSceneTime(scanSceneTime('She waits by the airlock.\n\nNobody speaks.'), {}, undefined, '2 hours');
        expect(snapshot.duration).toMatchObject({ status: 'short', quantified: false });
    });
    it.each([['8 hours'], ['7.5 hours'], ['8.5 hours']])('treats prose within the leeway of %s as a match', duration => {
        const snapshot = resolveSceneTime(scanSceneTime(source), {}, undefined, duration);
        expect(snapshot.duration).toMatchObject({ status: 'match', stop: null });
    });
    it.each([['7 hours', 'over'], ['9 hours', 'short']])('falls outside the leeway at %s', (duration, status) => {
        expect(resolveSceneTime(scanSceneTime(source), {}, undefined, duration).duration?.status).toBe(status);
    });
    it('measures confirmed decisions, not the detected suggestion they replace', () => {
        const scan = scanSceneTime(source);
        const snapshot = resolveSceneTime(scan, { [scan.cues[1].key]: { action: 'add', minutes: 30 } }, undefined, '3 hours');
        expect(snapshot.duration).toMatchObject({ status: 'short', reached: 150, stop: null });
    });
    it.each([undefined, '', '0', 'soon', 120])('has no duration check without a positive declared duration: %s', duration => {
        const snapshot = resolveSceneTime(scanSceneTime(source), {}, undefined, duration);
        expect(snapshot.duration).toBeNull();
    });
});
