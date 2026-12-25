import type { Vault, TFile } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { snapshotFrontmatterFields } from '../utils/logVaultOps';
import { getPulseUpdateFlag, recordPulseUpdated } from './data';
import { fieldsChangedBy, getActiveFrontmatterMappings, normalizeFrontmatterKeys } from '../utils/frontmatter';
import { compact, isMappedAnalysisField, isPulseStamp, mappedTargetOf, pulseStamp, rememberPulseStamps, removablePulseFields, stampPulseUpdate } from '../utils/pulseUpdate';
import { sections } from './passageLookup';
import type { Triplet } from './TripletBuilder';
import type { SceneData, PulseLines } from './types';

export const PULSE_REVIEW_WARNING_FIELD = 'Pulse Review Warning';
/** The analysis lists a run writes and a purge removes: not one whose name the author mapped to another field. */
export function analysisFieldsOf(mappings: Record<string, string> | undefined): Array<typeof sections[number]> {
  return sections.filter(key => !isMappedAnalysisField(key, mappings));
}

/** Put a run's lines and its stamp in a scene's properties. */
function writePulse(fmObj: Record<string, unknown>, lines: PulseLines, stamp: string, mappings: Record<string, string> | undefined): void {
  analysisFieldsOf(mappings).forEach(key => { delete fmObj[key]; });

  // An earlier run's warning, and the stamp's own fields before it moved into Pulse Update.
  removablePulseFields(fmObj, [PULSE_REVIEW_WARNING_FIELD, 'Pulse Last Updated', 'Beats Last Updated'], mappings).forEach(key => { delete fmObj[key]; });

  stampPulseUpdate(fmObj, stamp, mappings);

  for (const key of analysisFieldsOf(mappings)) if (lines[key].length) fmObj[key] = lines[key];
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
    const taken = sections.filter(key => lines[key].length && !analysisFieldsOf(mappings).includes(key));
    // Nothing is written then: a scene without its lines must not look done.
    if (taken.length) throw new Error(`The author mapped ${taken.join(', ')} to another property.`);
    await snapshotFrontmatterFields(plugin.app, [file], {
      operation: 'scene-analysis-refresh',
      selectFields: frontmatter => fieldsChangedBy(frontmatter, copy => writePulse(copy, lines, stamp, mappings)),
      meta: {
        scope: 'scene-note',
        path: file.path
      }
    });

    let saved: Record<string, unknown> = {};
    let replaced: string[] = [];
    await plugin.app.fileManager.processFrontMatter(file, (fm) => {
      assertSourcesCurrent?.();
      const fmObj = fm as Record<string, unknown>;
      replaced = Object.values(fmObj).filter(isPulseStamp);
      writePulse(fmObj, lines, stamp, mappings);
      saved = { ...fmObj };
    });
    // The note's stamp is for the author; Resume reads this time instead.
    recordPulseUpdated(plugin.settings, file.path, now);
    rememberPulseStamps(plugin.settings, [...replaced, stamp]);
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
    let written = false;
    await plugin.app.fileManager.processFrontMatter(file, (fm) => {
      const fmObj = fm as Record<string, unknown>;
      removablePulseFields(fmObj, [PULSE_REVIEW_WARNING_FIELD], mappings).forEach(key => { delete fmObj[key]; });
      // Still there: the author's words. Mapped: their other field's name. Neither is written over.
      written = !Object.keys(fmObj).some(key => compact(key) === compact(PULSE_REVIEW_WARNING_FIELD)) && mappedTargetOf(PULSE_REVIEW_WARNING_FIELD, mappings) === undefined;
      if (written) fmObj[PULSE_REVIEW_WARNING_FIELD] = warning;
    });
    return written;
  } catch (e) {
    console.error('[setSceneAnalysisReviewWarning] Error updating warning marker:', e);
    return false;
  }
}
