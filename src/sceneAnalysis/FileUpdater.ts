import type { Vault, TFile } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { snapshotFrontmatterFields } from '../utils/logVaultOps';
import { PULSE_UPDATE_KEYS, isPulseFlagOrStamp, recordPulseUpdated } from './data';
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
    let stamp = '';
    await plugin.app.fileManager.processFrontMatter(file, (fm) => {
      assertSourcesCurrent?.();
      const fmObj = fm as Record<string, unknown>;
      delete fmObj['previousSceneAnalysis'];
      delete fmObj['currentSceneAnalysis'];
      delete fmObj['nextSceneAnalysis'];
      clearPulseReviewWarning(fmObj);

      // Use single-field pattern: replace flag with timestamp (cleaner than two fields)
      const timestamp = now.toLocaleString(undefined, {
        year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true
      } as Intl.DateTimeFormatOptions);
      stamp = `${timestamp}${attribution ? ` by ${attribution}` : ' by Unknown Model'}`;

      // Remove old separate "Pulse Last Updated" field if it exists (legacy cleanup)
      delete fmObj['Pulse Last Updated'];

      // Replace flag with timestamp string (interpreted as false by normalizeBooleanValue),
      // matching any case/spacing variant and clearing secondary legacy alias flags.
      // A property with a similar name that holds the author's words is theirs: it stays,
      // and the stamp goes in Pulse Update.
      const normalizedTargets = new Set(PULSE_UPDATE_KEYS.map(key => key.toLowerCase().replace(/[\s_-]/g, '')));
      const matchingKeys = Object.keys(fmObj).filter(key => normalizedTargets.has(key.toLowerCase().replace(/[\s_-]/g, '')));
      const flagKeys = matchingKeys.filter(key => key === 'Pulse Update' || isPulseFlagOrStamp(fmObj[key]));
      const targetKey = flagKeys.length < matchingKeys.length
        ? 'Pulse Update'
        : PULSE_UPDATE_KEYS.find(key => flagKeys.includes(key)) ?? flagKeys[0] ?? 'Pulse Update';
      fmObj[targetKey] = stamp;
      for (const extraKey of flagKeys) {
        if (extraKey !== targetKey) delete fmObj[extraKey];
      }

      if (lines.previousSceneAnalysis.length) fmObj['previousSceneAnalysis'] = lines.previousSceneAnalysis;
      if (lines.currentSceneAnalysis.length) fmObj['currentSceneAnalysis'] = lines.currentSceneAnalysis;
      if (lines.nextSceneAnalysis.length) fmObj['nextSceneAnalysis'] = lines.nextSceneAnalysis;
    });
    // The note's stamp is for the author; Resume reads this time instead.
    recordPulseUpdated(plugin.settings, file.path, now);
    // This metadata is optional. A failed sidecar must never turn a saved Pulse into a failed run.
    if (triplet) {
      try {
        await plugin.pulsePassages.recordRun(triplet, lines, stamp);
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
