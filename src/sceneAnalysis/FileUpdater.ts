import type { Vault, TFile } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { snapshotFrontmatterFields } from '../utils/logVaultOps';
import { getPulseUpdateFlag, recordPulseUpdated } from './data';
import { getActiveFrontmatterMappings, normalizeFrontmatterKeys } from '../utils/frontmatter';
import { isPulseUpdateKey, pulseStamp, pulseUpdateHoldsWords, pulseUpdateKeyOf, pulseUpdateKeysIn } from '../utils/pulseUpdate';
import type { Triplet } from './TripletBuilder';
import type { SceneData, PulseLines } from './types';

export const PULSE_REVIEW_WARNING_FIELD = 'Pulse Review Warning';
const PULSE_REVIEW_WARNING_KEYS = [
  PULSE_REVIEW_WARNING_FIELD,
  'PulseReviewWarning',
  'pulsereviewwarning'
];
const SCENE_ANALYSIS_MANAGED_FIELDS = [
  'previousSceneAnalysis',
  'currentSceneAnalysis',
  'nextSceneAnalysis',
  'Pulse Last Updated',
  ...PULSE_REVIEW_WARNING_KEYS
];

function clearPulseReviewWarning(fmObj: Record<string, unknown>): void {
  PULSE_REVIEW_WARNING_KEYS.forEach(key => {
    delete fmObj[key];
  });
}

export async function updateSceneAnalysis(
  vault: Vault,
  file: TFile,
  lines: PulseLines,
  plugin: RadialTimelinePlugin,
  attribution: string | null,
  assertSourcesCurrent?: () => void,
  triplet?: Triplet<SceneData>
): Promise<boolean> {
  try {
    await snapshotFrontmatterFields(plugin.app, [file], {
      operation: 'scene-analysis-refresh',
      fields: SCENE_ANALYSIS_MANAGED_FIELDS,
      meta: {
        scope: 'scene-note',
        path: file.path
      }
    });

    const now = new Date();
    /** What Pulse Update holds after the write: the stamp, or the author's words. */
    let savedUpdate: unknown;
    await plugin.app.fileManager.processFrontMatter(file, (fm) => {
      assertSourcesCurrent?.();
      const fmObj = fm as Record<string, unknown>;
      delete fmObj['previousSceneAnalysis'];
      delete fmObj['currentSceneAnalysis'];
      delete fmObj['nextSceneAnalysis'];
      clearPulseReviewWarning(fmObj);

      // Remove old separate "Pulse Last Updated" field if it exists (legacy cleanup)
      delete fmObj['Pulse Last Updated'];

      // Replace flag with timestamp string (interpreted as false by normalizeBooleanValue),
      // matching any case/spacing variant and clearing secondary legacy alias flags.
      // A property with a similar name that holds the author's words is theirs: it stays,
      // and the stamp goes in Pulse Update.
      // When Pulse Update itself holds the author's words, there is nowhere for the stamp: it is left out.
      if (!pulseUpdateHoldsWords(fmObj)) {
        const matchingKeys = pulseUpdateKeysIn(fmObj);
        const flagKeys = matchingKeys.filter(key => isPulseUpdateKey(fmObj, key));
        const targetKey = flagKeys.length < matchingKeys.length ? 'Pulse Update' : pulseUpdateKeyOf(fmObj) ?? 'Pulse Update';
        fmObj[targetKey] = pulseStamp(now, attribution);
        for (const extraKey of flagKeys) {
          if (extraKey !== targetKey) delete fmObj[extraKey];
        }
      }
      savedUpdate = getPulseUpdateFlag(normalizeFrontmatterKeys(fmObj, getActiveFrontmatterMappings(plugin.settings)));

      if (lines.previousSceneAnalysis.length) fmObj['previousSceneAnalysis'] = lines.previousSceneAnalysis;
      if (lines.currentSceneAnalysis.length) fmObj['currentSceneAnalysis'] = lines.currentSceneAnalysis;
      if (lines.nextSceneAnalysis.length) fmObj['nextSceneAnalysis'] = lines.nextSceneAnalysis;
    });
    // The note's stamp is for the author; Resume reads this time instead.
    recordPulseUpdated(plugin.settings, file.path, now);
    // This metadata is optional. A failed sidecar must never turn a saved Pulse into a failed run.
    if (triplet) {
      try {
        await plugin.pulsePassages.recordRun(triplet, lines, savedUpdate);
      } catch {
        console.warn('[Pulse] Could not record passage sources.');
      }
    }
    return true;
  } catch (e) {
    console.error('[updateSceneBeats] Error updating file:', e);
    return false;
  }
}

export async function setSceneAnalysisReviewWarning(
  vault: Vault,
  file: TFile,
  plugin: RadialTimelinePlugin,
  warning: string
): Promise<boolean> {
  try {
    await plugin.app.fileManager.processFrontMatter(file, (fm) => {
      const fmObj = fm as Record<string, unknown>;
      clearPulseReviewWarning(fmObj);
      fmObj[PULSE_REVIEW_WARNING_FIELD] = warning;
    });
    return true;
  } catch (e) {
    console.error('[setSceneAnalysisReviewWarning] Error updating warning marker:', e);
    return false;
  }
}
