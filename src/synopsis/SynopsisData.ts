import type { TimelineItem } from '../types';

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
    return text ? [{ key, text }] : [];
  });
}

/** A saved finding carries its sign at the end of the label. Keep it
 * visible and leave punctuation and slashes in the comment untouched. */
export function pulseFinding(line: string) {
  const divider = line.indexOf(' / ');
  const label = (divider < 0 ? line : line.slice(0, divider)).trim();
  const sign = label.match(/(?:^|\s)([+?−-])$/u)?.[1];
  const tone = sign === '+' ? 'positive' : sign === '-' || sign === '−' ? 'negative' : 'neutral';
  return { label, tone, comment: divider < 0 ? '' : line.slice(divider + 3) };
}
