import { describe, expect, it } from 'vitest';
import { parseYaml } from 'obsidian';
import { layoutDraft, planEntries, renderEntry } from './sceneBuilderPlan';
import type { BookDesignerTemplate } from '../types/settings';

const legacy: BookDesignerTemplate = {
    id:'old', name:'Adventure', createdAt:'2025-01-01', targetBookId:'book-one', targetPath:'Original',
    selectedActs:[1,3], scenesToGenerate:3, targetRangeMax:9, characters:['Una','Knight'],
    templateType:'advanced', subplots:['Main','Lost shield'], timeIncrement:'1 day', generateBeats:true,
    assignments:[{ sceneNumber:1, act:3, subplotIndex:1 }]
};

describe('Scene Builder layouts', () => {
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
    it('reserves numbers across differently named notes and uses the same safe name in a review and a file', () => {
        const rows = planEntries(layoutDraft(legacy),new Map([[2,'A / new: turn?']]),['001 Beginning','2 Sketch','5 Already here','9 Scene']);
        expect(rows.map(r => r.number)).toEqual([3,6,10]);
        expect(rows[1].name).toBe('A new turn');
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
