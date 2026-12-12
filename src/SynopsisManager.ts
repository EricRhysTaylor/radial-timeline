import { shouldDisplayMissingWhenWarning, buildChronologicalPlacements, sceneKey } from './utils/sceneHelpers';
import { parseWhenField } from './utils/date';
import { zoneProblemMessage } from './utils/sceneClockLabel';
import { t } from './i18n';
import type { TimelineItem } from './types';

export function buildMissingWhenMessage(scene: TimelineItem, context: TimelineItem[]): string | null {
    // A Time zone that names no zone always says so: the When is written, but can't be placed.
    if (scene.timeZoneProblem) return zoneProblemMessage(scene.timeZoneProblem);
    if (!shouldDisplayMissingWhenWarning(scene)) return null;
    const rawWhen = typeof scene.rawFrontmatter?.When === 'string' ? scene.rawFrontmatter.When.trim() : '';
    if (rawWhen && !parseWhenField(rawWhen)) return t('sceneTime.label.invalidWhen');
    const placement = buildChronologicalPlacements(context).get(sceneKey(scene));
    if (!placement?.anchor) return t('sceneTime.label.undatedNarrative');
    return t(placement.beforeAnchor ? 'sceneTime.label.undatedBefore' : 'sceneTime.label.undatedAfter', {
      scene: placement.anchor.title || ''
    });
  }
