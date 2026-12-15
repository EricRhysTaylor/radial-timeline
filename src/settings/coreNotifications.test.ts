import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeElement } from '../../tests/mocks/fakeDom';
import type RadialTimelinePlugin from '../main';
import { DEFAULT_SETTINGS } from './defaults';
import { renderCoreNotifications } from './coreNotifications';
import { getAllRefactorAlertIds, TEMPLATE_HOTFIX_ALERT_ID } from './refactorAlerts';
import { POV_TO_NARRATION_ALERT_ID } from '../utils/narrationMigration';
import { applyPovToNarration } from './povToNarrationAlert';
import { waitForMetadataResolved } from '../utils/metadataCacheWait';

vi.mock('../../tests/mocks/obsidian', async original => {
    const { FakeSetting, FakeNotice } = await import('../../tests/mocks/fakeDom');
    return { ...await original<typeof import('../../tests/mocks/obsidian')>(), Setting: FakeSetting, Notice: FakeNotice };
});
vi.mock('../utils/domTooltip', () => ({ setAccessibleLabel: vi.fn(), setTooltip: vi.fn() }));
vi.mock('./povToNarrationAlert', () => ({ applyPovToNarration: vi.fn(), renderPovReviewList: vi.fn() }));
vi.mock('../utils/metadataCacheWait', () => ({ waitForMetadataResolved: vi.fn(async () => undefined) }));

function setup(ids: string[], scenes: Record<string, string>[] = []) {
    const root = new FakeElement();
    const editor = { viewTemplate: vi.fn(), refreshTemplate: vi.fn() };
    const settings = {
        ...DEFAULT_SETTINGS, books: [{ sourceFolder: 'Book' }], dismissedAlerts: [] as string[],
        installAlertBaseline: getAllRefactorAlertIds().filter(id => !ids.includes(id)),
        sceneYamlTemplates: { base: 'Class: Scene\nPOV:', advanced: 'Revision: 2' },
        hoverMetadataFields: [{ key: 'Revision', label: 'My revision' }],
        templateHotfixHistory: ids.includes(TEMPLATE_HOTFIX_ALERT_ID) ? [{ acknowledged: false }] : [],
    };
    const getMarkdownFiles = vi.fn(() => scenes.map((frontmatter, i) => ({ path: `Book/${i}.md`, frontmatter })));
    const plugin = {
        settings, saveSettings: vi.fn(),
        app: { vault: { getMarkdownFiles }, metadataCache: { getFileCache: (file: unknown) => file } },
    };
    const refresh = renderCoreNotifications(root as unknown as HTMLElement, plugin as unknown as RadialTimelinePlugin, editor);
    return { root, settings, refresh, editor, getMarkdownFiles };
}

