import type { TimelineItem } from '../types';
import type { PulseGrade } from '../utils/sceneHelpers';
import { readFindingLine, readGradeLine } from '../sceneAnalysis/pulseLines';

export function isOverdueAndIncomplete(scene: Pick<TimelineItem, 'due' | 'status'>, today: Date = new Date()): boolean {
  const dueString = scene.due;
  if (!dueString || typeof dueString !== 'string') return false;
  const parts = dueString.split('-').map(Number);
  if (parts.length !== 3 || parts.some(isNaN)) return false;
  const [dueYear, dueMonth1, dueDay] = parts;
  const dueMonth = dueMonth1 - 1;

  const todayY = today.getFullYear();
  const todayM = today.getMonth();
  const todayD = today.getDate();

  let isOverdue = false;
  if (dueYear < todayY) isOverdue = true; else if (dueYear === todayY) {
    if (dueMonth < todayM) isOverdue = true; else if (dueMonth === todayM) {
      if (dueDay < todayD) isOverdue = true;
    }
  }

  let normalizedStatus = '';
  if (scene.status) {
    if (Array.isArray(scene.status) && scene.status.length > 0) normalizedStatus = String(scene.status[0]).trim().toLowerCase();
    else if (typeof scene.status === 'string') normalizedStatus = scene.status.trim().toLowerCase();
  }
  const isComplete = normalizedStatus === 'complete' || normalizedStatus === 'done';
  return isOverdue && !isComplete;
}

export type SavedPulseKey = 'previousSceneAnalysis' | 'currentSceneAnalysis' | 'nextSceneAnalysis';
export type SavedPulseScene = Partial<Record<SavedPulseKey, string>>;

/**
 * The saved pulse blocks a scene's hover shows, in reading order.
 *
 * Saved pulse is the writer's data, so it shows whether or not AI is on;
 * only running a new analysis needs AI. The neighbor blocks follow the
 * "full triplet" setting.
 */
export function selectSavedPulseBlocks(
  scene: SavedPulseScene,
  showTripletNeighbors: boolean
): Array<{ key: SavedPulseKey; text: string }> {
  const keys: SavedPulseKey[] = showTripletNeighbors
    ? ['previousSceneAnalysis', 'currentSceneAnalysis', 'nextSceneAnalysis']
    : ['currentSceneAnalysis'];
  return keys.flatMap(key => {
    const text = scene[key];
    return text?.trim() ? [{ key, text }] : [];
  });
}

/** A saved Pulse line as the hover shows it: a label, a symbol to draw, and a comment. */
export interface PulseRow {
  label: string;
  /** "A", "B" or "C" on the grade line; "+", "−" (minus sign) or "?" on a finding; empty when none. */
  symbol: PulseGrade | '+' | '−' | '?' | '';
  comment: string;
  /** True when this is the current scene's grade line. */
  graded: boolean;
}

/**
 * Reads a saved Pulse line for the hover, with the Pulse line module that
 * also writes it. Only the current scene's first line can be its grade line:
 * a neighbor's first line can start with a number and a title, but never
 * takes a grade.
 */
export function pulseRow(line: string, gradeLine = false): PulseRow {
  const graded = gradeLine ? readGradeLine(line) : null;
  if (graded) return { label: graded.sceneNumber, symbol: graded.grade, comment: graded.improvement, graded: true };
  const finding = readFindingLine(line);
  const symbol = finding.sign === '-' ? '−' : finding.sign ?? '';
  return { label: finding.label, symbol, comment: finding.comment, graded: false };
}
