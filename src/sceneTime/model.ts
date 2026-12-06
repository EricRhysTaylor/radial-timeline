import { parseDuration, parseWhenField } from '../utils/date';
import { t } from '../i18n';

export type CueKind = 'advance' | 'checkpoint' | 'clock' | 'uncertain' | 'backward' | 'manual';
/** `clock` sets the story clock to a time of day (`minutes` after midnight, 0–1439), the next time that hour comes round. */
export type TimeDecision = { action: 'add' | 'checkpoint' | 'clock' | 'exclude'; minutes: number };
/** Abbreviated units, as the prose names them. */
export type SpanUnit = 's' | 'm' | 'h' | 'd' | 'wk' | 'mo' | 'y';
export interface TimeCue {
    key: string;
    from: number;
    to: number;
    line: number;
    quote: string;
    context: string;
    contextOffset: number;
    kind: CueKind;
    suggestedMinutes: number | null;
    /** The amount and unit the prose wrote ("two weeks" → 2, 'wk'), so a marker can repeat them. */
    amount?: number;
    unit?: SpanUnit;
    /** Spoken inside quotation marks ("Lunch at noon?"): a plan or a mention, so it moves nothing until the author confirms it. */
    dialogue?: boolean;
    /** The schema-2 identity, shared by identical lines. */
    lineKey?: string;
    /** Lets a distinguishable occurrence keep its choice when the other copies are deleted. */
    occurrenceKey?: string;
    paragraphKey?: string;
}
export interface SceneTimeScan {
    cues: TimeCue[];
    firstLine: number;
    lastLine: number;
    proseLines: Set<number>;
}
export interface ResolvedCue extends TimeCue {
    decision?: TimeDecision;
    elapsed: number;
    /** Provisional running total after this cue; see SceneTimeSnapshot.estimated. */
    estimated: number;
    conflict: boolean;
    /** The story clock after this cue; for a backward reference, the moment it points to. */
    clockLabel?: string;
    clockEstimated?: boolean;
    /** Story clock after this cue in minutes from midnight of the When day; null once a vague anchor such as dawn loses it. Absent for backward and excluded cues. */
    clockMinutes?: number | null;
    /** This cue set the clock to a new time. */
    clockMoves?: boolean;
}
export interface SceneClock {
    /** Midnight of the When day; null without a When date. */
    base: Date | null;
    start: number | null;
    startLabel: string | null;
    /** The When day, abbreviated with its year, above the first tick's clock: "Sat Mar 31 2085". Null without a When date. */
    startDateLabel: string | null;
    /** The clock after the last cue: where the prose has reached. */
    end: number | null;
    endLabel: string | null;
    endEstimated: boolean;
    /** The end's time of day alone, for the strip's end row, where the date sits below it: "10:15p". */
    endTimeLabel: string | null;
    /** The day the scene ends, as `startDateLabel`: the next day when the prose runs past midnight. */
    endDateLabel: string | null;
}

/** A day of the scene, abbreviated with its year: "Sat Mar 31 2085". `minutes` count from midnight of the When day. */
function sceneDayLabel(base: Date, minutes: number): string {
    const date = new Date(base.getTime());
    date.setDate(date.getDate() + Math.floor(Math.round(minutes) / 1440));
    return date.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }).replace(/,/g, '');
}
export interface SceneTimeSnapshot extends SceneTimeScan {
    cues: ResolvedCue[];
    elapsed: number;
    /** Provisional total: confirmed decisions plus the suggested durations of unconfirmed forward cues. */
    estimated: number;
    confirmed: number;
    pending: number;
    conflict: boolean;
    /** Declared YAML Duration measured against the provisional running total; null without a positive Duration. */
    duration: SceneDurationTrack | null;
    clock: SceneClock;
}
export interface SceneDurationTrack {
    /** Declared duration in minutes. */
    planned: number;
    /** Provisional total the prose's time cues reach. */
    reached: number;
    /** Within DURATION_LEEWAY of the declared duration counts as a match. */
    status: 'short' | 'match' | 'over';
    /** Confirmed time alone runs past the declared duration; otherwise 'over' rests on unconfirmed cues. */
    confirmed: boolean;
    /** At least one time cue quantifies part of the duration. */
    quantified: boolean;
    /** First cue whose provisional running total passes the declared duration; set only when over. */
    stop: { line: number; from: number; key: string } | null;
}

