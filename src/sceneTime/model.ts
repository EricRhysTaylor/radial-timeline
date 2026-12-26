import { parseDuration, parseWhenField } from '../utils/date';
import { t } from '../i18n';
import { journeyClock, MINUTE_EPSILON, type ClockOrigin, type PlaceDecision, type SceneJourney, type ZoneChange } from './journeyClock';

export type CueKind = 'advance' | 'checkpoint' | 'clock' | 'uncertain' | 'backward' | 'manual';
/** `clock` sets the story clock to a time of day (`minutes` after midnight, 0–1439), the next time that hour comes round. */
export type TimeDecision = { action: 'add' | 'checkpoint' | 'clock' | 'exclude'; minutes: number } | PlaceDecision;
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
    /** The keys of the parts a spoken clock time was read in up to 8.9.0 ("past six", "forty-five minutes"); see `savedDecision`. */
    partKeys?: { hours?: Array<{ key: string; quote: string }>; minutes?: string; whole?: string };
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
    clockIssue?: string;
    /** The story clock after this cue; for a backward reference, the moment it points to. */
    clockLabel?: string;
    settingLabel?: string;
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
    journey?: SceneJourney;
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
// "a.m." or "p.m." after an hour, with or without a space: "a quarter past 9 am", "ten past 6pm", "at nine p.m.".
const MERIDIEM = `\\s*[ap]\\.?m\\.?`;
const QUALIFIERS = `((?:${MERIDIEM}|\\s+(?:${CLOCK_QUALIFIER}))*)`;
const CLOCK_PREPOSITION = 'at|by|until|till|around|about|after|before|past';
const SPELLED_CLOCK = new RegExp(`\\b(?:${CLOCK_PREPOSITION})\\s+(${HOUR_WORD})((?:[ \\t\\-‐‑]+(?:fifteen|thirty|forty[ \\t\\-‐‑]five))?)${QUALIFIERS}\\b`, 'gi');
// The spoken clock-time rules below match Community's lib/scene-time.ts (PR 345, 2026-12-09); change both together.
// Minutes before or after an hour, as people say them: "a quarter past six", "twenty to seven", "five and twenty
// past four", "ten minutes to midnight". A bare count is only five, ten, twenty or twenty-five; any other needs "minutes".
const MINUTE_COUNT = `\\d{1,2}|(?:twenty|thirty|forty|fifty)(?:[ \\t\\-‐‑]+(?:${ONES}))?|${ONES}|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|five and twenty`;
const SPOKEN_MINUTES = `quarter|half|(?:${MINUTE_COUNT})\\s+minutes?|minute|five and twenty|twenty[ \\t\\-‐‑]+five|twenty|ten|five`;
const SPOKEN_HOUR = `${HOUR_WORD}|noon|midnight|\\d{1,2}`;
const RELATIVE_CLOCK_BODY = `(?:a\\s+)?(${SPOKEN_MINUTES})\\s+(past|after|to|till|til|of)\\s+(${SPOKEN_HOUR})`;
const RELATIVE_CLOCK = new RegExp(`\\b${RELATIVE_CLOCK_BODY}${QUALIFIERS}\\b`, 'gi');
// "Half seven" is half past seven, as in British speech.
const HALF_HOUR_CLOCK = new RegExp(`\\bhalf\\s+(${HOUR_WORD})${QUALIFIERS}\\b`, 'gi');

