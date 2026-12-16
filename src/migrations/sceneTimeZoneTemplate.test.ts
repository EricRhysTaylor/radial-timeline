import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../settings/defaults';
import type { RadialTimelineSettings } from '../types/settings';
import { addTimeZoneToSceneTemplateOnce, withTimeZoneTemplateLine } from './sceneTimeZoneTemplate';

describe('Time zone in saved scene templates', () => {
    it('adds an empty Time zone line right after When', () => {
        expect(withTimeZoneTemplateLine('Class: Scene\nAct: {{Act}}\nWhen: {{When}}\nDuration: 1 hour'))
            .toBe('Class: Scene\nAct: {{Act}}\nWhen: {{When}}\nTime zone:\nDuration: 1 hour');
    });

    it('keeps a template that has one, or has no When', () => {
        expect(withTimeZoneTemplateLine('When:\ntime zone: Europe/Rome')).toBe('When:\ntime zone: Europe/Rome');
        expect(withTimeZoneTemplateLine('Class: Scene\nAct: 1')).toBe('Class: Scene\nAct: 1');
    });

    it('goes after a When that runs over several lines', () => {
        expect(withTimeZoneTemplateLine('When:\n  - 2025\nAct: 1')).toBe('When:\n  - 2025\nTime zone:\nAct: 1');
    });

    it('runs once, so an author can take the line back out', () => {
        const settings = { ...DEFAULT_SETTINGS, sceneYamlTemplates: { base: 'Class: Scene\nWhen: {{When}}', advanced: '' } } as RadialTimelineSettings;
        expect(addTimeZoneToSceneTemplateOnce(settings)).toBe(true);
        expect(settings.sceneYamlTemplates?.base).toBe('Class: Scene\nWhen: {{When}}\nTime zone:');
        settings.sceneYamlTemplates = { base: 'Class: Scene\nWhen: {{When}}', advanced: '' };
        expect(addTimeZoneToSceneTemplateOnce(settings)).toBe(false);
        expect(settings.sceneYamlTemplates.base).toBe('Class: Scene\nWhen: {{When}}');
    });

    it('adds no second Time zone when the Advanced template has one', () => {
        const settings = { ...DEFAULT_SETTINGS, sceneYamlTemplates: { base: 'Class: Scene\nWhen: {{When}}', advanced: 'Place:\nTime Zone: Europe/Rome' } } as RadialTimelineSettings;
        expect(addTimeZoneToSceneTemplateOnce(settings)).toBe(true);
        expect(settings.sceneYamlTemplates?.base).toBe('Class: Scene\nWhen: {{When}}');
        expect(settings.sceneYamlTemplates?.advanced).toBe('Place:\nTime Zone: Europe/Rome');
    });

    it('leaves the new default template as it is', () => {
        expect(withTimeZoneTemplateLine(DEFAULT_SETTINGS.sceneYamlTemplates!.base)).toBe(DEFAULT_SETTINGS.sceneYamlTemplates!.base);
    });
});
