import type { RadialTimelineSettings } from '../types/settings';

/**
 * New scene templates carry an empty Time zone line right after When (time
 * zones design, 2026-12-11). A template saved before that keeps its own text,
 * so this adds the line once and stamps the settings: an author who takes it
 * out of their template later keeps it out. Scenes are never touched here.
 */
export const SCENE_TIME_ZONE_TEMPLATE_VERSION = 1;

/** The template with an empty `Time zone:` line after its When field; unchanged when it has one or has no When. */
export function withTimeZoneTemplateLine(base: string): string {
    const lines = base.split('\n');
    if (lines.some(line => /^time[\s_-]*zone\s*:/i.test(line))) return base;
    const whenIndex = lines.findIndex(line => /^when\s*:/i.test(line));
    if (whenIndex < 0) return base;
    // A When field may run on (a list or an indented value); the line goes after all of it.
    let end = whenIndex + 1;
    while (end < lines.length && /^(\s+\S|-\s)/.test(lines[end])) end++;
    lines.splice(end, 0, 'Time zone:');
    return lines.join('\n');
}

/** Returns true when settings changed and should be saved. */
export function addTimeZoneToSceneTemplateOnce(settings: RadialTimelineSettings): boolean {
    const stamp = settings.sceneTimeZoneTemplateVersion;
    if (typeof stamp === 'number' && stamp >= SCENE_TIME_ZONE_TEMPLATE_VERSION) return false;
    const templates = settings.sceneYamlTemplates;
    if (templates?.base) settings.sceneYamlTemplates = { ...templates, base: withTimeZoneTemplateLine(templates.base) };
    settings.sceneTimeZoneTemplateVersion = SCENE_TIME_ZONE_TEMPLATE_VERSION;
    return true;
}
