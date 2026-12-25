import type { Vault, TFile } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { snapshotFrontmatterFields } from '../utils/logVaultOps';
import { getPulseUpdateFlag, recordPulseUpdated } from './data';
import { fieldsChangedBy, getActiveFrontmatterMappings, normalizeFrontmatterKeys } from '../utils/frontmatter';
import { pulseStamp, removablePulseFields, stampPulseUpdate } from '../utils/pulseUpdate';
import type { Triplet } from './TripletBuilder';
import type { SceneData, PulseLines } from './types';

export const PULSE_REVIEW_WARNING_FIELD = 'Pulse Review Warning';
const PULSE_REVIEW_WARNING_KEYS = [
  PULSE_REVIEW_WARNING_FIELD,
  'PulseReviewWarning',
  'pulsereviewwarning'
];

function clearPulseReviewWarning(fmObj: Record<string, unknown>): void {
  PULSE_REVIEW_WARNING_KEYS.forEach(key => {
    delete fmObj[key];
  });
}

/** Put a run's lines and its stamp in a scene's properties. */
function writePulse(fmObj: Record<string, unknown>, lines: PulseLines, stamp: string, mappings: Record<string, string> | undefined): void {
  delete fmObj['previousSceneAnalysis'];
  delete fmObj['currentSceneAnalysis'];
  delete fmObj['nextSceneAnalysis'];
  clearPulseReviewWarning(fmObj);

  // The stamp's own field, before it moved into Pulse Update.
  removablePulseFields(fmObj, ['Pulse Last Updated'], mappings).forEach(key => { delete fmObj[key]; });

  stampPulseUpdate(fmObj, stamp, mappings);

  if (lines.previousSceneAnalysis.length) fmObj['previousSceneAnalysis'] = lines.previousSceneAnalysis;
  if (lines.currentSceneAnalysis.length) fmObj['currentSceneAnalysis'] = lines.currentSceneAnalysis;
  if (lines.nextSceneAnalysis.length) fmObj['nextSceneAnalysis'] = lines.nextSceneAnalysis;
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
    const now = new Date();
    const stamp = pulseStamp(now, attribution);
    const mappings = getActiveFrontmatterMappings(plugin.settings);
    await snapshotFrontmatterFields(plugin.app, [file], {
      operation: 'scene-analysis-refresh',
      selectFields: frontmatter => fieldsChangedBy(frontmatter, copy => writePulse(copy, lines, stamp, mappings)),
      meta: {
        scope: 'scene-note',
        path: file.path
      }
    });

    /** What Pulse Update holds after the write: the stamp, or the author's words. */
    let savedUpdate: unknown;
    await plugin.app.fileManager.processFrontMatter(file, (fm) => {
      assertSourcesCurrent?.();
      const fmObj = fm as Record<string, unknown>;
      writePulse(fmObj, lines, stamp, mappings);
      savedUpdate = getPulseUpdateFlag(normalizeFrontmatterKeys(fmObj, mappings));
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
