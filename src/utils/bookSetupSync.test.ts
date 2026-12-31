/*
 * Two computers on one vault, one of them still on 9.6.0 or older: every order in which they can update, change and
 * sync (issue #353). The older version knows only the shared acts and ring colors. It leaves each book's own as it
 * found them, and merges the record as it would any setting it doesn't know.
 *
 * After any order, each book must have the latest choice made for it. No choice comes back once a later one replaced
 * it, and none is replaced by a change that was only carried over from the shared ones.
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../settings/defaults';
import { sameAuthorSettings } from '../settings/externalSettingsChange';
import { SettingsFileHistory } from '../settings/settingsFileHistory';
import { mergeSettings, savedByOf, type GrewFrom } from '../settings/settingsMerge';
import type { BookProfile } from '../types/settings';
import { bookSetup, changeBookSetup, syncBookSetups, withBookSetups, type BookSetupSettings } from './bookSetup';

type File = Record<string, unknown>;
type Settings = BookSetupSettings & File;
const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const book = (id: string): BookProfile => ({ id, title: id, sourceFolder: `Books/${id}` });

/** 9.6.0 merges `bookSetups` as a setting it doesn't know: the same merge, with the record under another name. */
const RECORD = 'aSettingItDoesNotKnow';
const hidden = ({ bookSetups, ...rest }: File): File => bookSetups === undefined ? rest : { ...rest, [RECORD]: bookSetups };
const shown = ({ [RECORD]: record, ...rest }: File): File => record === undefined ? rest : { ...rest, bookSetups: record };

/** One choice the author made. `book` is unset for a change to the shared setup in the older version. */
interface Choice { id: number; book?: string; what: string; value: string | number; after: ReadonlySet<number> }
interface Sent { json: string; knows: ReadonlySet<number> }

class Computer {
    private history = new SettingsFileHistory();
    private saves = 0;
    settings: Settings;
    knows = new Set<number>();
    file: Sent;

    constructor(readonly name: string, public updated: boolean, start: File, active: string) {
        this.settings = { ...plain(start), activeBookId: active } as Settings;
        this.file = { json: JSON.stringify(start), knows: new Set() };
        this.start();
    }

    /** Obsidian starts: the plugin reads data.json, and an updated one fills in what is missing. */
    start(): void {
        const { activeBookId } = this.settings;
        this.settings = { ...JSON.parse(this.file.json) as File, activeBookId } as Settings;
        this.history = new SettingsFileHistory();
        this.history.holds(this.held(this.file.json));
        if (this.updated) syncBookSetups(this.settings, undefined);
    }

    /** The older version's history knows the record by no name either. */
    private held = (json: string): string => this.updated ? json : JSON.stringify(hidden(JSON.parse(json) as File));

    save(): void {
        if (this.updated) syncBookSetups(this.settings, this.settings.activeBookId);
        this.saves = Math.max(this.saves, savedByOf(this.settings)[this.name] ?? 0) + 1;
        this.settings.savedBy = { ...savedByOf(this.settings), [this.name]: this.saves };
        const json = JSON.stringify(this.settings);
        this.history.holds(this.held(json));
        this.file = { json, knows: new Set(this.knows) };
    }

    private merge(base: GrewFrom | null, theirs: File): File {
        if (this.updated) return mergeSettings(base, plain(this.settings), theirs);
        return shown(mergeSettings(base, hidden(plain(this.settings)), hidden(theirs)));
    }