/** The text after a phrase ends a clause: a comma, a full stop, a closing quote or the line's end. */
const clauseEnds = (after: string): boolean => /^\s*(?:[,.;:!?)—–"”’]|$)/.test(after);
/** What follows a time of day: the end of a clause, a name, or a word that starts the rest of a sentence. Never "people" or "of them". */
function timeFollows(after: string): boolean {
    return clauseEnds(after) || /^\s+[A-Z]/.test(after)
        || /^\s+(?:the|a|an|she|he|they|we|i|it|you|his|her|its|their|our|my|this|that|these|those|there|and|but|or|when|while|as|then|so|until|till|by|on|in|at|near|outside|inside|under|with|for|from|into|onto|beside|across|along|over|every|each|someone|everyone|nobody|today|tomorrow|yesterday)\b/i.test(after);
}
/**
 * After an hour at the start of a sentence: the end of a clause, a name, or a word that starts the rest of the
 * sentence. Stricter than `timeFollows`: "At one with the sea" and "At one in four houses" are not times. A capitalised
 * hour ("At Seven Dials") is a name, so it takes no capitalised word after it.
 */
function hourStartFollows(hour: string, after: string): boolean {
    return clauseEnds(after) || (/^[a-z]/.test(hour) && /^\s+[A-Z]/.test(after))
        || /^\s+(?:the|a|an|she|he|they|we|i|it|you|his|her|its|their|our|my|this|that|these|those|there|when|while|as|then|everyone|nobody|someone)\b/.test(after);
}
/** A phrase at the start of a sentence or a line: "At nine the ferry docked." */
const sentenceStart = (before: string): boolean => /(?:^\s*|[.!?…]["”’)]*\s+|[“"«(—–]\s*)$/.test(before);
/** Words that can only put a time of day next: "at twenty to seven", "until ten to nine", "struck ten to one". */
const STRONG_ANCHOR = 'at|until|till|around|nearly|almost|gone|just|struck|strikes|since';
const STRONG_ANCHOR_BEFORE = new RegExp(`\\b(?:${STRONG_ANCHOR})\\s+$`, 'i');
const strongAnchor = (before: string): boolean => STRONG_ANCHOR_BEFORE.test(before);
/** Words that put a time of day next: "at", "by", "it was". Never a bare "was": "the vote was five to four". */
const TIME_ANCHOR_BEFORE = new RegExp(`\\b(?:${STRONG_ANCHOR}|by|about|(?:it|time|clock)\\s+(?:was|is)|it['’]s|['’]twas)\\s+$`, 'i');
const timeAnchor = (before: string): boolean => TIME_ANCHOR_BEFORE.test(before);
/** An hour word just before: "one by one", "two by two". */
const HOUR_BEFORE = new RegExp(`\\b(?:${HOUR_WORD})\\s+$`, 'i');
/**
 * "One" after "after", "before" or "past" can be a person or a thing: "After one the others followed", "Before one
 * could answer". See `oneIsHour`.
 */
function pronounOne(match: RegExpExecArray): boolean {
    return /^one$/i.test(match[1]) && !match[2]?.trim() && /^(?:after|before|past)\b/i.test(match[0]);
}
/**
 * Such a "one" is an hour after "it was" or "just", before "when", at the end of a sentence, or before a comma in the
 * middle of one: "It was past one when she woke", "She left after one, and the house was quiet".
 */
function oneIsHour(after: string, before: string): boolean {
    return timeAnchor(before) || /^\s+when\b/i.test(after) || /^\s*(?:[.!?]|$)/.test(after) || (!sentenceStart(before) && clauseEnds(after)); // SAFE: boolean predicate, not a value default: one sign alone makes "one" an hour
}
/**
 * A range, a ratio or a score, never a time: "from five to ten", "the odds were ten to one", "the vote was five to
 * four", "they won by five to four".
 */
const rangeOrRatio = (before: string): boolean => /\b(?:from|between)\s+$|\b(?:odds|score|ratio|chances?|votes?|tally|margin|majority)\s+(?:[\w'’]+\s+){0,2}$|\b(?:won|lost|passed|carried|beat|beaten|defeated|led|leading|trailing|ahead|behind)\s+(?:by\s+)?$/i.test(before);
/** A score's tail: "five to four at halftime", "ten to two in favour". */
const SCORE_NEXT = /^\s+(?:at\s+half-?time|at\s+the\s+(?:break|half)|in\s+favou?r|against)\b/i;
const AMOUNT_NEXT = /^\s+(?:of|seconds?|minutes?|hours?|days?|weeks?|months?|years?|percent|per|times|more|out)\b/i;

/** A spoken "minutes past or to an hour" phrase reads as a time unless it is a range, a ratio or a count of things. */
function acceptRelativeClock(match: RegExpExecArray, after: string, before: string): boolean {
    const [, minutes, relation, hour, qualifier] = match;
    if (/^\d/.test(hour) && (Number(hour) < 1 || Number(hour) > 12)) return false;
    // "60 minutes past nine" is not a time of day; reading it would stop the clock.
    const count = readSpokenMinutes(minutes);
    if (count === null || count < 1 || count > 59) return false;
    const toward = !/^(?:past|after)$/i.test(relation);
    if (/^half$/i.test(minutes) && toward) return false;
    if (AMOUNT_NEXT.test(after)) return false;
    if (qualifier?.trim()) return true;
    // "a quarter past six", "half past seven": nothing else is said that way, except a fraction "of" something.
    // "A quarter to one kid" is a coin handed to a child: "quarter to" needs what follows a time, or a word before it.
    // After a colon too: "He checked his watch: a quarter to nine already."
    if (/^(?:quarter|half)$/i.test(minutes)) return !toward || timeFollows(after) || (!/^of$/i.test(relation) && (timeAnchor(before) || sentenceStart(before) || /:\s*$/.test(before)));
    if (!timeFollows(after)) return false;
    // Only "five to ten" can be a range, a ratio or a score; "from ten past nine" is a time.
    if (!toward) return true;
    if (rangeOrRatio(before) || SCORE_NEXT.test(after)) return false;
    // "Ten to one he's lying" is odds, and "five of ten" a count: these need a word that only a time follows.
    if (/^(?:one|1)$/i.test(hour) || /^of$/i.test(relation)) return strongAnchor(before) || /^\s+when\b/i.test(after);
    return timeAnchor(before) || sentenceStart(before);
}

/** Words shortened by an apostrophe after another word: "tell ‘em", "left 'cause", "waited 'til", "the ‘90s". */
const ELISION = /^(?:em|cause|cos|til|bout|round|nuff|n|\d0s)\b/;
/** "‘Tis" and "'Twas" are shortened wherever they stand, a line's start included. */
const ELISION_ANYWHERE = /^[Tt](?:is|was|were|will)\b/;
/** What follows a closing quote: "‘Not the Joneses’ he said." */
const QUOTE_SPEAKER = /^\s+(?:he|she|they|i|we|you|it|said|says|asked|replied|answered|whispered|called|cried|shouted|muttered)\b/;
/** Where a straight ' opens a quote: the line's start, a space, a bracket or another quotation mark. */
const OPENS_AFTER = /^$|[\s([“"«—–]/u;
/** A closing single quote further on: ’ or ' with no letter after it. */
const CLOSES_LATER = /[’'](?!\p{L})/u;

/**
 * Inside an open quotation mark where `lineBefore` ends: “…”, ‘…’, '…', «…» or straight double quotes. A ’ or ' inside
 * a word ("Ada’s", "It's") is an apostrophe, as is one that starts a shortened word ("tell ‘em", "'Twas"). A plural
 * possessive ("‘The Joneses’ boat leaves at seven,’ she said") does not end a quote that closes later on the line;
 * `lineAfter`, the rest of the line, says whether it does. Scare quotes ("called them ‘the regulars’ and left") close.
 */
function insideDialogue(lineBefore: string, lineAfter: string): boolean {
    let double = false, single = false;
    const chars = Array.from(lineBefore);
    chars.forEach((char, index) => {
        const previous = chars[index - 1] ?? '', next = chars[index + 1] ?? ''; // SAFE: past either end of the text there is no neighbouring character
        if (char === '“' || char === '«') double = true;
        else if (char === '”' || char === '»') double = false;
        else if (char === '"') double = !double;
        else if (char === '‘' || (char === "'" && OPENS_AFTER.test(previous) && /\S/.test(next))) {
            const word = chars.slice(index + 1, index + 7).join('');
            const elided = ELISION_ANYWHERE.test(word)
                || (ELISION.test(word) && /\p{L}[ \t]$/u.test(chars.slice(Math.max(0, index - 2), index).join('')));
            if (!elided) single = true;
        } else if ((char === '’' || char === "'") && !/\p{L}/u.test(next)) {
            const rest = chars.slice(index + 1).join('') + lineAfter;
            const possessive = single && /s/i.test(previous) && /^\s+[a-z]/.test(rest) && !QUOTE_SPEAKER.test(rest) && CLOSES_LATER.test(rest);
            if (!possessive) single = false;
        }
    });
    return double || single;
}

/** An hour as said: a twelve-hour clock's hour (1 to 12, `named` false), or noon or midnight (`named` true). */
function readHour(word: string): { minutes: number; named: boolean } | null {
    const text = word.toLowerCase();
    if (text === 'noon') return { minutes: 720, named: true };
    if (text === 'midnight') return { minutes: 0, named: true };
    const hour = /^\d+$/.test(text) ? Number(text) : HOURS[text];
    return hour >= 1 && hour <= 12 ? { minutes: (hour % 12) * 60, named: false } : null;
}

/** Minutes as said before "past" or "to": a quarter, half, "five and twenty", "twenty-five minutes". */
function readSpokenMinutes(phrase: string): number | null {
    const text = phrase.toLowerCase().replace(/\s+minutes?$/, '').trim();
    if (text === 'minute') return 1;
    if (text === 'quarter') return 15;
    if (text === 'half') return 30;
    if (text === 'five and twenty') return 25;
    if (/^\d+$/.test(text)) return Number(text) < 60 ? Number(text) : null;
    const parts = text.split(/[\s\-‐‑]+/);
    return parts.every(part => part in numberWords) ? parts.reduce((sum, part) => sum + numberWords[part], 0) : null;
}

const LEADING_PREPOSITION = new RegExp(`^(?:${CLOCK_PREPOSITION})\\s+`, 'i');
const RELATIVE_QUOTE = new RegExp(`^${RELATIVE_CLOCK_BODY}(.*)$`, 'i');
const HALF_QUOTE = new RegExp(`^half\\s+(${HOUR_WORD})(.*)$`, 'i');
const PLAIN_QUOTE = new RegExp(`^(${HOUR_WORD}|\\d{1,2})(?::(\\d{2})|[ \\t\\-‐‑]+(fifteen|thirty|forty[ \\t\\-‐‑]five))?(.*)$`, 'i');

/**
 * A clock word's time of day. `ambiguous` when it names an hour without saying morning or evening ("at nine sharp"):
 * `minutes` is then the morning reading, and the clock takes whichever of the two comes next.
 */
export function readClockQuote(quote: string): { minutes: number; ambiguous: boolean } | null {
    const exact = parseCueClock(quote);
    if (exact !== null) return { minutes: exact, ambiguous: false };
    const text = quote.trim().replace(LEADING_PREPOSITION, '');
    let hour: { minutes: number; named: boolean } | null = null, offset = 0, rest = '';
    const relative = RELATIVE_QUOTE.exec(text);
    const half = HALF_QUOTE.exec(text);
    const plain = PLAIN_QUOTE.exec(text);
    if (relative) {
        const minutes = readSpokenMinutes(relative[1]);
        if (minutes === null) return null;
        hour = readHour(relative[3]);
        offset = /^(?:past|after)$/i.test(relative[2]) ? minutes : -minutes;
        rest = relative[4];
    } else if (half) {
        hour = readHour(half[1]);
        offset = 30;
        rest = half[2];
    } else if (plain) {
        hour = readHour(plain[1]);
        offset = plain[2] !== undefined ? Number(plain[2]) : !plain[3] ? 0 : /^fif/i.test(plain[3]) ? 15 : /^thi/i.test(plain[3]) ? 30 : 45;
        if (offset > 59) return null;
        rest = plain[4];
    }
    if (!hour) return null;
    if (hour.named) return { minutes: (((hour.minutes + offset) % 1440) + 1440) % 1440, ambiguous: false };
    // "A quarter past 9 am" is 9:15 in the morning; "a quarter to 12 am" is 11:45 the evening before midnight.
    const meridiem = /^\s*([ap])\.?m\b/i.exec(rest);
    if (meridiem) return { minutes: ((((hour.minutes + (/p/i.test(meridiem[1]) ? 720 : 0) + offset) % 1440) + 1440) % 1440), ambiguous: false };
    const lower = rest.toLowerCase();
    const morning = /in the morning/.test(lower);
    // "A quarter to one" is 12:45: the twelve-hour clock wraps.
    const minutes = (((hour.minutes + offset) % 720) + 720) % 720;
    // "At night" is the evening until midnight, then the small hours: "eleven at night", but "half past twelve at night".
    const night = /at night|tonight/.test(lower);
    const evening = /in the (?:afternoon|evening)/.test(lower) || (night && minutes >= 300);
    return { minutes: minutes + (evening ? 720 : 0), ambiguous: !morning && !evening && !night };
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
        const group = byLine.get(cue.key) ?? []; // SAFE: the first cue on a line starts that line's group
        group.push(cue);
        byLine.set(cue.key, group);
    }
    for (const [lineKey, group] of byLine) {
        const byAnchor = new Map<string, TimeCue[]>();
        const contextCounts = new Map<string, number>();
        for (const cue of group) {
            const paragraph = JSON.stringify(['paragraph', lineKey, cue.context, cue.contextOffset]);
            cue.paragraphKey = paragraph;
            contextCounts.set(paragraph, (contextCounts.get(paragraph) ?? 0) + 1); // SAFE: counter; a first paragraph counts from zero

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
            const occurrences = byAnchor.get(anchor) ?? []; // SAFE: the first cue at an anchor starts that anchor's list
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

/** The phrases the scan looks for, in order: an earlier pattern's phrase keeps its words from a later one. */
const SCAN_PATTERNS: ReadonlyArray<{ regex: RegExp; kind: CueKind; span?: boolean; accept?: (match: RegExpExecArray, after: string, before: string) => boolean }> = [
    // "a quarter past six", "twenty to seven", "ten past nine": before the hour alone, so "past six" is not read on its own.
    { regex: RELATIVE_CLOCK, kind: 'clock', accept: acceptRelativeClock },
    // "at half nine", "Half seven, she thought." Not "Half one, half the other".
    { regex: HALF_HOUR_CLOCK, kind: 'clock', accept: (match, after, before) => !!match[2]?.trim()
        || (!rangeOrRatio(before) && !AMOUNT_NEXT.test(after) && !/^\s*,?\s*half\b/i.test(after) && timeFollows(after) && (timeAnchor(before) || sentenceStart(before))) },
    // A spelled-out hour after a preposition: "at nine sharp", "by eleven," "At nine the ferry docked." Without a word
    // like sharp it counts at the end of a clause, before "when", or at the start of a sentence; never "at two people",
    // "one by one", "two by two" or "After one the others followed".
    { regex: SPELLED_CLOCK, kind: 'clock', accept: (match, after, before) => !HOUR_BEFORE.test(before)
        && (!!match[3]?.trim() || (pronounOne(match) ? oneIsHour(after, before)
            : clauseEnds(after) || /^\s+when\b/i.test(after) || (sentenceStart(before) && hourStartFollows(match[1], after)))) },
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
    { regex: /\b(?:\d{1,2}:\d{2}(?:\s*[ap]\.?m\.?)?|\d{1,2}\s*[ap]\.?m\.?|(?:1[0-2]|0?[1-9])\s+o['’]clock|(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s+(?:o['’]clock|in the (?:morning|afternoon|evening)))\b|\b(?:midnight|noon|dawn|dusk|sunrise|sunset)\b/gi, kind: 'clock' },
    { regex: new RegExp(`\\b(${SPAN})\\b`, 'gi'), kind: 'uncertain', span: true }
];

const HOUR_ONLY = new RegExp(`^(?:${HOUR_WORD})$`, 'i');
/** 8.9.0's clock-word pattern, from an hour on: "six o'clock", "six in the morning", "6 pm", "noon". */
const OLD_HOUR_CLOCK = /^(?:\d{1,2}\s*[ap]\.?m\.?|(?:1[0-2]|0?[1-9])\s+o['’]clock|(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s+(?:o['’]clock|in the (?:morning|afternoon|evening))|midnight|noon)\b/i;
/**
 * In 8.9.0 and earlier a spoken clock time was read in parts: "past six" in "a quarter past six", or "six in the
 * morning" in "ten to six in the morning", was a clock phrase of its own, and "forty-five minutes" in "forty-five
 * minutes past nine" a span. The keys those parts had, so a choice an author saved on one still applies to the whole
 * phrase. Only a part's own line key is known here: on a line repeated word for word, 8.9.0 keyed choices by
 * occurrence, and those don't carry.
 */
function clockPartKeys(match: RegExpExecArray, line: string, offset: number): TimeCue['partKeys'] {
    const [phrase, minutes, relation, hour] = match;
    const minutesEnd = phrase.indexOf(minutes) + minutes.length;
    const relationAt = phrase.indexOf(relation, minutesEnd);
    const hourAt = phrase.indexOf(hour, relationAt + relation.length);
    const hours: Array<{ key: string; quote: string }> = [];
    if (/^(?:past|after|till)$/i.test(relation) && HOUR_ONLY.test(hour)) {
        const quote = phrase.slice(relationAt);
        hours.push({ key: JSON.stringify([line, offset + relationAt, quote]), quote });
    }
    const bare = OLD_HOUR_CLOCK.exec(line.slice(offset + hourAt));
    if (bare) hours.push({ key: JSON.stringify([line, offset + hourAt, bare[0]]), quote: bare[0] });
    const keys: NonNullable<TimeCue['partKeys']> = {};
    if (hours.length) keys.hours = hours;
    if (/minutes?$/i.test(minutes)) keys.minutes = JSON.stringify([line, offset, phrase.slice(0, minutesEnd)]);
    // 8.10.0 ended the phrase before a.m. or p.m.: "a quarter past 6" in "a quarter past 6 pm".
    const meridiem = new RegExp(MERIDIEM, 'i').exec(phrase.slice(hourAt + hour.length));
    if (meridiem) keys.whole = JSON.stringify([line, offset, phrase.slice(0, hourAt + hour.length + meridiem.index)]);
    return keys.hours || keys.minutes || keys.whole ? keys : undefined;
}

/** Every occurrence is retained; detection proposes interpretations and never confirms them. */
export function scanSceneTime(source: string): SceneTimeScan {
    const text = maskNonProse(source);
    const lines = text.split('\n');
    const proseLines = new Set<number>();
    lines.forEach((line, index) => { if (line.trim()) proseLines.add(index); });
    const indices = Array.from(proseLines);
    const cues: TimeCue[] = [];
    for (const pattern of SCAN_PATTERNS) {
        let match: RegExpExecArray | null;
        pattern.regex.lastIndex = 0;
        while ((match = pattern.regex.exec(text)) !== null) {
            const from = match.index;
            const to = from + match[0].length;
            // A word boundary also occurs inside a hyphenated number. Never accept its suffix.
            const before = text.slice(0, from);
            if (/[a-z0-9][-\u2010\u2011]$/i.test(before) || NUMBER_TAIL.test(before)) continue;
            if (cues.some(cue => cue.from < to && cue.to > from)) continue;
            const lineStart = source.lastIndexOf('\n', from - 1) + 1;
            const textLineEnd = text.indexOf('\n', to);
            if (pattern.accept && !pattern.accept(match, text.slice(to, textLineEnd < 0 ? text.length : textLineEnd), text.slice(lineStart, from))) continue;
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
            const lineText = source.slice(lineStart, lineEnd);
            const partKeys = pattern.regex === RELATIVE_CLOCK ? clockPartKeys(match, lineText, from - lineStart) : undefined;
            cues.push({ key: JSON.stringify([lineText, from - lineStart, match[0]]), from, to,
                line: text.slice(0, from).split('\n').length - 1, quote: match[0], context, contextOffset: from - paragraphStart,
                kind: pattern.kind, suggestedMinutes: span ? span.minutes : null, ...(span ? { amount: span.amount, unit: span.unit } : {}),
                ...(insideDialogue(source.slice(lineStart, from), source.slice(from, lineEnd)) ? { dialogue: true } : {}), ...(partKeys ? { partKeys } : {}) });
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

/**
 * The author's choice for a phrase. A choice saved on a part of a spoken clock time in 8.9.0 or earlier still applies to the
 * whole phrase: leaving the part out leaves the phrase out, and a time set on its hour moves by the phrase's minutes
 * ("past six" set to 6p makes "a quarter past six" 6:15p). A duration confirmed on "forty-five minutes" does not carry
 * to "forty-five minutes past nine", which is now a time of day. A choice 8.10.0 saved on "a quarter past 6" applies to
 * "a quarter past 6 pm", which 8.10.0 read without its "pm".
 */
export function savedDecision(cue: TimeCue, decisions: Record<string, TimeDecision>): TimeDecision | undefined {
    const saved = decisions[savedDecisionKey(cue, decisions)];
    if (saved || !cue.partKeys) return saved;
    const { hours = [], minutes, whole } = cue.partKeys;
    if (whole && decisions[whole]) return decisions[whole];
    const part = hours.find(item => decisions[item.key]);
    const onHour = part ? decisions[part.key] : undefined;
    if (onHour?.action === 'exclude') return onHour;
    if (onHour?.action === 'clock' && part) {
        const whole = readClockQuote(cue.quote), hour = readClockQuote(part.quote);
        if (whole && hour) {
            // The phrase's minutes before or after its hour, within an hour: "ten till twelve" is 10 minutes before
            // twelve, though the twelve-hour clock reads it as 11:50 and twelve as 0:00.
            const shift = ((((whole.minutes - hour.minutes) % 720) + 720) % 720 + 360) % 720 - 360;
            return { action: 'clock', minutes: (((onHour.minutes + shift) % 1440) + 1440) % 1440 };
        }
    }
    const onMinutes = minutes ? decisions[minutes] : undefined;
    return onMinutes?.action === 'exclude' ? onMinutes : undefined;
}

/** The next time the clock reads `minuteOfDay`, at or after `clock`: a clock never runs backward. */
function nextAt(clock: number, minuteOfDay: number): number {
    const day = Math.floor(clock / 1440);
    const candidate = day * 1440 + minuteOfDay;
    return candidate >= clock - MINUTE_EPSILON ? candidate : candidate + 1440;
}

export function resolveSceneTime(scan: SceneTimeScan, decisions: Record<string, TimeDecision>, when?: unknown, duration?: unknown,
    travel?: { origin: ClockOrigin | null; changes: ZoneChange[] }): SceneTimeSnapshot {
    const trip = travel && journeyClock(when, travel.origin, travel.changes);
    const axis = trip?.axis;
    const changes = trip?.journey.changes ?? [];
    let stop = 0;
    const local = (value: number): number => axis ? axis.local(value) : value;
    const nextReading = (value: number, reading: number): number => axis ? axis.next(value, reading) : nextAt(value, reading);
    const parsedWhen = typeof when === 'string' ? parseWhenField(when) : null;
    const base = parsedWhen ? new Date(parsedWhen.getTime()) : null;
    base?.setHours(0, 0, 0, 0);
    const startMinutes = trip ? axis?.start ?? null : parsedWhen && typeof when === 'string' && /\d:\d|\d\s*[ap]m\b/i.test(when)
        ? parsedWhen.getHours() * 60 + parsedWhen.getMinutes() : null;
    let elapsed = 0;
    let estimate = 0;
    let confirmed = 0;
    let pending = 0;
    let conflict = !!trip?.journey.issue;
    let clock: number | null = startMinutes;
    let estimatedClock = false;
    function setting(value: number): string | undefined {
        return axis && stop && travel?.origin ? storyClockLabel(axis.local(value, travel.origin.home), base) : undefined;
    }
    function arrive(line: number): void {
        if (!axis) return;
        while (stop < changes.length && (changes[stop].line ?? Infinity) <= line) {
            const arrival = changes[stop++];
            axis.change(arrival);
            if (clock !== null) {
                arrival.label = storyClockLabel(local(clock), base);
                arrival.setting = setting(clock);
                arrival.estimated = estimatedClock;
            }
        }
    }
    const cues = scan.cues.map((cue): ResolvedCue => {
        arrive(cue.line);
        const decision = savedDecision(cue, decisions);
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
                if (clock !== null) { const delta = nextReading(clock, decision.minutes) - clock; elapsed += delta; estimate += delta; }
                else if (trip) {
                    conflict = true;
                    cueConflict = true;
                    trip.journey.issue ??= t('sceneTime.travel.lostClock');
                }
            }
            else if (decision.minutes < elapsed - (axis ? MINUTE_EPSILON : 0)) { conflict = true; cueConflict = true; }
            else {
                // A confirmed journey checkpoint replaces prior guesses, matching
                // the clock reset below. It cannot undo confirmed time.
                elapsed = decision.minutes;
                estimate = axis ? elapsed : Math.max(estimate, elapsed);
            }
        }
        const resolved: ResolvedCue = { ...cue, decision, elapsed, estimated: estimate, conflict: cueConflict };
        if (cueConflict && decision?.action === 'clock' && trip) resolved.clockIssue = trip.journey.issue;
        // A plan or a mention in dialogue leaves the clock where it is until the author confirms it.
        if (decision?.action === 'exclude' || (cue.dialogue && !decision)) return resolved;
        if (cue.kind === 'backward' && !decision) {
            // A memory points back in time; the scene's clock stays where it was.
            if (clock !== null && cue.suggestedMinutes !== null) {
                resolved.clockLabel = storyClockLabel(local(clock - cue.suggestedMinutes), base, true);
                resolved.clockEstimated = true;
            }
            return resolved;
        }
        const before = clock;
        if (decision?.action === 'checkpoint') {
            // A conflicting checkpoint needs review. Keep the last known
            // instant so the next local reading cannot count those hours twice.
            if (!axis || !cueConflict) {
                clock = startMinutes === null ? null : startMinutes + decision.minutes;
                estimatedClock = false;
            }
        } else if (decision?.action === 'add') {
            if (clock !== null) clock += decision.minutes;
        } else if (decision?.action === 'clock') {
            clock = clock === null ? (trip ? null : decision.minutes) : nextReading(clock, decision.minutes);
            // A confirmed wall reading still depends on which day the journey
            // reached. Only an elapsed checkpoint replaces preceding guesses.
            if (!axis) estimatedClock = false;
        } else if (cue.kind === 'clock') {
            const reading = readClockQuote(cue.quote);
            if (!reading) clock = null;
            else if (clock === null) clock = trip ? null : reading.ambiguous ? guessHalf(reading.minutes) : reading.minutes;
            else {
                const from = clock;
                // "At nine" is whichever nine o'clock comes next.
                clock = reading.ambiguous ? Math.min(nextReading(from, reading.minutes), nextReading(from, reading.minutes + 720)) : nextReading(from, reading.minutes);
                // Count only the added minutes on the continuous axis. Confirmed
                // totals keep their original precision, even for seconds.
                if (axis) {
                    estimate += clock - from;
                    resolved.estimated = estimate;
                }
            }
            estimatedClock = true;
        } else if ((cue.kind === 'advance' || cue.kind === 'uncertain') && cue.suggestedMinutes !== null) {
            // Every key that shows an amount (+90m) moves the estimated clock, as it adds to the estimated total.
            if (clock !== null) clock += cue.suggestedMinutes;
            estimatedClock = true;
        } else if (cue.kind === 'checkpoint' && cue.suggestedMinutes !== null) {
            // An unconfirmed earlier checkpoint cannot rewind a journey.
            clock = startMinutes === null ? null : startMinutes + (axis ? estimate : cue.suggestedMinutes);
            if (!axis || clock !== before) estimatedClock = true;
        } else estimatedClock = true;
        resolved.clockMinutes = clock === null ? null : local(clock);
        resolved.clockMoves = clock !== null && clock !== before;
        resolved.clockEstimated = estimatedClock || cueConflict;
        if (clock !== null) {
            resolved.clockLabel = storyClockLabel(local(clock), base);
            resolved.settingLabel = setting(clock);
        }
        return resolved;
    });
    arrive(Infinity);
    const end = clock === null ? null : local(clock);
    const sceneClock: SceneClock = { base, start: startMinutes, startLabel: startMinutes === null ? null : storyClockLabel(startMinutes, base),
        startDateLabel: base ? sceneDayLabel(base, 0) : null,
        end, endLabel: end === null ? null : storyClockLabel(end, base),
        endEstimated: axis ? estimatedClock : cues.some(cue => cue.clockMinutes !== undefined && cue.clockEstimated),
        endTimeLabel: end === null ? null : clockOfDay(end),
        // A When with no time and no clock in the prose ends on its own day; a clock the prose lost has no end day.
        endDateLabel: !base || trip?.journey.issue ? null : end !== null ? sceneDayLabel(base, end) : startMinutes === null ? sceneDayLabel(base, 0) : null };
    return { ...scan, ...(trip ? { journey: trip.journey } : {}), cues, elapsed, estimated: estimate, confirmed, pending, conflict, duration: durationTrack(cues, elapsed, estimate, duration), clock: sceneClock };
}

/** The clock a paragraph on `line` starts from: the last clock before it, or the scene's start. Null when unknown. */
export function clockBefore(snapshot: SceneTimeSnapshot, line: number): { label: string; estimated: boolean } | null {
    let result = snapshot.clock.startLabel === null ? null : { label: snapshot.clock.startLabel, estimated: false };
    const change = snapshot.journey?.changes.slice().reverse().find(item => item.line !== null && item.line <= line);
    if (change) result = change.label ? { label: change.label, estimated: !!change.estimated } : null;
    for (const cue of snapshot.cues) {
        if (cue.line >= line) break;
        if (change?.line != null && cue.line < change.line) continue;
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

/** Prose within this fraction of the declared duration matches it; exact agreement is rare with rounded cues. */
const DURATION_LEEWAY = 0.1;
/** A confirmed journey checkpoint can replace a prior guess and bring the scene back inside its duration. */
function durationTrack(cues: ResolvedCue[], elapsed: number, estimate: number, duration: unknown): SceneDurationTrack | null {
    const ms = typeof duration === 'string' ? parseDuration(duration) : null;
    if (ms === null || !(ms > 0)) return null;
    const planned = ms / 60000;
    const limit = planned * (1 + DURATION_LEEWAY);
    // The leeway decides whether the prose runs over; the line still stops where the declared duration runs out.
    let stop: ResolvedCue | undefined;
    if (estimate > limit) {
        for (const cue of cues) {
            if (cue.estimated <= planned + MINUTE_EPSILON) stop = undefined;
            else stop ??= cue;
        }
    }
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
    if (state === 'conflict') return cue.clockIssue ?? t('sceneTime.cue.conflict');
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
    // "9:30" could be morning or evening; "09:30" and "00:30" are written on a 24-hour clock.
    if (!match[3] && hour <= 12 && !/^0/.test(match[1])) return null;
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
    // An excluded phrase keeps the sign it was read with: "two days earlier" stays −2d, "ten hours had passed since" stays =10h.
    const asRead = !cue.decision || cue.decision.action === 'exclude';
    const prefix = cue.decision?.action === 'checkpoint' || (asRead && cue.kind === 'checkpoint') ? '='
        : cue.kind === 'backward' && asRead ? '−' : '+';
    return `${prefix}${amountLabel(cue, minutes)}`;
}
