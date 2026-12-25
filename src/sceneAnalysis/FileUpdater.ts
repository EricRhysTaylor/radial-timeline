import type { Vault, TFile } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { snapshotFrontmatterFields } from '../utils/logVaultOps';
import { getPulseUpdateFlag, recordPulseUpdated } from './data';
import { fieldsChangedBy, getActiveFrontmatterMappings, normalizeFrontmatterKeys } from '../utils/frontmatter';
import { mappedTargetOf, pulseStamp, removablePulseFields, stampPulseUpdate } from '../utils/pulseUpdate';
import type { Triplet } from './TripletBuilder';
import type { SceneData, PulseLines } from './types';

export const PULSE_REVIEW_WARNING_FIELD = 'Pulse Review Warning';
/** Put a run's lines and its stamp in a scene's properties. */
function writePulse(fmObj: Record<string, unknown>, lines: PulseLines, stamp: string, mappings: Record<string, string> | undefined): void {
  delete fmObj['previousSceneAnalysis'];
  delete fmObj['currentSceneAnalysis'];
  delete fmObj['nextSceneAnalysis'];

  // An earlier run's warning, and the stamp's own field before it moved into Pulse Update.
  removablePulseFields(fmObj, [PULSE_REVIEW_WARNING_FIELD, 'Pulse Last Updated'], mappings).forEach(key => { delete fmObj[key]; });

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

    let saved: Record<string, unknown> = {};
    await plugin.app.fileManager.processFrontMatter(file, (fm) => {
      assertSourcesCurrent?.();
      const fmObj = fm as Record<string, unknown>;
      writePulse(fmObj, lines, stamp, mappings);
      saved = { ...fmObj };
    });
    // The note's stamp is for the author; Resume reads this time instead.
    recordPulseUpdated(plugin.settings, file.path, now, stamp);
    // This metadata is optional. A failed sidecar must never turn a saved Pulse into a failed run.
    if (triplet) {
      try {
        await plugin.pulsePassages.recordRun(triplet, lines, getPulseUpdateFlag(normalizeFrontmatterKeys(saved, mappings)));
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
    const mappings = getActiveFrontmatterMappings(plugin.settings);
    await plugin.app.fileManager.processFrontMatter(file, (fm) => {
      const fmObj = fm as Record<string, unknown>;
      removablePulseFields(fmObj, [PULSE_REVIEW_WARNING_FIELD], mappings).forEach(key => { delete fmObj[key]; });
      // Still there: the author's words. Mapped: their other field's name. Neither is written over.
      const free = !(PULSE_REVIEW_WARNING_FIELD in fmObj) && mappedTargetOf(PULSE_REVIEW_WARNING_FIELD, mappings) === undefined;
      if (free) fmObj[PULSE_REVIEW_WARNING_FIELD] = warning;
    });
    return true;
  } catch (e) {
    console.error('[setSceneAnalysisReviewWarning] Error updating warning marker:', e);
    return false;
  }
}