    /** Sync brings the other computer's file (main.ts, loadSettingsFromAnotherComputer). */
    take(sent: Sent): void {
        const theirs = JSON.parse(sent.json) as File;
        // Sync brings nothing when every save in that file is already in this one.
        const have = savedByOf(this.settings);
        if (Object.entries(savedByOf(theirs)).every(([computer, count]) => (have[computer] ?? 0) >= count)) return;
        const arrived = this.held(sent.json);
        const file = JSON.parse(this.file.json) as File;
        const settled = sameAuthorSettings(this.settings, this.updated ? withBookSetups(file) : file);
        const arriving = this.merge(this.history.baseOf(JSON.parse(arrived) as File), plain(theirs));
        const asFile = this.updated ? withBookSetups(theirs) : theirs;
        const keptOwn = !sameAuthorSettings(asFile, arriving) || this.history.lacksOlderSave(JSON.parse(arrived) as File, JSON.parse(this.held(JSON.stringify(arriving))) as File, this.name);
        this.settings = { ...plain(arriving), activeBookId: this.settings.activeBookId } as Settings;
        if (this.updated) syncBookSetups(this.settings, undefined);
        this.history.holds(arrived, !keptOwn);
        if (settled) this.history.took(this.held(JSON.stringify(arriving)));
        this.knows = new Set([...this.knows, ...sent.knows]);
        this.file = { json: sent.json, knows: sent.knows };
        if (keptOwn) this.save();
    }

    valueOf(id: string, what: string): string | number {
        const setup = bookSetup(this.settings, id);
        return what === 'acts' ? setup.actCount : setup.subplotColors[Number(what)];
    }
}

const RINGS = DEFAULT_SETTINGS.subplotColors;

/** The vault as both computers had it on 9.6.0. `new` is updated; `old` updates when an order says so. */
class Vault {
    choices: Choice[] = [];
    added = new Map<string, number>();
    readonly start: File = { books: [book('a'), book('b')], actCount: 3, actLabelsRaw: '', subplotColors: [...RINGS], savedBy: { new: 1, old: 1 } };
    new: Computer;
    old: Computer;

    /** The computers that make their choices for one book. */
    private readonly byBook = new Set(['new']);

    /**
     * `today`: both computers stay on 9.6.0's rules, and an update is only a restart. A choice for one book is then a
     * setting of its own, merged as 9.6.0 merges any setting.
     */
    constructor(private readonly today = false) {
        if (today) Object.assign(this.start, { 'a acts': 3, 'a 0': RINGS[0], 'a 1': RINGS[1] });
        this.new = new Computer('new', !today, this.start, 'a');
        this.old = new Computer('old', false, this.start, 'b');
    }

    private valueOf(on: Computer, id: string, what: string): string | number {
        const own = this.today && this.choices.some(choice => choice.book === id && choice.what === what);
        return own ? on.settings[`${id} ${what}`] as string | number : on.valueOf(id, what);
    }

    choose(on: Computer, what: string, id: string): void {
        const n = this.choices.length + 1;
        const value = what === 'acts' ? 3 + n : `#${String(100000 + n)}`;
        const colors = (list: readonly string[]) => list.map((color, i) => String(i) === what ? String(value) : color);
        const direct = this.byBook.has(on.name);
        const now = direct ? bookSetup(on.settings, id).subplotColors : on.settings.subplotColors!;
        const change = what === 'acts' ? { actCount: Number(value) } : { subplotColors: colors(now) };
        if (direct && this.today) on.settings[`${id} ${what}`] = value;
        else if (direct) changeBookSetup(on.settings, id, change);
        else Object.assign(on.settings, change);
        this.choices.push({ id: n, ...(direct ? { book: id } : {}), what, value, after: new Set(on.knows) });
        on.knows.add(n);
        on.save();
    }

    add(on: Computer): void {
        const id = `${on.name}${this.added.size}`;
        this.added.set(id, this.choices.length);
        on.settings.books = [...on.settings.books!, book(id)];
        // An updated computer starts it from the book that is active: a choice made for that one is made for this one.
        if (this.byBook.has(on.name)) for (const what of ['acts', '0', '1']) {
            const now = this.latest(on.settings.activeBookId!, what, on.knows);
            if (!now.some(choice => choice.book)) continue;
            const n = this.choices.length + 1;
            const value = this.valueOf(on, on.settings.activeBookId!, what);
            if (this.today) on.settings[`${id} ${what}`] = value;
            this.choices.push({ id: n, book: id, what, value, after: new Set(on.knows) });
            on.knows.add(n);
        }
        on.save();
    }