const ONES = 'one|two|three|four|five|six|seven|eight|nine';
const TENS = 'twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety';
const NUMBER = `(?:\\d+(?:\\.\\d+)?|(?:${TENS})(?:[ \\t\\-\u2010\u2011]+(?:${ONES}))?|zero|${ONES}|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|an?|half an?)`;
// An age ("forty years old", "three months-old") is not a span of story time.
const SPAN = `${NUMBER}\\s+(?:seconds?|minutes?|hours?|days?|weeks?|months?|years?)(?![\\s\\-‐‑]+old\\b)`;
const UNITS: Record<string, SpanUnit> = { second: 's', minute: 'm', hour: 'h', day: 'd', week: 'wk', month: 'mo', year: 'y' };
const numberWords: Record<string, number> = { a: 1, an: 1, zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
    thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
    twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const NUMBER_TAIL = new RegExp(`(?:${TENS}|hundred|thousand|million)(?:\\s+and)?[ \\t]+$`, 'i');

const HOURS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
const HOUR_WORD = Object.keys(HOURS).join('|');
const CLOCK_QUALIFIER = `o['’]clock|sharp|exactly|precisely|in the (?:morning|afternoon|evening)|at night|tonight`;
const SPELLED_CLOCK = new RegExp(`\\b(?:at|by|until|till|around|about|after|before|past)\\s+(${HOUR_WORD})((?:[ \\t\\-‐‑]+(?:fifteen|thirty|forty[ \\t\\-‐‑]five))?)((?:\\s+(?:${CLOCK_QUALIFIER}))*)\\b`, 'gi');

/** Inside an open quotation mark on this line: “…”, «…» or straight double quotes. */
function insideDialogue(lineBefore: string): boolean {
    let open = false;
    for (const char of lineBefore) {
        if (char === '“' || char === '«') open = true;
        else if (char === '”' || char === '»') open = false;
        else if (char === '"') open = !open;
    }
    return open;
}

/**
 * A clock word's time of day. `ambiguous` when it names an hour without saying morning or evening ("at nine sharp"):
 * `minutes` is then the morning reading, and the clock takes whichever of the two comes next.
 */
export function readClockQuote(quote: string): { minutes: number; ambiguous: boolean } | null {
    const exact = parseCueClock(quote);
    if (exact !== null) return { minutes: exact, ambiguous: false };
    const match = new RegExp(`^(?:(?:at|by|until|till|around|about|after|before|past)\\s+)?(${HOUR_WORD})(?:[ \\t\\-‐‑]+(fifteen|thirty|forty[ \\t\\-‐‑]five))?(.*)$`, 'i').exec(quote.trim());
    if (!match) return null;
    const hour = HOURS[match[1].toLowerCase()] % 12;
    const minute = !match[2] ? 0 : /^fif/i.test(match[2]) ? 15 : /^thi/i.test(match[2]) ? 30 : 45;
    const rest = match[3].toLowerCase();
    const morning = /in the morning/.test(rest);
    const evening = /in the (?:afternoon|evening)|at night|tonight/.test(rest);
    return { minutes: (hour + (evening ? 12 : 0)) * 60 + minute, ambiguous: !morning && !evening };
}

/** Where an ambiguous hour lands with no clock to follow: 7 to 11 in the morning, otherwise the afternoon or evening. */
function guessHalf(minutes: number): number {
    const hour = Math.floor(minutes / 60);
    return hour >= 7 && hour <= 11 ? minutes : minutes + 720;
}

function readSpan(text: string): { minutes: number; amount: number; unit: SpanUnit } | null {
    const match = /^(.*?)\s+(seconds?|minutes?|hours?|days?|weeks?|months?|years?)$/i.exec(text);
    if (!match) return null;
    const amount = match[1].toLowerCase();
    const parts = amount.split(/[\s\-\u2010\u2011]+/);
    const number = /^half an?$/.test(amount) ? 0.5
        : parts.every(part => part in numberWords) ? parts.reduce((sum, part) => sum + numberWords[part], 0) : Number(amount);
    if (!Number.isFinite(number)) return null;
    const ms = parseDuration(`${number} ${match[2]}`);
    if (ms === null || !Number.isFinite(ms)) return null;
    return { minutes: ms / 60000, amount: number, unit: UNITS[match[2].toLowerCase().replace(/s$/, '')] };
}

/** Offset-preserving mask: metadata, comments, code, links and headings are not narrative evidence. */
export function maskNonProse(source: string): string {
    const blank = (value: string): string => value.replace(/[^\n]/g, ' ');
    return source
        .replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, blank)
        .replace(/%%[\s\S]*?(?:%%|$)/g, blank)
        .replace(/<!--[\s\S]*?(?:-->|$)/g, blank)
        .replace(/^[ \t]*(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^[ \t]*\1[^\n]*(?:\n|$)|(?![\s\S]))/gm, blank)
        .replace(/`[^`\n]*`/g, blank)
        .replace(/!\[\[[^\n]*?\]\]|!\[[^\n]*?\]\([^\n]*?\)/g, blank)
        .replace(/\[\[[^\n]*?\]\]|\[[^\n]*?\]\([^\n]*?\)/g, blank)
        .replace(/^\s*(?:#{1,6}\s+.*|[-*_]{3,}\s*|\[\^[^\]]+\]:.*)$/gm, blank);
}

/**
 * Keep ordinary cue keys attached to their lines. Repeated lines use a nearby prose line, favoring
 * their own paragraph so they can move with it. Indistinguishable copies use a local count and ordinal; if that
 * count changes, their decisions stay in the store without transferring to the survivors.
 */
function identifyOccurrences(cues: TimeCue[], lines: string[]): void {
    const byLine = new Map<string, TimeCue[]>();
    for (const cue of cues) {
        cue.lineKey = cue.key;
        const group = byLine.get(cue.key) ?? [];
        group.push(cue);
        byLine.set(cue.key, group);
    }
    for (const [lineKey, group] of byLine) {
        const byAnchor = new Map<string, TimeCue[]>();
        const contextCounts = new Map<string, number>();
        for (const cue of group) {
            const paragraph = JSON.stringify(['paragraph', lineKey, cue.context, cue.contextOffset]);
            cue.paragraphKey = paragraph;
            contextCounts.set(paragraph, (contextCounts.get(paragraph) ?? 0) + 1);

            const line = lines[cue.line].trim();
            const neighbor = (direction: -1 | 1, sameParagraph: boolean): string | undefined => {
                for (let index = cue.line + direction; index >= 0 && index < lines.length; index += direction) {
                    const candidate = lines[index].trim();
                    if (candidate && candidate !== line) return candidate;
                    if (!candidate && sameParagraph) break;
                }
            };
            const localFollowing = neighbor(1, true);
            const localPrevious = neighbor(-1, true);
            const following = localFollowing ?? (localPrevious ? undefined : neighbor(1, false));
            const anchor = JSON.stringify(following ? ['before', following] : ['after', localPrevious ?? neighbor(-1, false)]);
            const occurrences = byAnchor.get(anchor) ?? [];
            occurrences.push(cue);
            byAnchor.set(anchor, occurrences);
        }
        for (const [anchor, occurrences] of byAnchor) {
            const distinctParagraphs = new Set(occurrences.map(cue => cue.context)).size > 1;
            occurrences.forEach((cue, ordinal) => {
                if (cue.paragraphKey && contextCounts.get(cue.paragraphKey) !== 1) cue.paragraphKey = undefined;
                // Different paragraphs can share a neighboring line. Use their own text to
                // distinguish those paragraphs so an ordinal cannot swap their choices.
                if (distinctParagraphs && cue.paragraphKey) {
                    cue.key = cue.paragraphKey;
                } else {
                    const location = byAnchor.size === 1 && occurrences.length > 1 ? null : anchor;
                    cue.occurrenceKey = JSON.stringify(['occurrence', lineKey, location, occurrences.length, ordinal]);
                    if (group.length > 1) cue.key = cue.occurrenceKey;
                }
            });
        }
    }
}

/** Every occurrence is retained; detection proposes interpretations and never confirms them. */
export function scanSceneTime(source: string): SceneTimeScan {
    const text = maskNonProse(source);
    const lines = text.split('\n');
    const proseLines = new Set<number>();
    lines.forEach((line, index) => { if (line.trim()) proseLines.add(index); });
    const indices = Array.from(proseLines);
    const cues: TimeCue[] = [];
    const patterns: Array<{ regex: RegExp; kind: CueKind; span?: boolean; accept?: (match: RegExpExecArray, after: string) => boolean }> = [
        // A spelled-out hour after a preposition: "at nine sharp", "by eleven," "until half past" is not one.
        // Without a word like sharp or o'clock it counts only at the end of a clause ("arrived at two."), never "at two people".
        { regex: SPELLED_CLOCK, kind: 'clock', accept: (match, after) => !!match[3]?.trim() || /^\s*(?:[,.;:!?)—–]|$)/.test(after) },
        { regex: new RegExp(`\\b(${SPAN})\\s+(?:(?:had|have|has)\\s+)?(?:passed|elapsed)\\s+since\\b`, 'gi'), kind: 'checkpoint', span: true },
        { regex: new RegExp(`\\b(${SPAN})\\s+(?:earlier|ago|before)\\b`, 'gi'), kind: 'backward', span: true },
        { regex: new RegExp(`\\b(${SPAN})\\s+(?:later|afterward|afterwards|on)\\b`, 'gi'), kind: 'advance', span: true },
        { regex: new RegExp(`\\b(?:slept|sleeps?|sleeping|waited|waits?|waiting|walked|walks?|walking|travelled|traveled|rested|resting|climbed|climbs?|climbing)\\s+(?:for\\s+)?(${SPAN})\\b`, 'gi'), kind: 'advance', span: true },
        { regex: new RegExp(`\\b(?:for|in|after|another|within)\\s+(${SPAN})\\b`, 'gi'), kind: 'uncertain', span: true },
        // Bare “one day” usually introduces an unspecified occasion, not a 24-hour advance.
        // Explicit elapsed/context patterns above take precedence; measured predicates remain quantities.
        { regex: new RegExp(`\\b(?:takes?|took|lasts?|lasted|spends?|spent)\\s+(${SPAN})\\b`, 'gi'), kind: 'uncertain', span: true },
        { regex: /\bone\s+day\b/gi, kind: 'uncertain' },
        { regex: /\b(?:a few|several|some|a couple of)\s+(?:seconds?|minutes?|hours?|days?|weeks?|months?|years?)\s*(?:later)?\b|\b(?:moments?|seconds?)\s+later\b|\b(?:the\s+)?(?:next|following)\s+(?:morning|evening|night|day|week)\b|\blater\s+that\s+(?:day|night|evening)\b/gi, kind: 'uncertain' },
        { regex: /\b(?:\d{1,2}:\d{2}(?:\s*[ap]\.?m\.?)?|\d{1,2}\s*[ap]\.?m\.?|(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s+(?:o['’]clock|in the (?:morning|afternoon|evening)))\b|\b(?:midnight|noon|dawn|dusk|sunrise|sunset)\b/gi, kind: 'clock' },
        { regex: new RegExp(`\\b(${SPAN})\\b`, 'gi'), kind: 'uncertain', span: true }
    ];
    for (const pattern of patterns) {
        let match: RegExpExecArray | null;
        while ((match = pattern.regex.exec(text)) !== null) {
            const from = match.index;
            const to = from + match[0].length;
            // A word boundary also occurs inside a hyphenated number. Never accept its suffix.
            const before = text.slice(0, from);
            if (/[a-z0-9][-\u2010\u2011]$/i.test(before) || NUMBER_TAIL.test(before)) continue;
            if (cues.some(cue => cue.from < to && cue.to > from)) continue;
            if (pattern.accept && !pattern.accept(match, text.slice(to, text.indexOf('\n', to) < 0 ? text.length : text.indexOf('\n', to)))) continue;
            const lineStart = source.lastIndexOf('\n', from - 1) + 1;
            const newline = source.indexOf('\n', to);
            const lineEnd = newline < 0 ? source.length : newline;
            let paragraphStart = lineStart;
            let paragraphEnd = lineEnd;
            while (paragraphStart > 0) {
                const previous = source.lastIndexOf('\n', paragraphStart - 2) + 1;
                if (!text.slice(previous, paragraphStart).trim()) break;
                paragraphStart = previous;
            }
            while (paragraphEnd < source.length) {
                const nextBreak = source.indexOf('\n', paragraphEnd + 1);
                const next = nextBreak < 0 ? source.length : nextBreak;
                if (!text.slice(paragraphEnd, next).trim()) break;
                paragraphEnd = next;
            }
            const context = source.slice(paragraphStart, paragraphEnd);
            const span = pattern.span ? readSpan(match[1]) : null;
            cues.push({ key: JSON.stringify([source.slice(lineStart, lineEnd), from - lineStart, match[0]]), from, to,
                line: text.slice(0, from).split('\n').length - 1, quote: match[0], context, contextOffset: from - paragraphStart,
                kind: pattern.kind, suggestedMinutes: span ? span.minutes : null, ...(span ? { amount: span.amount, unit: span.unit } : {}),
                ...(insideDialogue(source.slice(lineStart, from)) ? { dialogue: true } : {}) });
        }
    }
    cues.sort((a, b) => a.from - b.from);
    identifyOccurrences(cues, lines);
    return { cues, firstLine: indices.length ? indices[0] : -1,
        lastLine: indices.length ? indices[indices.length - 1] : -1, proseLines };
}

export function savedDecisionKey(cue: TimeCue, decisions: Record<string, TimeDecision>): string {
    if (cue.paragraphKey && decisions[cue.paragraphKey]) return cue.paragraphKey;
    if (cue.occurrenceKey && decisions[cue.occurrenceKey]) return cue.occurrenceKey;
    return cue.key;
}

/** The next time the clock reads `minuteOfDay`, at or after `clock`: a clock never runs backward. */
function nextAt(clock: number, minuteOfDay: number): number {
    const day = Math.floor(clock / 1440);
    const candidate = day * 1440 + minuteOfDay;
    return candidate >= clock - MINUTE_EPSILON ? candidate : candidate + 1440;
}

export function resolveSceneTime(scan: SceneTimeScan, decisions: Record<string, TimeDecision>, when?: unknown, duration?: unknown): SceneTimeSnapshot {
    const parsedWhen = typeof when === 'string' ? parseWhenField(when) : null;
    const base = parsedWhen ? new Date(parsedWhen.getTime()) : null;
    base?.setHours(0, 0, 0, 0);
    const startMinutes = parsedWhen && typeof when === 'string' && /\d:\d|\d\s*[ap]m\b/i.test(when)
        ? parsedWhen.getHours() * 60 + parsedWhen.getMinutes() : null;
    let elapsed = 0;
    let estimate = 0;
    let confirmed = 0;
    let pending = 0;
    let conflict = false;
    let clock: number | null = startMinutes;
    let estimatedClock = false;
    const cues = scan.cues.map((cue): ResolvedCue => {
        const decision = decisions[savedDecisionKey(cue, decisions)];
        let cueConflict = false;
        if (!decision) {
            pending++;
            // Unconfirmed cues only estimate; backward references and dialogue never advance the scene.
            if (cue.suggestedMinutes !== null && cue.kind !== 'backward' && !cue.dialogue) {
                if (cue.kind === 'checkpoint') estimate = Math.max(estimate, cue.suggestedMinutes);
                else estimate += cue.suggestedMinutes;
            }
        } else if (decision.action !== 'exclude') {
            confirmed++;
            if (decision.action === 'add') { elapsed += decision.minutes; estimate += decision.minutes; }
            else if (decision.action === 'clock') {
                // A confirmed clock reading accounts for the time since the clock before it.
                if (clock !== null) { const delta = nextAt(clock, decision.minutes) - clock; elapsed += delta; estimate += delta; }
            }
            else if (decision.minutes < elapsed) { conflict = true; cueConflict = true; }
            else { elapsed = decision.minutes; estimate = Math.max(estimate, decision.minutes); }
        }
        const resolved: ResolvedCue = { ...cue, decision, elapsed, estimated: estimate, conflict: cueConflict };
        // A plan or a mention in dialogue leaves the clock where it is until the author confirms it.
        if (decision?.action === 'exclude' || (cue.dialogue && !decision)) return resolved;
        if (cue.kind === 'backward' && !decision) {
            // A memory points back in time; the scene's clock stays where it was.
            if (clock !== null && cue.suggestedMinutes !== null) {
                resolved.clockLabel = storyClockLabel(clock - cue.suggestedMinutes, base, true);
                resolved.clockEstimated = true;
            }
            return resolved;
        }
        const before = clock;
        if (decision?.action === 'checkpoint') {
            clock = startMinutes === null ? null : startMinutes + decision.minutes;
            estimatedClock = false;
        } else if (decision?.action === 'add') {
            if (clock !== null) clock += decision.minutes;
        } else if (decision?.action === 'clock') {
            clock = clock === null ? decision.minutes : nextAt(clock, decision.minutes);
            estimatedClock = false;
        } else if (cue.kind === 'clock') {
            const reading = readClockQuote(cue.quote);
            if (!reading) clock = null;
            else if (clock === null) clock = reading.ambiguous ? guessHalf(reading.minutes) : reading.minutes;
            else {
                const from = clock;
                // "At nine" is whichever nine o'clock comes next.
                clock = reading.ambiguous ? Math.min(nextAt(from, reading.minutes), nextAt(from, reading.minutes + 720)) : nextAt(from, reading.minutes);
            }
            estimatedClock = true;
        } else if ((cue.kind === 'advance' || cue.kind === 'uncertain') && cue.suggestedMinutes !== null) {
            // Every key that shows an amount (+90m) moves the estimated clock, as it adds to the estimated total.
            if (clock !== null) clock += cue.suggestedMinutes;
            estimatedClock = true;
        } else if (cue.kind === 'checkpoint' && cue.suggestedMinutes !== null) {
            clock = startMinutes === null ? null : startMinutes + cue.suggestedMinutes;
            estimatedClock = true;
        } else estimatedClock = true;
        resolved.clockMinutes = clock;
        resolved.clockMoves = clock !== null && clock !== before;
        resolved.clockEstimated = estimatedClock || cueConflict;
        if (clock !== null) resolved.clockLabel = storyClockLabel(clock, base);
        return resolved;
    });
    const sceneClock: SceneClock = { base, start: startMinutes, startLabel: startMinutes === null ? null : storyClockLabel(startMinutes, base),
        startDateLabel: base ? sceneDayLabel(base, 0) : null,
        end: clock, endLabel: clock === null ? null : storyClockLabel(clock, base),
        endEstimated: cues.some(cue => cue.clockMinutes !== undefined && cue.clockEstimated),
        endTimeLabel: clock === null ? null : clockOfDay(clock),
        // A When with no time and no clock in the prose ends on its own day; a clock the prose lost has no end day.
        endDateLabel: !base ? null : clock !== null ? sceneDayLabel(base, clock) : startMinutes === null ? sceneDayLabel(base, 0) : null };
    return { ...scan, cues, elapsed, estimated: estimate, confirmed, pending, conflict, duration: durationTrack(cues, elapsed, estimate, duration), clock: sceneClock };
}

/** The clock a paragraph on `line` starts from: the last clock before it, or the scene's start. Null when unknown. */
export function clockBefore(snapshot: SceneTimeSnapshot, line: number): { label: string; estimated: boolean } | null {
    let result = snapshot.clock.startLabel === null ? null : { label: snapshot.clock.startLabel, estimated: false };
    for (const cue of snapshot.cues) {
        if (cue.line >= line) break;
        if (cue.clockMinutes === undefined) continue;
        result = cue.clockMinutes === null || !cue.clockLabel ? null : { label: cue.clockLabel, estimated: !!cue.clockEstimated };
    }
    return result;
}

/** A time of day, abbreviated: 9a, 11:15a, 3p. */
export function clockOfDay(minutes: number): string {
    const value = ((Math.round(minutes) % 1440) + 1440) % 1440;
    const hour = Math.floor(value / 60), minute = value % 60;
    return `${hour % 12 || 12}${minute ? `:${String(minute).padStart(2, '0')}` : ''}${hour < 12 ? 'a' : 'p'}`;
}

/**
 * The story clock, abbreviated. The When day shows the time alone (9a); the week either side adds the weekday (Tue 9a);
 * further off shows the date (Nov 10 9a). In another year than the When's, the date carries its year and the time is
 * dropped to keep the label short (May 7 1882). `dateOnly` drops the time away from the When day, for a memory such as
 * "three weeks ago" (Nov 10).
 */
export function storyClockLabel(minutes: number, base: Date | null, dateOnly = false): string {
    const rounded = Math.round(minutes);
    const day = Math.floor(rounded / 1440);
    const time = clockOfDay(rounded);
    if (day === 0) return time;
    if (!base) {
        const offset = `${day > 0 ? '+' : '−'}${Math.abs(day)}d`;
        return dateOnly ? offset : `${offset} ${time}`;
    }
    const date = new Date(base.getTime());
    date.setDate(date.getDate() + day);
    // "May 7" alone, 35 years on, would read as the When's own year. Within the week the weekday is clear,
    // so a scene on Dec 31 that runs past midnight still reads "Thu 1a", not "Jan 1 2086".
    if (Math.abs(day) >= 7 && date.getFullYear() !== base.getFullYear()) return date.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' }).replace(/,/g, '');
    const name = Math.abs(day) < 7
        ? date.toLocaleDateString([], { weekday: 'short' })
        : date.toLocaleDateString([], { month: 'short', day: 'numeric' });
    return dateOnly ? name : `${name} ${time}`;
}

/** Reads a typed time of day ("3pm", "15:30", "11:15 am", "noon") as minutes after midnight. */
export function parseClockText(text: string): number | null {
    const value = text.toLowerCase().replace(/\./g, '').trim();
    if (value === 'noon' || value === 'midday') return 720;
    if (value === 'midnight') return 0;
    const match = /^(\d{1,2})(?::(\d{2}))?\s*([ap])?m?$/.exec(value);
    if (!match || (!match[2] && !match[3])) return null;
    const hour = Number(match[1]), minute = Number(match[2] || 0);
    if (minute > 59 || hour > 23 || (match[3] && (hour < 1 || hour > 12))) return null;
    return (match[3] ? hour % 12 + (match[3] === 'p' ? 12 : 0) : hour) * 60 + minute;
}

const MINUTE_EPSILON = 1e-6;
/** Prose within this fraction of the declared duration matches it; exact agreement is rare with rounded cues. */
const DURATION_LEEWAY = 0.1;
/** The running total never decreases, so the first cue past the declared duration is where the line stops. */
function durationTrack(cues: ResolvedCue[], elapsed: number, estimate: number, duration: unknown): SceneDurationTrack | null {
    const ms = typeof duration === 'string' ? parseDuration(duration) : null;
    if (ms === null || !(ms > 0)) return null;
    const planned = ms / 60000;
    const limit = planned * (1 + DURATION_LEEWAY);
    // The leeway decides whether the prose runs over; the line still stops where the declared duration runs out.
    const stop = estimate > limit ? cues.find(cue => cue.estimated > planned + MINUTE_EPSILON) : undefined;
    return { planned, reached: estimate,
        status: stop ? 'over' : estimate < planned * (1 - DURATION_LEEWAY) ? 'short' : 'match',
        confirmed: elapsed > limit, quantified: estimate > 0,
        stop: stop ? { line: stop.line, from: stop.from, key: stop.key } : null };
}


const oneDecimal = (value: number): string => String(Number(value.toFixed(1)));

/** Abbreviated, in the unit a reader would use: hours up to 72, days up to 14, weeks up to 52, then years. */
export function elapsedLabel(minutes: number): string {
    const rounded = Math.round(minutes * 100) / 100;
    if (rounded < 72 * 60) {
        // Seconds show only under an hour: 45s, 1m 1s, 40m, 1h 30m.
        const seconds = Math.round(minutes * 60);
        if (seconds <= 0) return `${rounded}m`;
        if (seconds < 3600) {
            const whole = Math.floor(seconds / 60), rest = seconds % 60;
            return whole ? `${whole}m${rest ? ` ${rest}s` : ''}` : `${rest}s`;
        }
        const total = Math.round(seconds / 60);
        const hours = Math.floor(total / 60), remainder = total % 60;
        return `${hours}h${remainder ? ` ${remainder}m` : ''}`;
    }
    const days = rounded / 1440;
    if (days < 14) return `${oneDecimal(days)}d`;
    if (days < 52 * 7) return `${oneDecimal(days / 7)}wk`;
    return `${oneDecimal(days / 365.25)}y`;
}

export function cueState(cue: ResolvedCue): string {
    if (cue.conflict) return 'conflict';
    if (cue.decision?.action === 'exclude') return 'excluded';
    if (cue.kind === 'manual') return 'manual';
    if (cue.decision) return 'confirmed';
    if (cue.kind === 'backward') return 'backward';
    if (cue.kind === 'uncertain' || cue.kind === 'clock') return 'uncertain';
    return 'detected';
}

/** What a phrase counts as. `withStatus` adds "Not confirmed" to an unconfirmed phrase, for a tooltip that stands alone. */
export function cueDescription(cue: ResolvedCue, withStatus = true): string {
    const state = cueState(cue);
    if (state === 'conflict') return t('sceneTime.cue.conflict');
    if (cue.decision?.action === 'exclude') return t('sceneTime.cue.excluded');
    if (cue.decision?.action === 'clock') return t('sceneTime.cue.clockSet', { clock: clockOfDay(cue.decision.minutes) });
    if (cue.kind === 'manual') return t('sceneTime.cue.manual', { duration: elapsedLabel(cue.decision?.minutes ?? 0), elapsed: elapsedLabel(cue.elapsed) });
    if (cue.decision) return t(cue.decision.action === 'checkpoint' ? 'sceneTime.cue.checkpoint' : 'sceneTime.cue.advance', { duration: elapsedLabel(cue.decision.minutes), elapsed: elapsedLabel(cue.elapsed) });
    const kind = cue.kind === 'backward' ? 'sceneTime.cue.backwardCandidate' : cue.kind === 'clock' ? 'sceneTime.cue.clockCandidate'
        : cue.kind === 'checkpoint' ? 'sceneTime.cue.checkpointCandidate' : cue.kind === 'uncertain' ? 'sceneTime.cue.uncertainCandidate' : 'sceneTime.cue.advanceCandidate';
    return `${t(kind)}${cue.suggestedMinutes !== null ? ` · ${elapsedLabel(cue.suggestedMinutes)}` : ''}${withStatus ? ` · ${t('sceneTime.cue.notConfirmed')}` : ''}`;
}

/** Clock anchors are explicit; dawn/dusk and bare twelve-hour clocks stay unquantified. */
export function parseCueClock(quote: string): number | null {
    const text = quote.toLowerCase().replace(/\./g, '').trim();
    if (text === 'noon') return 720;
    if (text === 'midnight') return 0;
    const match = /^(\d{1,2})(?::(\d{2}))?\s*([ap]m)?$/.exec(text);
    if (!match) return null;
    const hour = Number(match[1]), minute = Number(match[2] || 0);
    if (minute > 59 || hour > 23 || (match[3] && (hour < 1 || hour > 12))) return null;
    if (!match[3] && hour <= 12) return null;
    return (match[3] ? hour % 12 + (match[3] === 'pm' ? 12 : 0) : hour) * 60 + minute;
}

/** The amount in the prose's own unit ("two weeks" → 2wk) while the minutes still match it; otherwise the reader's unit. */
function amountLabel(cue: ResolvedCue, minutes: number): string {
    if (cue.unit && cue.amount !== undefined && cue.suggestedMinutes !== null && Math.abs(minutes - cue.suggestedMinutes) < MINUTE_EPSILON) {
        return `${Number(cue.amount.toFixed(2))}${cue.unit}`;
    }
    return elapsedLabel(minutes);
}

/** The time key beside a cue, every unit abbreviated: +2h, −3wk, =8h, 11:15a, [10h], [3p]. */
export function cueMarkerLabel(cue: ResolvedCue): string | null {
    if (cue.decision?.action === 'clock') return cue.kind === 'manual' ? `[${clockOfDay(cue.decision.minutes)}]` : clockOfDay(cue.decision.minutes);
    if (cue.kind === 'manual') return `[${elapsedLabel(cue.decision?.minutes ?? 0)}]`;
    if (cue.kind === 'clock' && (!cue.decision || cue.decision.action === 'exclude')) {
        // The time the clock landed on ("at nine" → 9p after an afternoon), else the words' own reading.
        if (typeof cue.clockMinutes === 'number') return clockOfDay(cue.clockMinutes);
        const reading = readClockQuote(cue.quote);
        return reading === null ? cue.quote.trim().toLowerCase() : clockOfDay(reading.ambiguous ? guessHalf(reading.minutes) : reading.minutes);
    }
    const minutes = cue.decision?.action !== 'exclude' && cue.decision ? cue.decision.minutes : cue.suggestedMinutes;
    if (minutes === null) return null;
    const prefix = cue.decision?.action === 'checkpoint' || (!cue.decision && cue.kind === 'checkpoint') ? '='
        : cue.kind === 'backward' && !cue.decision ? '−' : '+';
    return `${prefix}${amountLabel(cue, minutes)}`;
}
