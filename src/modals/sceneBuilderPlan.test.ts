import { PROPERTY_CHAPTER_CONTEXT, resolveChapters } from '../utils/timelineChapters';
import { describe, expect, it } from 'vitest';
import { parseYaml } from 'obsidian';
import { activeStarts, evenStarts, groupChapters, layoutDraft, moveBreak, planEntries, regroupedScene, renderEntry, resizeStarts } from './sceneBuilderPlan';
import type { BookDesignerTemplate } from '../types/settings';

const legacy: BookDesignerTemplate = {
    id:'old', name:'Adventure', createdAt:'2025-01-01', targetBookId:'book-one', targetPath:'Original',
    selectedActs:[1,3], scenesToGenerate:3, targetRangeMax:9, characters:['Una','Knight'],
    templateType:'advanced', subplots:['Main','Lost shield'], timeIncrement:'1 day', generateBeats:true,
    assignments:[{ sceneNumber:1, act:3, subplotIndex:1 }]
};

describe('Scene Builder layouts', () => {
    it('marks only usable working titles and follows their slots through act and number changes', () => {
        const draft = layoutDraft({ ...legacy, numberByAct:true, entryKind:'Sketch' });
        const titles = new Map([[1,'The lost shield'],[2,'  /:  '],[3,'Sketch']]);
        const rows = planEntries(draft,titles,['1 Other']);
        expect(rows.map(r => [r.sceneNumber,r.name,r.titled])).toEqual([
            [2,'Sketch',false], [1,'The lost shield',true], [3,'Sketch',true]
        ]);
        expect(rows[0].number).toBe(2);
        titles.delete(1);
        expect(planEntries(draft,titles,[]).find(row => row.sceneNumber === 1)?.titled).toBe(false);
    });
    it('restores legacy layouts as scenes without changing the destination or mutating saved settings', () => {
        const before = JSON.stringify(legacy);
        const draft = layoutDraft(legacy);
        expect(draft).toMatchObject({ entryKind:'Scene', templateType:'advanced', timeIncrement:'1 day', generateBeats:true });
        expect(draft).not.toHaveProperty('targetBookId');
        expect(draft).not.toHaveProperty('targetPath');
        const rows = planEntries(draft,new Map(),[]);
        expect(rows.map(r => r.number)).toEqual([1,5,9]);
        expect(rows[0]).toMatchObject({ act:3, subplot:'Lost shield', name:'Scene' });
        draft.assignments[0].act = 1;
        draft.selectedActs.pop();
        draft.subplots[1] = 'Changed';
        draft.characters.pop();
        expect(JSON.stringify(legacy)).toBe(before);
    });
    it('protects an existing epilogue unless it opens its own chapter or chapters use folders', () => {
        const rows = planEntries(layoutDraft(legacy), new Map(), []);
        const existing = [{ name: 'Epilogue' }];
        expect(regroupedScene(rows, existing)).toBeUndefined();
        groupChapters(rows, [0], ['New chapter']);
        expect(regroupedScene(rows, existing)).toBe('Epilogue');
        expect(regroupedScene(rows, [{ name: 'Epilogue', rawFrontmatter: { Chapter: 'Coda' } }])).toBeUndefined();
        groupChapters(rows, [0], ['New chapter'], 'Book');
        expect(regroupedScene(rows, existing)).toBeUndefined();
    });
    it('rejects the whole chapter plan if existing numbers leave no safe space', () => {
        const draft = layoutDraft({ ...legacy, entryKind: 'Scene', chapterStarts: [0, 2] });
        for (const prefix of ['9007199254740992', '9007199254740990', '9'.repeat(200)]) {
            expect(planEntries(draft, new Map(), [prefix + ' Draft'])).toEqual([]);
        }
    });
    it('reserves numbers across differently named notes and uses the same safe name in a review and a file', () => {
        const rows = planEntries(layoutDraft(legacy),new Map([[2,'A / new: turn?']]),['001 Beginning','2 Sketch','5 Already here','9 Scene']);
        expect(rows.map(r => r.number)).toEqual([3,6,10]);
        expect(rows[1].name).toBe('A new turn');
    });
    it('shortens a very long working title so its file can be written, in any language', () => {
        for (const long of ['The knight who rode through the enchanted forest '.repeat(8), '騎士は魔法の森を通り抜けた'.repeat(10), '🗡️ Una 🦁 '.repeat(30)]) {
            const [row] = planEntries(layoutDraft({ ...legacy, scenesToGenerate:1 }),new Map([[1,long]]),[]);
            // macOS and Linux allow 255 bytes per file name, with room left for "12 " and ".md".
            expect(new TextEncoder().encode(`${row.number} ${row.name}.md`).length).toBeLessThanOrEqual(255);
            expect(long.startsWith(row.name)).toBe(true);
            expect(row.name).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/);
        }
    });
    it('moves a working title with its slice and numbers new outlines in act order', () => {
        const draft = layoutDraft({ ...legacy, numberByAct:true, entryKind:'Sketch' });
        const rows = planEntries(draft,new Map([[1,'The gate']]),[]);
        expect(rows.map(r => r.act)).toEqual([1,3,3]);
        expect(rows[1]).toMatchObject({ name:'The gate', sceneNumber:1, number:5 });
    });
    it('keeps every slot and assigns only valid acts and plots after reducing a layout', () => {
        const draft = layoutDraft({ ...legacy, scenesToGenerate:120, selectedActs:[1], subplots:['One'] });
        const rows = planEntries(draft,new Map(),[]);
        expect(rows.length).toBe(120);
        expect(rows.every((r,i) => r.act === 1 && r.subplot === 'One' && r.number === i+1)).toBe(true);
    });
    it.each(['Sketch','Scene'] as const)('writes a fresh ID and preserves author fields for each %s', entryKind => {
        const draft = layoutDraft({ ...legacy, entryKind });
        const row = planEntries(draft,new Map(),[])[0];
        const template = 'ID: scn_12345678\nClass: Scene\nAct: {{Act}}\nWhen: {{When}}\nSubplot: {{Subplot}}\nCharacter:\n{{CharacterList}}\nExtra: keep';
        const render = () => renderEntry(template,draft,row,'');
        const { content,id } = render();
        expect(id).not.toBe('scn_12345678');
        expect(render().id).not.toBe(id);
        expect(parseYaml(content.split('---')[1])).toMatchObject({
            ID:id, Class:entryKind, Act:3, Subplot:'Lost shield', Character:['Una','Knight'], Extra:'keep'
        });
    });
});