describe('Core notifications', () => {
    beforeEach(() => vi.clearAllMocks());

    it('shows the affected scene count, keeps review behind confirmation and scans the books once', async () => {
        const { root, settings, getMarkdownFiles } = setup([TEMPLATE_HOTFIX_ALERT_ID], [
            { Class: 'Scene', POV: 'first' },
            { Class: 'Scene', POV: 'Elizabeth', Narration: 'third' },
        ]);
        expect(getMarkdownFiles).toHaveBeenCalledTimes(1);
        expect(root.settings.map(row => row.settingEl.getAttribute('data-alert-id')))
            .toEqual([POV_TO_NARRATION_ALERT_ID, TEMPLATE_HOTFIX_ALERT_ID]);
        expect(root.settings[0].descEl.text).toContain('1 scene');
        expect(root.find('ert-setting-details')).toHaveLength(1);
        expect(root.buttons.map(button => button.text)).toEqual(['Review changes']);
        vi.mocked(applyPovToNarration).mockResolvedValueOnce({ outcome: 'cancelled', written: 0 });
        await root.buttonNamed('Review changes').click();
        expect(applyPovToNarration).toHaveBeenCalledOnce();
        expect(settings.dismissedAlerts).toEqual([]);
        expect(root.find('ert-notification-history')).toHaveLength(0);
        // Cancelling writes nothing, so Core does not read the books again.
        expect(getMarkdownFiles).toHaveBeenCalledTimes(1);
    });

    it('counts the scenes again after a run that changed only some of them', async () => {
        const scenes = [{ Class: 'Scene', POV: 'first' }, { Class: 'Scene', POV: 'third' }, { Class: 'Scene', POV: 'second' }];
        const { root, editor } = setup([], scenes);
        expect(root.settings[0].descEl.text).toContain('3 scenes');
        // Two scenes were written; the third failed and still says POV. Obsidian's
        // cache shows the two written scenes only once it has reread them.
        vi.mocked(applyPovToNarration).mockResolvedValueOnce({ outcome: 'incomplete', written: 2 });
        vi.mocked(waitForMetadataResolved).mockImplementationOnce(async () => {
            for (const scene of scenes.slice(0, 2)) {
                delete (scene as Record<string, string>).POV;
                (scene as Record<string, string>).Narration = 'first';
            }
        });
        await root.buttonNamed('Review changes').click();
        expect(waitForMetadataResolved).toHaveBeenCalledOnce();
        expect(root.settings[0].settingEl.getAttribute('data-alert-id')).toBe(POV_TO_NARRATION_ALERT_ID);
        expect(root.settings[0].descEl.text).toContain('1 scene');
        expect(editor.refreshTemplate).toHaveBeenCalledOnce();
    });

    it('redraws at once, without waiting for a reread, when every scene failed', async () => {
        const scenes = [{ Class: 'Scene', POV: 'first' }, { Class: 'Scene', POV: 'third' }];
        const { root, getMarkdownFiles } = setup([], scenes);
        vi.mocked(applyPovToNarration).mockResolvedValueOnce({ outcome: 'incomplete', written: 0 });
        await root.buttonNamed('Review changes').click();
        expect(waitForMetadataResolved).not.toHaveBeenCalled();
        expect(getMarkdownFiles).toHaveBeenCalledTimes(2);
        expect(root.settings[0].descEl.text).toContain('2 scenes');
    });

    it('describes a template-only change and keeps history folded while other alerts are active', () => {
        const { root, settings, refresh } = setup([POV_TO_NARRATION_ALERT_ID, TEMPLATE_HOTFIX_ALERT_ID]);
        expect(root.settings[0].descEl.text).toContain('New scenes');
        settings.dismissedAlerts.push(POV_TO_NARRATION_ALERT_ID);
        refresh();
        const history = root.find('ert-notification-history')[0] as unknown as HTMLDetailsElement;
        expect(history.open).toBe(false);
        expect(root.settings[0].settingEl.getAttribute('data-alert-id')).toBe(TEMPLATE_HOTFIX_ALERT_ID);
        history.open = true;
        refresh();
        expect(root.find('ert-notification-history')[0]).toMatchObject({ open: true });
    });

    it('offers the editor only for template updates and moves the update to read-only history', async () => {
        const { root, settings, editor } = setup(['yaml-revision-to-iteration-v6']);
        await root.buttonNamed('View in YAML editor').click();
        expect(editor.viewTemplate).toHaveBeenCalledOnce();
        await root.buttonNamed('Apply update').click();
        expect(settings.sceneYamlTemplates.advanced).toBe('Iteration: 2');
        expect(settings.hoverMetadataFields).toEqual([{ key: 'Iteration', label: 'My revision' }]);
        expect(editor.refreshTemplate).toHaveBeenCalledOnce();
        expect(root.find('ert-notification-history')[0]).toMatchObject({ tag: 'details', open: false });
        expect(root.buttons).toEqual([]);
        expect(root.find('ert-notification__dismiss')).toEqual([]);
    });

    it('removes an acknowledged hotfix without suppressing future updates', async () => {
        const { root, settings, refresh } = setup([TEMPLATE_HOTFIX_ALERT_ID]);
        const close = root.find('ert-notification__dismiss')[0] as unknown as HTMLButtonElement;
        await close.onclick?.call(close, {} as PointerEvent);
        expect(settings.templateHotfixHistory[0].acknowledged).toBe(true);
        expect(settings.dismissedAlerts).toEqual([]);
        expect(root.children).toEqual([]);
        settings.templateHotfixHistory.push({ acknowledged: false });
        refresh();
        expect(root.settings).toHaveLength(1);
    });
});
