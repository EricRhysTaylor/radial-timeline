import { describe, expect, it } from 'vitest';
import { parse, stringify } from 'yaml';
import type { RadialTimelineSettings } from '../types';
import { DEFAULT_SETTINGS } from '../settings/defaults';
import {
    buildBookTimetableContent,
    buildSagaTimetableContent,
    countColumnFill,
    findTimetableViewName,
    limitsToFolders,
    matchesBookTimetable,
    retargetFolderFilter,
    retargetSagaFolderFilter,
    tableColumns,
    tableFileStem,
    TIMETABLE_VIEW_TYPE,
    withRecommendedColumns,
    withRestoredTimetableView,
} from './timetableFiles';

const settings = { ...DEFAULT_SETTINGS, enableCustomMetadataMapping: false, actCount: 3 } as RadialTimelineSettings;
const names = { timetable: 'Timetable', table: 'Table', notOnTimeline: 'Not on the timeline', actBoard: 'Act board', statusBoard: 'Status board' };

describe('matching a portable book timetable', () => {
    it('accepts only a timetable view with the expected single book folder', () => {
        const content = buildBookTimetableContent({ sourceFolder: 'Pride & Prejudice' }, settings, names, true);
        expect(matchesBookTimetable(content, 'Pride & Prejudice')).toBe(true);
        expect(matchesBookTimetable(content, 'Another Book')).toBe(false);
        expect(matchesBookTimetable({ ...content, views: [{ type: 'table', name: 'Table' }] }, 'Pride & Prejudice')).toBe(false);
        expect(matchesBookTimetable({ ...content, filters: { and: ['file.inFolder("Pride & Prejudice")', 'file.inFolder("Other")'] } }, 'Pride & Prejudice')).toBe(false);
    });
});

