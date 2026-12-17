import { beforeEach, describe, expect, it, vi } from 'vitest';
import { openSceneNote } from './openSceneNote';
import { openFromWheel } from '../../timetable/readingPane';
import { maybeHandleZeroDraftClick } from './ZeroDraftHandler';
import { buildSearchHighlight } from '../../services/searchHighlight';

vi.mock('../../timetable/readingPane', () => ({ openFromWheel: vi.fn() }));
vi.mock('./ZeroDraftHandler', () => ({ maybeHandleZeroDraftClick: vi.fn() }));
vi.mock('../../services/searchHighlight', () => ({ buildSearchHighlight: vi.fn() }));

type Open = Parameters<typeof openSceneNote>;
const file = { basename: '2 Visit' } as Open[1];
const from = { getAttribute: () => null } as unknown as Element;
const click = {} as MouseEvent;
const read = vi.fn();
const view = {
    app: { vault: { read } }, plugin: { settings: {}, searchState: { active: true } },
    sceneEditorSource: { id: 'companion' }
} as unknown as Open[0];
const passage = { quote: 'paid the visit', retire: vi.fn(), select: vi.fn() };

describe('opening a finding in Scene Details', () => {
    beforeEach(() => {
        vi.resetAllMocks();
        read.mockResolvedValue('I paid the visit.');
        vi.mocked(maybeHandleZeroDraftClick).mockResolvedValue(false);
    });
    it('opens the exact passage in the configured pane independently of search', async () => {
        await openSceneNote(view, file, from, click, passage);
        expect(openFromWheel).toHaveBeenCalledWith(view.app, file, from,
            expect.objectContaining({ matches: [[2, 16]], target: [2, 16] }), click, view.sceneEditorSource);
        expect(buildSearchHighlight).not.toHaveBeenCalled();
        expect(passage.select).toHaveBeenCalledOnce();
    });
    it('resolves only after the Zero Draft override and retires an edited quote', async () => {
        vi.mocked(maybeHandleZeroDraftClick).mockResolvedValue(true);
        await openSceneNote(view, file, from, { preventDefault() {}, stopPropagation() {} } as MouseEvent, passage);
        expect(read).not.toHaveBeenCalled();
        read.mockResolvedValue('I stayed home.');
        await vi.mocked(maybeHandleZeroDraftClick).mock.calls[0][0].onOverrideOpen();
        expect(passage.retire).toHaveBeenCalledOnce();
        expect(buildSearchHighlight).not.toHaveBeenCalled();
        expect(openFromWheel).not.toHaveBeenCalled();
    });
    it('discards a read when the pin changed, and allows retry on I/O failure', async () => {
        await openSceneNote(view, file, from, click, passage, vi.fn().mockReturnValueOnce(true).mockReturnValue(false));
        read.mockRejectedValue(new Error('busy'));
        await openSceneNote(view, file, from, click, passage);
        expect(passage.retire).not.toHaveBeenCalled();
        expect(passage.select).not.toHaveBeenCalled();
        expect(openFromWheel).not.toHaveBeenCalled();
    });
    it('honors a modifier requesting another tab', async () => {
        const wheel = { ...view, leaf: { id: 'wheel' } } as unknown as Open[0];
        const modClick = { metaKey: true } as MouseEvent;
        await openSceneNote(wheel, file, from, modClick, passage);
        expect(openFromWheel).toHaveBeenCalledWith(view.app, file, from, expect.anything(), modClick, wheel.leaf);
    });
    it('still routes ordinary scene clicks through search', async () => {
        await openSceneNote(view, file, from, click);
        expect(buildSearchHighlight).toHaveBeenCalledWith(view.app, file, view.plugin.searchState, undefined);
        expect(openFromWheel).toHaveBeenCalledOnce();
        expect(read).not.toHaveBeenCalled();
    });
});
