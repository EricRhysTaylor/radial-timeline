/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */

/*
 * The one place that knows how a Pulse line is written in a scene note and
 * how it is read back. Saving a Pulse, the number squares, the heatmap and the
 * scene hover all go through here, so they cannot disagree about a line.
 *
 * Two kinds of line:
 *   grade line    "[Number] Grade / Improvement"   first line of currentSceneAnalysis
 *   finding line  "[Number] Title Sign / Comment"  every other line; only a
 *                                                  neighbor list's first line has a number
 * Sign is "+" positive, "-" negative, "?" neutral. A title or comment may
 * contain " / ": on a finding line the divider is the one right after the sign.
 * With no comment, a title such as "Why ? / Who" would read as a sign and a comment;
 * that line ends in the divider's own " /", so its sign is still the one right before it.
 */

import type { Triplet } from './TripletBuilder';
import type { PulseFinding, PulseLines, ScenePulse } from './types';
import type { PulseGrade } from '../utils/sceneHelpers';

export type PulseSign = PulseFinding['sign'];

/** A grade line read back. sceneNumber is the text before the grade ("14.5"), or empty. */
export interface PulseGradeLine {
    sceneNumber: string;
    grade: PulseGrade;
    improvement: string;
}

/** A finding line read back. label keeps a neighbor's number ("13 Setup"); sign is null when none was found. */
export interface PulseFindingLine {
    label: string;
    sign: PulseSign | null;
    comment: string;
}

/** The scenes a Pulse was run on; prev or next is null at the manuscript's edges. */
export type PulseLineScenes = Triplet<{ sceneNumber: number | null; sceneNumberLabel?: string | null }>;

const DIVIDER = ' / ';

/** A saved line is one line: a line break inside a title or comment becomes a space. */
function oneLine(text: string): string {
    return text.replace(/\s+/g, ' ').trim();
}

function joinLine(lead: string[], comment: string): string {
    const head = lead.filter(Boolean).join(' ');
    const tail = oneLine(comment);
    return tail ? `${head}${DIVIDER}${tail}` : head;
}

function numberText(sceneNumber: number | string | null | undefined): string {
    return sceneNumber !== null && sceneNumber !== undefined && sceneNumber !== '' ? String(sceneNumber) : '';
}

/** "[Number] Grade / Improvement". A scene with no number gets none. */
export function formatGradeLine(sceneNumber: number | string | null, grade: PulseGrade, improvement: string): string {
    return joinLine([numberText(sceneNumber), grade], improvement);
}

/** "[Number] Title Sign / Comment". */
export function formatFindingLine(sceneNumber: number | string | null, finding: PulseFinding): string {
    const line = joinLine([numberText(sceneNumber), oneLine(finding.title), finding.sign], finding.comment);
    if (oneLine(finding.comment)) return line;
    const read = readFindingLine(line);
    return read.comment ? `${line} /` : line;
}

function findingLines(findings: PulseFinding[], sceneNumber: number | string | null): string[] {
    return findings.map((finding, index) => formatFindingLine(index === 0 ? sceneNumber : null, finding));
}

function sceneLabelOf(scene: { sceneNumber: number | null; sceneNumberLabel?: string | null }): number | string | null {
    return scene.sceneNumberLabel ?? scene.sceneNumber;
}

/**
 * A scene's Pulse as the lines saved in its note. The scene numbers are the
 * plugin's own, never the AI's. A neighbor the triplet does not have gets no
 * lines, whatever the AI sent.
 */
export function formatPulseLines(pulse: ScenePulse, scenes: PulseLineScenes): PulseLines {
    return {
        previousSceneAnalysis: scenes.prev ? findingLines(pulse.previousSceneAnalysis, sceneLabelOf(scenes.prev)) : [],
        currentSceneAnalysis: [
            formatGradeLine(sceneLabelOf(scenes.current), pulse.sceneGrade, pulse.improvement),
            ...findingLines(pulse.currentSceneAnalysis, null)
        ],
        nextSceneAnalysis: scenes.next ? findingLines(pulse.nextSceneAnalysis, sceneLabelOf(scenes.next)) : []
    };
}

/** A YAML list marker ("- ") left in front of a grade line is not part of it. */
function withoutListMarker(line: string): string {
    return line.trim().replace(/^-\s+(?=\S)/, '');
}

/** "[Number] Grade", then " / Improvement" or nothing. */
const GRADE_LINE = /^(?:(\d+(?:\.\d+)?)\s+)?([ABC])(?:\s*\/\s*(.*))?$/i;

/** The grade line's parts, or null when the line is not a grade line. */
export function readGradeLine(line: string): PulseGradeLine | null {
    const match = withoutListMarker(line).match(GRADE_LINE);
    if (!match) return null;
    return { sceneNumber: match[1] ?? '', grade: match[2].toUpperCase() as PulseGrade, improvement: (match[3] ?? '').trim() };
}

/** A sign standing alone right before the divider. "−" (minus sign) reads as "-". */
const SIGN_BEFORE_DIVIDER = /(?:^|\s)([+?−-])(?= \/ )/u;
const SIGN_AT_END = /(?:^|\s)([+?−-])$/u;
/** A line with no comment that keeps its divider: everything before the sign is the title. */
const SIGN_WITHOUT_COMMENT = /(?:^|\s)([+?−-]) \/$/u;

function toSign(symbol: string): PulseSign {
    return symbol === '−' ? '-' : symbol as PulseSign;
}

/**
 * The finding line's parts. A line with no sign keeps its whole head as the label.
 * With no sign before a divider, a sign that ends the line is the line's sign: "Cause / Effect ?" is the title
 * "Cause / Effect" with no comment, as every version has saved it. The plugin always writes a sign before a comment.
 * A leading "-" stays: a finding with no title is saved as "- / Comment".
 */
export function readFindingLine(line: string): PulseFindingLine {
    const text = line.trim();
    const bare = SIGN_WITHOUT_COMMENT.exec(text);
    if (bare) return { label: text.slice(0, bare.index).trimEnd(), sign: toSign(bare[1]), comment: '' };
    const signed = SIGN_BEFORE_DIVIDER.exec(text);
    if (!signed) {
        const endSign = text.match(SIGN_AT_END);
        if (endSign) {
            return { label: text.slice(0, endSign.index).trimEnd(), sign: toSign(endSign[1]), comment: '' };
        }
    }
    const divider = signed ? signed.index + signed[0].length : text.indexOf(DIVIDER);
    const head = (divider < 0 ? text : text.slice(0, divider)).trim();
    const comment = divider < 0 ? '' : text.slice(divider + DIVIDER.length).trim();
    const sign = head.match(SIGN_AT_END);
    if (!sign) return { label: head, sign: null, comment };
    return { label: head.slice(0, sign.index).trimEnd(), sign: toSign(sign[1]), comment };
}

/** A saved Pulse property's lines, without blank ones. */
export function savedPulseLines(text: string): string[] {
    return text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
}

/** The scene's grade: its current Pulse's first line, when that is a grade line. */
export function readSavedGrade(currentSceneAnalysis: unknown): PulseGrade | undefined {
    if (typeof currentSceneAnalysis !== 'string') return undefined;
    const [first] = savedPulseLines(currentSceneAnalysis);
    return first ? readGradeLine(first)?.grade : undefined;
}