describe('restoring a Timetable view', () => {
    it('adds a uniquely named view while retaining filters, custom views and their settings', () => {
        const base = { filters: { and: ['file.inFolder("Story")'] }, views: [{ type: 'table', name: 'Radial Timetable', filters: { and: ['Status == "Draft"'] } }, { type: 'kanban', name: 'Custom' }], formulas: { custom: '1' } };
        const result = withRestoredTimetableView(stringify(base), settings, 'Radial Timetable');
        expect(result?.name).toBe('Radial Timetable 2');
        const content = parse(result!.content);
        expect(content).toMatchObject({ filters: base.filters, formulas: base.formulas });
        expect(content.views.slice(1)).toEqual(base.views);
        expect(content.views[0].type).toBe(TIMETABLE_VIEW_TYPE);
        expect(findTimetableViewName(content)).toBe('Radial Timetable 2');
    });

    const layouts: Array<[string, string]> = [
        ['comments, odd spacing and quotes', '# Research only. Keep these filters for the next draft.\nfilters:\n    and:\n        - "file.inFolder(\'Story\')"   # the draft\n\nviews:   # mine\n    # the one I use\n    - type:   table\n      name: "Research"\n\n# end\n'],
        ['a list that is not indented', 'views:\n- type: table\n  name: Research\nformulas:\n  a: 1\n'],
        ['Windows line endings', 'filters:\r\n  and:\r\n    - file.inFolder("Story")\r\nviews:\r\n  - type: table\r\n    name: Research\r\n'],
        ['a list on one line', '{"views":[{"type":"table","name":"Research"}],"formulas":{"a":"1"}}'],
        ['an empty list', 'filters:\n  and: []\nviews: []\n'],
        ['no line break at the end', 'views:\n  - type: table\n    name: Research'],
    ];
    it.each(layouts)('changes nothing else in a file with %s', (_what, source) => {
        const result = withRestoredTimetableView(source, settings, 'Radial Timetable')!;
        // Taking the added text out again gives back the author's file, character for character.
        let same = 0;
        while (source[same] === result.content[same] && same < source.length) same += 1;
        const added = result.content.length - source.length;
        expect(result.content.slice(0, same) + result.content.slice(same + added)).toBe(source);
        const before = parse(source);
        const after = parse(result.content);
        expect(after).toEqual({ ...before, views: [expect.objectContaining({ type: TIMETABLE_VIEW_TYPE, name: 'Radial Timetable' }), ...before.views] });
        if (source.includes('\r\n')) expect(result.content.replace(/\r\n/g, '')).not.toContain('\n');
    });

    it('keeps a comment above the author’s first view with that view', () => {
        const result = withRestoredTimetableView(layouts[0][1], settings, 'Radial Timetable')!;
        expect(result.content).toContain('    # the one I use\n    - type:   table\n');
        expect(result.content).toMatch(/views: {3}# mine\n {4}- type: radial-timeline-timetable\n {6}name: Radial Timetable\n/);
    });

    it.each(['views: [*missing]\n', 'views: invalid\n', 'filters:\n  and: []\n', 'views: [\n  - type: table\n', '- a list\n', ''])('adds nothing to a file without a readable list of views (%j)', source => {
        expect(withRestoredTimetableView(source, settings, 'Radial Timetable')).toBeNull();
    });
});

describe('limitsToFolders', () => {
    const saga = { filters: { and: [{ or: ['file.inFolder("One")', "file.inFolder('Two')"] }, 'file.ext == "md"'] } };
    it('knows a book’s own table and the saga’s', () => {
        expect(limitsToFolders({ filters: { and: ['file.inFolder("Story")'] } }, ['Story'])).toBe(true);
        expect(limitsToFolders(saga, ['Two', 'One'])).toBe(true);
    });
    it('is false for other folders, other filters and files that are not tables', () => {
        expect(limitsToFolders({ filters: { and: ['file.inFolder("Other")'] } }, ['Story'])).toBe(false);
        expect(limitsToFolders(saga, ['One'])).toBe(false);
        for (const other of [{ views: [], other: true }, { filters: 'x' }, { filters: null }, [], null, 'text']) expect(limitsToFolders(other, ['Story'])).toBe(false);
    });
});

describe('tableFileStem', () => {
    it('keeps the book title, made safe for file names', () => {
        expect(tableFileStem('Book 2 Saturn & Jupiter')).toBe('Book 2 Saturn & Jupiter');
        expect(tableFileStem('Draft: v2/final?')).toBe('Draft v2 final');
        expect(tableFileStem('  ')).toBe('Untitled');
    });
});

describe('tableColumns', () => {
    it('leaves out of the Timetable what its number cell and Rings column show', () => {
        const columns = tableColumns(settings);
        expect(columns.timetable[0]).toBe('file.name');
        expect(columns.timetable).toContain('When');
        expect(columns.timetable).toContain('Synopsis');
        expect(columns.timetable).not.toContain('Status');
        expect(columns.timetable).not.toContain('Subplot');
        expect(columns.timetable).not.toContain('Act');
        expect(columns.table).toContain('Act');
        expect(columns.table).toContain('Status');
        expect(columns.table).toContain('Subplot');
    });

    it('leads with Words, When, Character, Place and Due, and ends with Synopsis', () => {
        const { timetable } = tableColumns(settings);
        expect(timetable.slice(0, 6)).toEqual(['file.name', 'Words', 'When', 'Character', 'Place', 'Due']);
        expect(timetable[timetable.length - 1]).toBe('Synopsis');
    });

    it('starts without Duration, Chapter, Runtime and Iteration, which the built-in Table keeps', () => {
        const { timetable, table } = tableColumns(settings);
        for (const key of ['Duration', 'Chapter', 'Runtime', 'Iteration']) {
            expect(timetable).not.toContain(key);
            expect(table).toContain(key);
        }
    });

    it('leaves out columns fewer than half of the book’s scenes fill, but never When or Synopsis', () => {
        const scene = (extra: Record<string, unknown>) => ({ Class: 'Scene', When: '', Synopsis: '', Character: 'Mara', ...extra });
        const fill = countColumnFill([
            scene({ Place: 'North Light' }), scene({}), scene({}), scene({}), scene({}),
            { Class: 'Sketch', Place: 'Lantern Row' },
        ], settings);
        const { timetable } = tableColumns(settings, fill);
        expect(timetable).toContain('Character');
        expect(timetable).not.toContain('Place');
        expect(timetable).toContain('When');
        expect(timetable).toContain('Synopsis');
    });

    it('keeps every column while a book has too few scenes to tell', () => {
        const fill = countColumnFill([{ Class: 'Scene' }, { Class: 'Scene' }], settings);
        expect(tableColumns(settings, fill).timetable).toEqual(tableColumns(settings).timetable);
    });

    it('uses the author’s mapped key names', () => {
        const mapped = { ...settings, enableCustomMetadataMapping: true, frontmatterMappings: { 'Scene When': 'When' } } as RadialTimelineSettings;
        expect(tableColumns(mapped).timetable).toContain('Scene When');
    });
});

describe('buildBookTimetableContent', () => {
    it('writes the five views, filtered to the book folder', () => {
        const content = buildBookTimetableContent({ sourceFolder: 'Book 2 Saturn & Jupiter' }, settings, names, true);
        expect(content.filters).toEqual({ and: ['file.inFolder("Book 2 Saturn & Jupiter")', 'file.ext == "md"'] });
        expect(content.views.map(view => [view.type, view.name])).toEqual([
            [TIMETABLE_VIEW_TYPE, 'Timetable'],
            ['table', 'Table'],
            ['table', 'Not on the timeline'],
            ['kanban', 'Act board'],
            ['kanban', 'Status board'],
        ]);
        expect(content.views[2].filters).toEqual({ and: ['Class.isEmpty()'] });
        expect(content.views[3].groupOrder).toEqual([1, 2, 3, null]);
    });

    it('never lists a group order on the Timetable, which would hide unlisted acts', () => {
        const content = buildBookTimetableContent({ sourceFolder: 'B' }, settings, names, true);
        expect(content.views[0].groupBy).toEqual({ property: 'Act', direction: 'ASC' });
        expect(content.views[0].groupOrder).toBeUndefined();
        expect(content.views[1].groupOrder).toBeUndefined();
    });

    it('leaves the boards out where Obsidian has no kanban view', () => {
        expect(buildBookTimetableContent({ sourceFolder: 'B' }, settings, names, false).views).toHaveLength(3);
    });
});

describe('buildSagaTimetableContent', () => {
    it('covers every saga book', () => {
        const content = buildSagaTimetableContent([{ sourceFolder: 'Book 1' }, { sourceFolder: 'Book 2' }], settings, names);
        expect(content.filters).toEqual({ and: [{ or: ['file.inFolder("Book 1")', 'file.inFolder("Book 2")'] }, 'file.ext == "md"'] });
        expect(content.views[0].groupBy).toBeUndefined();
    });
});

describe('retargetFolderFilter', () => {
    it('replaces only the folder term RT wrote', () => {
        const content = 'filters:\n  and:\n    - file.inFolder("Book 2")\n    - Words > 0\nviews: []\n';
        expect(retargetFolderFilter(content, 'Book 2', 'Book 2 Saturn')).toBe('filters:\n  and:\n    - file.inFolder("Book 2 Saturn")\n    - Words > 0\nviews: []\n');
    });

    it('also finds the single-quoted form Obsidian may save', () => {
        expect(retargetFolderFilter("filters:\n  - file.inFolder('Book 2')", 'Book 2', 'B')).toBe('filters:\n  - file.inFolder("B")');
        expect(retargetFolderFilter("filters:\n  - file.inFolder('Eric\\'s Book')", "Eric's Book", 'B')).toBe('filters:\n  - file.inFolder("B")');
    });

    it.each([
        '\n  - file.inFolder("Story")', "\n  - file.inFolder('Story')", `\n  - 'file.inFolder("Story")'`, `\n  - "file.inFolder('Story')"`,
        '\n  - "file.inFolder(\\"Story\\")"', ' ["file.inFolder(\'Story\')"]', ' [file.inFolder("Story")]', '\n  - >-\n    file.inFolder("Story")\n', '\n  - |\n    file.inFolder("Story")\nviews: []\n',
    ])('names a folder with an apostrophe, a comma or a colon in a way Bases can read (%s)', source => {
        for (const folder of ["Eric's Book", 'One, Two', 'Draft: Three #4']) {
            const [filter] = parse(retargetFolderFilter(`filters:${source}`, 'Story', folder)!).filters;
            expect(filter.trim()).toBe(`file.inFolder(${JSON.stringify(folder)})`);
        }
    });

    it('leaves the author’s comments and formulas alone, and a file that no longer parses', () => {
        const content = '# was file.inFolder("Book 2")\nfilters:\n  and:\n    - file.inFolder("Book 2") # file.inFolder("Book 2")\nformulas:\n  original: "file.inFolder(\\"Book 2\\")"\n';
        expect(retargetFolderFilter(content, 'Book 2', 'B')).toBe(content.replace('- file.inFolder("Book 2")', '- file.inFolder("B")'));
        for (const end of ['', 'views: []\n']) {
            const block = `filters:\n  and:\n    - >- # keep file.inFolder("Book 2")\n      file.inFolder("Book 2")\n${end}`;
            expect(retargetFolderFilter(block, 'Book 2', 'B')).toBe(block.replace('      file.inFolder("Book 2")', '      file.inFolder("B")'));
        }
        const folded = 'filters:\n  and:\n    - >- # keep\n      file.inFolder("Book\n      2")\nviews: []\n';
        expect(retargetFolderFilter(folded, 'Book 2', 'B')).toBe(folded.replace('"Book\n      2"', '"B"'));
        const shared = 'formulas:\n  filters: &book file.inFolder("Book 2")\nfilters:\n  and:\n    - *book # mine\nviews: []\n';
        expect(retargetFolderFilter(shared, 'Book 2', 'B')).toBe(shared.replace('*book', 'file.inFolder("B")'));
        expect(retargetFolderFilter('filters:\n  - file.inFolder("Book 2")\nviews: [', 'Book 2', 'B')).toBeNull();
        expect(retargetFolderFilter('filters:\n  - file.inFolder("Book 2")\nviews: [*missing]', 'Book 2', 'B')).toBeNull();
    });

    it('rewrites nothing when the author changed the filter', () => {
        expect(retargetFolderFilter('- file.inFolder("Elsewhere")', 'Book 2', 'B')).toBeNull();
    });
});

describe('retargetSagaFolderFilter', () => {
    const group = (...folders: string[]) => ({ or: folders.map(folder => `file.inFolder("${folder}")`) });

    it('adds a joining book and keeps the author’s own All views filters', () => {
        const parsed = {
            filters: { and: ['POV == "Kade"', group('Book 1', 'Book 2'), 'file.ext == "md"'] },
            views: [{ type: TIMETABLE_VIEW_TYPE, name: 'Timetable', order: ['file.name'] }],
        };
        expect(retargetSagaFolderFilter(parsed, ['Book 1', 'Book 2'], ['Book 1', 'Book 2', 'Book 3'])).toEqual({
            filters: { and: ['POV == "Kade"', group('Book 1', 'Book 2', 'Book 3'), 'file.ext == "md"'] },
            views: [{ type: TIMETABLE_VIEW_TYPE, name: 'Timetable', order: ['file.name'] }],
        });
    });

    it('follows the group into the one view the author moved it to', () => {
        const parsed = {
            filters: { and: ['file.ext == "md"'] },
            views: [
                { type: TIMETABLE_VIEW_TYPE, name: 'Timetable', filters: { and: ['Words > 0', group('Book 2', 'Book 1')] } },
                { type: 'table', name: 'Table' },
            ],
        };
        const next = retargetSagaFolderFilter(parsed, ['Book 1', 'Book 2'], ['Book 1']);
        expect(next?.filters).toEqual({ and: ['file.ext == "md"'] });
        expect(next?.views).toEqual([
            { type: TIMETABLE_VIEW_TYPE, name: 'Timetable', filters: { and: ['Words > 0', group('Book 1')] } },
            { type: 'table', name: 'Table' },
        ]);
    });

    it('also finds the single-quoted form Obsidian may save', () => {
        const parsed = { filters: { and: [{ or: ["file.inFolder('Book 1')", "file.inFolder('Book 2')"] }] } };
        expect(retargetSagaFolderFilter(parsed, ['Book 1', 'Book 2'], ['Book 3'])?.filters).toEqual({ and: [group('Book 3')] });
    });

    it('rewrites nothing when the author changed the group', () => {
        const extraTerm = { filters: { and: [{ or: ['file.inFolder("Book 1")', 'file.inFolder("Book 2")', 'file.inFolder("Notes")'] }] } };
        const droppedBook = { filters: { and: [group('Book 1')] } };
        expect(retargetSagaFolderFilter(extraTerm, ['Book 1', 'Book 2'], ['Book 3'])).toBeNull();
        expect(retargetSagaFolderFilter(droppedBook, ['Book 1', 'Book 2'], ['Book 3'])).toBeNull();
    });
});

describe('findTimetableViewName', () => {
    it('finds the Timetable view even after the author reorders views', () => {
        expect(findTimetableViewName({ views: [{ type: 'table', name: 'Table' }, { type: TIMETABLE_VIEW_TYPE, name: 'My TT' }] })).toBe('My TT');
        expect(findTimetableViewName({ views: [{ type: 'table', name: 'Table' }] })).toBeNull();
    });
});

describe('countColumnFill', () => {
    it('counts only scenes, and only values with something in them', () => {
        const fill = countColumnFill([
            { Class: 'Scene', Place: 'North Light', POV: '  ', Character: [] },
            { class: 'scene', place: 'Harbor Office', Character: ['Ilse'] },
            { Class: 'Sketch', Place: 'Lantern Row' },
            undefined,
        ], settings);
        expect(fill.scenes).toBe(2);
        expect(fill.filled.get('place')).toBe(2);
        expect(fill.filled.get('character')).toBe(1);
        expect(fill.filled.get('pov')).toBeUndefined();
    });
});

describe('withRecommendedColumns', () => {
    const parsed = {
        filters: { and: ['file.inFolder("B")'] },
        views: [
            { type: 'table', name: 'Table', order: ['file.name', 'Act'], columnSize: { 'note.Act': 60 } },
            { type: TIMETABLE_VIEW_TYPE, name: 'Timetable', order: ['file.name', 'Chapter'], columnSize: { 'note.Chapter': 200 }, sort: [{ property: 'file.name', direction: 'ASC' }] },
        ],
    };

    it('replaces only that view’s columns and drops its saved widths', () => {
        const next = withRecommendedColumns(parsed, 'Timetable', ['file.name', 'When']) as typeof parsed;
        expect(next.views[1]).toEqual({ type: TIMETABLE_VIEW_TYPE, name: 'Timetable', order: ['file.name', 'When'], sort: [{ property: 'file.name', direction: 'ASC' }] });
        expect(next.views[0]).toEqual(parsed.views[0]);
        expect(next.filters).toEqual(parsed.filters);
    });

    it('changes nothing when the file has no Timetable view of that name', () => {
        expect(withRecommendedColumns(parsed, 'Table', ['file.name'])).toBeNull();
        expect(withRecommendedColumns({ views: 'broken' }, 'Timetable', ['file.name'])).toBeNull();
    });
});
