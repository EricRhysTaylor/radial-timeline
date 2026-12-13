import type { TimelineItem } from '../types';
import type { PulseGrade } from '../utils/sceneHelpers';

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

// A grade belongs only to the headline of the current scene. Neighbor
// findings can start with a number and a title, but never take that grade.
export function pulseFinding(line: string, grade?: PulseGrade) {
  // The writer permits slashes inside titles and comments. On a signed
  // finding the separator is the slash immediately after the sign.
  const signed = !grade && /(?:^|\s)[+?−-](?= \/ )/u.exec(line);
  const divider = signed ? signed.index + signed[0].length : line.indexOf(' / ');
  const head = (divider < 0 ? line : line.slice(0, divider)).trim();
  const comment = divider < 0 ? '' : line.slice(divider + 3);
  const graded = grade && head.match(/^-?\s*(?:(\d+(?:\.\d+)?)\s+)?([ABC])$/i);
  if (graded && graded[2].toUpperCase() === grade) {
    return { label: graded[1] ?? '', symbol: grade, comment };
  }
  const sign = head.match(/(?:^|\s)([+?−-])$/u);
  if (!sign) return { label: head, symbol: '', comment };
  return {
    label: head.slice(0, sign.index).trimEnd(),
    symbol: sign[1] === '-' ? '−' : sign[1],
    comment
  };
}