    /** The choices that no later one replaced. One for the book itself stands before any for the shared setup. */
    latest(id: string, what: string, among: ReadonlySet<number> = new Set(this.choices.map(choice => choice.id))): Choice[] {
        const all = this.choices.filter(choice => choice.what === what && among.has(choice.id));
        const own = all.filter(choice => choice.book === id);
        const candidates = own.length ? own : all.filter(choice => !choice.book);
        return candidates.filter(choice => !candidates.some(later => later.after.has(choice.id)));
    }

    step(name: string): void {
        const [by, what] = name.split(' ');
        if (by === 'new' || by === 'old') {
            const on = this[by];
            if (what === 'updates') {
                if (this.byBook.has(by)) return;
                this.byBook.add(by);
                on.updated = !this.today;
                on.start();
            }
            else if (what === 'restarts') on.start();
            else if (what === 'adds') this.add(on);
            else this.choose(on, what, 'a');
        } else if (name === 'sync to old') this.old.take(this.new.file);
        else if (name === 'sync to new') this.new.take(this.old.file);
        else {
            // Both saved before either file arrived.
            const [fromNew, fromOld] = [this.new.file, this.old.file];
            this.old.take(fromNew);
            this.new.take(fromOld);
        }
    }

    settle(): void {
        for (let i = 0; i < 12 && this.new.file.json !== this.old.file.json; i++) this.step(i % 2 ? 'sync to new' : 'sync to old');
    }

    /** What is wrong after this order: which setting, and how. */
    problems(): Array<{ what: string; how: string }> {
        this.settle();
        this.step('old updates');
        this.settle();
        const found: Array<{ what: string; how: string }> = [];
        for (const { id } of this.new.settings.books!) for (const what of ['acts', '0', '1']) {
            const [here, there] = [this.valueOf(this.new, id, what), this.valueOf(this.old, id, what)];
            if (here !== there) found.push({ what, how: `${id} ${what}: ${here} on one computer, ${there} on the other` });
            const latest = this.latest(id, what);
            const right = latest.length ? latest.map(choice => choice.value) : [what === 'acts' ? 3 : RINGS[Number(what)]];
            if (here === there && !right.includes(here)) found.push({ what, how: `${id} ${what}: ${here}, not ${right.join(' or ')}` });
        }
        return found;
    }
}

const run = (order: readonly string[], today = false) => {
    const vault = new Vault(today);
    for (const step of order) vault.step(step);
    return vault.problems();
};

/**
 * What an order loses that 9.6.0 keeps. A computer forgets the earlier files when Obsidian restarts, so a change it
 * had not sent yet gives way to the arriving file. That is so for every setting, and the author gets a copy and a Notice.
 */
const after = (order: readonly string[]): string | null => {
    const problems = run(order);
    if (!problems.length) return null;
    const lostToday = new Set(run(order, true).map(problem => problem.what));
    return problems.find(problem => !lostToday.has(problem.what))?.how ?? null;
};

/** Every order of up to `length` of these steps. */
function* orders(steps: readonly string[], length: number): Generator<string[]> {
    if (!length) return;
    for (const step of steps) {
        yield [step];
        for (const rest of orders(steps, length - 1)) yield [step, ...rest];
    }
}

const SYNCS = ['sync to old', 'sync to new', 'both sync at once', 'old updates', 'new restarts'];

describe('two computers, one on an older version: every order', () => {
    it.each([
        ['acts', ['new acts', 'old acts'], 4],
        ['ring colors', ['new 0', 'old 0', 'old 1'], 4],
        ['a book added on either', ['new acts', 'old acts', 'old adds', 'new adds'], 3],
    ])('%s: loses nothing that 9.6.0 keeps', (_name, changes, steps) => {
        const wrong = [...orders([...changes, ...SYNCS], steps)]
            .map(order => [order.join(', '), after(order)] as const)
            .filter(([, problem]) => problem);
        expect(wrong.slice(0, 12)).toEqual([]);
    }, 60_000);

    it('sees a choice that is lost', () => {
        const vault = new Vault();
        vault.step('new acts');
        changeBookSetup(vault.new.settings, 'a', { actCount: 99 });
        vault.new.save();
        expect(vault.problems()).toEqual([{ what: 'acts', how: 'a acts: 99, not 4' }]);
    });
});