describe('Scene Builder chapter breaks', () => {
    it('starts evenly, snaps to whole scenes and keeps at least one scene on both sides', () => {
        const initial = evenStarts(30);
        expect(initial).toEqual([0,3,6,9,12,15,18,21,24,27]);
        expect(moveBreak(initial,30,1,3.9).slice(0,3)).toEqual([0,4,6]);
        expect(moveBreak(initial,30,1,-1)[1]).toBe(1);
        expect(moveBreak(initial,30,1,22)[1]).toBe(5);
        expect(moveBreak(initial,30,9,42)[9]).toBe(29);
        expect(moveBreak(initial,30,0,2)).toEqual(initial);
        expect(evenStarts(1,7)).toEqual([0]);
    });
    it('keeps valid, nonempty groups when resizing a hand-edited layout', () => {
        expect(resizeStarts([0,4,6],9,18)).toEqual([0,8,12]);
        expect(resizeStarts([0,4,6],9,2)).toEqual([0,1]);
        expect(resizeStarts([0,1,2,9],10,5)).toEqual([0,1,2,4]);
        expect(evenStarts(120,10)[9]).toBe(108);
    });
    it('restores scene layouts by value and ignores disabled or malformed breaks', () => {
        const saved = { ...legacy, entryKind:'Scene' as const, chapterStarts:[0,2] };
        const draft = layoutDraft(saved);
        expect(activeStarts(draft)).toEqual([0,2]);
        draft.chapterStarts?.pop();
        expect(saved.chapterStarts).toEqual([0,2]);
        for (const chapterStarts of [[0,0],[2],[0,4],[0,2,1],[0,1.5]]) {
            expect(layoutDraft({ ...saved, chapterStarts }).chapterStarts).toBeUndefined();
        }
        expect(layoutDraft(legacy).chapterStarts).toBeUndefined();
    });
    it('leaves sketch output ungrouped even if switched from an enabled scene plan', () => {
        const draft = layoutDraft({ ...legacy, entryKind:'Sketch', chapterStarts:[0,2] });
        expect(activeStarts(draft)).toBeUndefined();
        const rows = planEntries(draft,new Map(),['12 Draft']);
        expect(rows.map(r => r.number)).toEqual([1,5,9]);
        const yaml = renderEntry('Class: Scene\nChapter: Old',draft,rows[0],'').content.split('---')[1];
        expect(parseYaml(yaml)).toMatchObject({Class:'Sketch',Chapter:null});
    });
    it('appends chapters after occupied numbers and preserves legacy output when switched off', () => {
        const draft = layoutDraft({ ...legacy, entryKind:'Scene', chapterStarts:[0,2] });
        const rows = planEntries(draft,new Map(),['2 Start','10 End']);
        expect(rows.map(r => r.number)).toEqual([11,15,19]);
        expect(rows.map(r => r.act)).toEqual([1,3,3]);
        draft.chapterStarts = undefined;
        expect(planEntries(draft,new Map(),['2 Start','10 End'])[0]).toMatchObject({ number:1, act:3 });
    });
    it.each(['Class: Scene\nChapter: Sample\nExtra: keep','Class: Scene\nExtra: keep'])('resolves property chapters from the first scene only with %s', template => {
        const draft = layoutDraft({ ...legacy, entryKind:'Scene', chapterStarts:[0,2] });
        const rows = planEntries(draft,new Map(),[]);
        const titles = ['A vow: more #1','The end'];
        groupChapters(rows,[0,2],titles);
        const notes = rows.map(r => ({ path:String(r.number),
            rawFrontmatter:parseYaml(renderEntry(template,draft,r,'').content.split('---')[1]) }));
        expect(notes[1].rawFrontmatter.Chapter).toBeFalsy();
        expect(notes[0].rawFrontmatter.Extra).toBe('keep');
        const { chapters } = resolveChapters(notes,PROPERTY_CHAPTER_CONTEXT);
        expect(chapters.map(c => c.title)).toEqual(titles);
        expect(chapters.map(c => c.scenePaths)).toEqual([['1','5'],['9']]);
    });
    it('resolves the same boundaries from chapter folders at the chosen depth', () => {
        const draft = layoutDraft({ ...legacy, entryKind:'Scene', chapterStarts:[0,1] });
        const rows = planEntries(draft,new Map(),[]);
        groupChapters(rows,[0,1],['East','West'],'Book/Part One',2);
        expect(rows[0].chapter?.number).toBe(3);
        const notes = rows.map(r => ({ path:r.chapter?.folder+'/'+r.number+'.md',
            rawFrontmatter:parseYaml(renderEntry('Chapter: Old',draft,r,'').content.split('---')[1]) }));
        expect(notes.every(n => !n.rawFrontmatter.Chapter)).toBe(true);
        const { chapters } = resolveChapters(notes,{ source:{kind:'folder',depth:2}, bookFolder:'Book' });
        expect(chapters.map(c => [c.title,c.scenePaths.length])).toEqual([['East',1],['West',2]]);
    });
});
