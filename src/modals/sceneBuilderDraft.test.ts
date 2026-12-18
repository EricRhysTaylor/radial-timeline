import { describe, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';
import { SceneBuilderDraft, type BuilderPlan, type ReservedBatch } from './sceneBuilderDraft';

function plan(): BuilderPlan {
    return {
        layout: {
            id:'novel', name:'Novel', templateType:'base', entryKind:'Scene',
            selectedActs:[1], subplots:['Main'], characters:[], timeIncrement:'',
            scenesToGenerate:3, targetRangeMax:3, assignments:[], chapterStarts:[0], generateBeats:false
        },
        titles:[[1,'A storm']], chapters:[[0,'Dawn']], chapterEdit:{index:0,text:'Before dawn'},
        focus:1, openDesigner:false
    };
}

function reserve(): ReservedBatch {
    return {
        folder:'Book', chapters:1, beats:[],
        notes:[1,2,3].map(number => {
            const id = 'scn_0000000' + number;
            return { id, slot:number, number, act:1, path:'Book/' + number + ' Scene.md',
                content:'---\nID: ' + id + '\nClass: Scene\n---\n\n' };
        })
    };
}

function fixture() {
    const storage = new Map<string,string>();
    const files = new Map<string,string>();
    const get = (path:string) => files.has(path) ? {path,basename:path.slice(5,-3)} : null;
    const create = vi.fn(async (path:string, content:string) => {
        if (files.has(path)) throw new Error('duplicate write');
        files.set(path,content);
    });
    const app = {
        saveLocalStorage:(key:string, value:unknown) => storage.set(key,JSON.stringify(value)),
        loadLocalStorage:(key:string) => JSON.parse(storage.get(key) || 'null'),
        metadataCache:{getFileCache:() => null},
        vault:{
            getFileByPath:get, getAbstractFileByPath:get, create, createFolder:vi.fn(),
            getMarkdownFiles:() => [...files.keys()].map(get),
            read:({path}:{path:string}) => Promise.resolve(files.get(path)),
            adapter:{exists:(path:string) => Promise.resolve(files.has(path))}
        }
    } as unknown as App;
    const open = (book = 'one') => new SceneBuilderDraft(app,book);
    const write = (draft:SceneBuilderDraft, beats = async () => {}) =>
        draft.write(app,() => true,() => {},beats);
    return { app, storage, files, create, open, write };
}

describe('Scene Builder working drafts', () => {
    it('restores titles and unfinished edits independently, without writing notes', () => {
        const { open, files } = fixture();
        open().save(plan());
        open('two').save({...plan(),focus:2});
        expect(open().plan).toEqual(plan());
        open().clear();
        expect(open().plan).toBeUndefined();
        expect(open('two').plan?.focus).toBe(2);
        expect(files.size).toBe(0);
    });

    it('prevents a stale window from overwriting a newer draft or recreating a completed batch', async () => {
        const { open, write, files } = fixture();
        const old = open();
        const current = open();
        current.save(plan());
        expect(() => old.clear()).toThrow();
        current.reserve(plan(),reserve());
        const retry = open();
        const first = write(current);
        await expect(write(retry)).rejects.toThrow();
        await first;
        await expect(write(retry)).rejects.toThrow();
        expect(() => old.reserve(plan(),reserve())).toThrow();
        expect(files.size).toBe(3);
        expect(open().plan).toBeUndefined();
    });

    it.each([false,true])('continues only the unwritten suffix after an interruption (already written %s)', async written => {
        const { open, write, create, files } = fixture();
        const draft = open();
        const batch = reserve();
        draft.reserve(plan(),batch);
        create.mockImplementationOnce(async (path,content) => { files.set(path,content); })
            .mockImplementationOnce(async (path,content) => {
                if (written) files.set(path,content);
                throw new Error('interrupted');
            });
        await expect(write(draft)).rejects.toThrow('interrupted');
        expect(files.size).toBe(written ? 2 : 1);
        const first = batch.notes[0];
        files.set(first.path,first.content + 'Author edits');
        create.mockClear();
        await write(open());
        expect(create.mock.calls.map(([path]) => path)).toEqual(batch.notes.slice(written ? 2 : 1).map(n => n.path));
        expect(files.get(first.path)).toContain('Author edits');
        expect(files.size).toBe(3);
        expect(open().batch).toBeUndefined();
    });

    it.each(['removed','replaced','occupied'])('stops on an ambiguous path (%s)', async reason => {
        const { open, write, create, files } = fixture();
        const draft = open();
        const batch = reserve();
        draft.reserve(plan(),batch);
        create.mockImplementationOnce(async (path,content) => {
            files.set(path,content);
            throw new Error('lost acknowledgement');
        });
        await expect(write(draft)).rejects.toThrow();
        if (reason === 'removed') files.clear();
        else files.set(batch.notes[reason === 'replaced' ? 0 : 2].path,'Unrelated');
        await expect(write(open())).rejects.toThrow();
        expect(create).toHaveBeenCalledTimes(1);
        open().clear();
        expect(files.size).toBe(reason === 'removed' ? 0 : reason === 'occupied' ? 2 : 1);
    });

    it.each(['id','path','number'] as const)('rejects a repeated %s before creating the first note', async key => {
        const { open, write, create } = fixture();
        const draft = open();
        const batch = reserve();
        batch.notes[2] = {...batch.notes[2], [key]:batch.notes[0][key]};
        draft.reserve(plan(),batch);
        await expect(write(draft)).rejects.toThrow();
        expect(create).not.toHaveBeenCalled();
    });

    it('refuses to write over an unindexed file', async () => {
        const { app, open, write, create } = fixture();
        const draft = open();
        draft.reserve(plan(),reserve());
        vi.spyOn(app.vault.adapter,'exists').mockResolvedValue(true);
        await expect(write(draft)).rejects.toThrow();
        expect(create).not.toHaveBeenCalled();
    });

    it('requires a durable reservation and checkpoint before writing', async () => {
        const { app, open, write, create } = fixture();
        const draft = open();
        const save = vi.spyOn(app,'saveLocalStorage').mockImplementationOnce(() => {});
        expect(() => draft.reserve(plan(),reserve())).toThrow();
        draft.reserve(plan(),reserve());
        save.mockImplementationOnce(() => { throw new Error('quota'); });
        await expect(write(draft)).rejects.toThrow('quota');
        expect(create).not.toHaveBeenCalled();
    });

    it('never repeats a beat pass after an ambiguous failure', async () => {
        const { open, write, create } = fixture();
        const draft = open();
        draft.reserve(plan(),{...reserve(),beats:['Storm']});
        const beats = vi.fn(async () => { throw new Error('interrupted'); });
        await expect(write(draft,beats)).rejects.toThrow();
        await expect(write(open(),beats)).rejects.toThrow();
        expect(create).toHaveBeenCalledTimes(3);
        expect(beats).toHaveBeenCalledTimes(1);
    });
});
