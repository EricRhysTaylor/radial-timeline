/*
 * Two computers on one vault, one of them still on 9.6.0 or older: every order in which they can update, change and
 * sync (issue #353). The older version knows only the shared acts and ring colors. It leaves each book's own as it
 * found them, and merges the record as it would any setting it doesn't know.
 *
 * After any order, each book must have the latest choice made for it. No choice comes back once a later one replaced
 * it, and none is replaced by a change that was only carried over from the shared ones.
 *
 * With no book left, the next one starts as the table in the pull request says: from what the author typed while there
 * was none, else from the last book.
 */
import { DEFAULT_SETTINGS } from '../../src/settings/defaults';
import { sameAuthorSettings } from '../../src/settings/externalSettingsChange';
import { SettingsFileHistory } from '../../src/settings/settingsFileHistory';
import { mergeSettings, savedByOf, type GrewFrom } from '../../src/settings/settingsMerge';
import type { BookProfile } from '../../src/types/settings';
import { bookSetup, changeBookSetup, loadBookSetups, syncBookSetups, withBookSetups, withSetupsWorthSaving, type BookSetupSettings } from '../../src/utils/bookSetup';

type File = Record<string, unknown>;
type Settings = BookSetupSettings & File;
const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const book = (id: string): BookProfile => ({ id, title: id, sourceFolder: `Books/${id}` });

/** 9.6.0 merges `bookSetups` as a setting it doesn't know: the same merge, with the record under another name. */
const RECORD = 'aSettingItDoesNotKnow';
const hidden = ({ bookSetups, ...rest }: File): File => bookSetups === undefined ? rest : { ...rest, [RECORD]: bookSetups };
const shown = ({ [RECORD]: record, ...rest }: File): File => record === undefined ? rest : { ...rest, bookSetups: record };

/**
 * One choice the author made. `book` is unset for a change to the shared setup in the older version, and for one made
 * while there was no book (`next`). A book that starts from another, or from what the next book starts with, has that
 * one's choices as its own (`carried`), and `accept` holds every number that is right for it.
 */
interface Choice {
    id: number; book?: string; what: string; value: string | number; after: ReadonlySet<number>;
    next?: boolean; shared?: boolean; carried?: boolean; accept?: Array<string | number>;
    /** The books this computer had ever known, for a choice made while there was none. */
    seen?: ReadonlySet<string>;
    /** A book took it already, or an older version showed a book beside it: either number is right for another book. */
    used?: boolean;
    /** No choice: the last book went (`what` is GONE). The next one starts from one of these. */
    from?: string[];
    /** Made in the older version. */
    older?: boolean;
    /** Not sent before Obsidian started again, or made before any file came after that: an arriving one can win, as for any setting. */
    unsure?: boolean;
}
interface Sent { json: string; knows: ReadonlySet<number>; seen: ReadonlySet<string> }
const WHAT = ['acts', '0', '1'];
const GONE = 'the last book';

class Computer {
    private history = new SettingsFileHistory();
    private saves = 0;
    settings: Settings;
    knows = new Set<number>();
    /** Every book this computer has known. */
    seen = new Set<string>();
    file: Sent;
    /** The book that was open at the last load or save (main.ts, bookSetupsFrom). */
    private from: string | undefined;
    /** The last book that was open, once there is none. */
    /** The books an older version removed here, one after the other. */
    emptied: string[] = [];
    /** Nothing arrived since Obsidian started again here. */
    fresh = false;

    constructor(readonly name: string, public updated: boolean, start: File, active: string) {
        this.settings = { ...plain(start), activeBookId: active } as Settings;
        for (const { id } of this.settings.books!) this.seen.add(id);
        this.file = { json: JSON.stringify(start), knows: new Set(), seen: new Set(this.seen) };
        this.start();
    }

    /** The open book, or the first when that one is gone. */
    private open(): void {
        const books = this.settings.books!;
        if (!books.some(({ id }) => id === this.settings.activeBookId)) this.settings.activeBookId = books[0]?.id;
    }

    private loaded(): void {
        this.open();
        if (this.updated) loadBookSetups(this.settings);
        this.from = this.settings.activeBookId;
    }

    setBooks(books: BookProfile[]): void {
        this.settings.books = books;
        this.open();
    }

    /** Obsidian starts: the plugin reads data.json, and an updated one fills in what is missing. */
    start(): void {
        const { activeBookId } = this.settings;
        this.settings = { ...JSON.parse(this.file.json) as File, activeBookId } as Settings;
        this.history = new SettingsFileHistory();
        this.history.holds(this.held(this.file.json));
        this.loaded();
    }

    /** The older version's history knows the record by no name either. */
    private held = (json: string): string => this.updated ? json : JSON.stringify(hidden(JSON.parse(json) as File));

    save(): void {
        if (this.updated) syncBookSetups(this.settings, this.from);
        this.from = this.settings.activeBookId;
        this.saves = Math.max(this.saves, savedByOf(this.settings)[this.name] ?? 0) + 1;
        this.settings.savedBy = { ...savedByOf(this.settings), [this.name]: this.saves };
        const json = JSON.stringify(this.settings);
        this.history.holds(this.held(json));
        this.file = { json, knows: new Set(this.knows), seen: new Set(this.seen) };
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
        const worth = (file: File): File => this.updated ? withSetupsWorthSaving(file) : file;
        const keptOwn = !sameAuthorSettings(worth(theirs), worth(arriving)) || this.history.lacksOlderSave(JSON.parse(arrived) as File, JSON.parse(this.held(JSON.stringify(arriving))) as File, this.name);
        this.settings = { ...plain(arriving), activeBookId: this.settings.activeBookId } as Settings;
        this.loaded();
        this.history.holds(arrived, !keptOwn);
        if (settled) this.history.took(this.held(JSON.stringify(arriving)));
        this.knows = new Set([...this.knows, ...sent.knows]);
        this.seen = new Set([...this.seen, ...sent.seen]);
        this.file = { json: sent.json, knows: sent.knows, seen: sent.seen };
        if (keptOwn) this.save();
        this.fresh = false;
    }

    /** The other computer's file replaces this one's while Obsidian is closed here. Only when it has every save made here. */
    takeClosed(sent: Sent): void {
        const theirs = savedByOf(JSON.parse(sent.json) as File);
        if (sent.json === this.file.json || Object.entries(savedByOf(JSON.parse(this.file.json) as File)).some(([computer, count]) => (theirs[computer] ?? 0) < count)) return;
        this.file = sent;
        this.knows = new Set(sent.knows);
        this.seen = new Set(sent.seen);
        this.start();
    }

    /** `undefined` is what the next book starts with, while there is none. */
    valueOf(id: string | undefined, what: string): string | number {
        const setup = bookSetup(this.settings, id);
        return what === 'acts' ? setup.actCount : setup.subplotColors[Number(what)];
    }
}

const RINGS = DEFAULT_SETTINGS.subplotColors;

/** The vault as both computers had it on 9.6.0. `new` is updated; `old` updates when an order says so. */
export class Vault {
    choices: Choice[] = [];
    private added = 0;
    /** What each book was added with: the choices known then, the settings it brought its own of, and those typed for it while there was no book. */
    private readonly created = new Map<string, { knows: ReadonlySet<number>; own: string[]; typed: string[]; copied: string[]; older: boolean; first: boolean; lost?: boolean }>();
    private readonly removed = new Map<Computer, BookProfile>();
    readonly start: File = { books: [book('a'), book('b')], actCount: 3, actLabelsRaw: '', subplotColors: [...RINGS], savedBy: { new: 1, old: 1 } };
    new: Computer;
    old: Computer;

    /** The computers that make their choices for one book. */
    private readonly byBook = new Set(['new']);

    /**
     * `today`: both computers stay on 9.6.0's rules, and an update is only a restart. A choice for one book is then a
     * setting of its own, merged as 9.6.0 merges any setting.
     */
    constructor(private readonly today = false, books = ['a', 'b']) {
        this.start.books = books.map(id => book(id));
        if (today) for (const id of books) Object.assign(this.start, { [`${id} acts`]: 3, [`${id} 0`]: RINGS[0], [`${id} 1`]: RINGS[1] });
        this.new = new Computer('new', !today, this.start, 'a');
        this.old = new Computer('old', false, this.start, books[books.length - 1]);
    }

    /** What a computer shows for a book, or for the next one while there is none. `from` is the choice it should come from. */
    private valueOf(on: Computer, id: string | undefined, what: string, from?: Choice): string | number {
        if (this.today && from) {
            const key = from.next && !from.shared ? `next ${what}` : from.book ? `${from.book} ${what}` : undefined;
            if (key && on.settings[key] !== undefined) return on.settings[key] as string | number;
            return on.valueOf(undefined, what);
        }
        const own = this.today && id !== undefined && this.choices.some(choice => choice.book === id && choice.what === what);
        return own ? on.settings[`${id} ${what}`] as string | number : on.valueOf(on.settings.books!.length ? id : undefined, what);
    }

    /** A choice for a book. */
    private forBook(on: Computer, id: string, what: string, value: string | number, more: Partial<Choice> = {}): void {
        const n = this.choices.length + 1;
        if (this.today) on.settings[`${id} ${what}`] = value;
        this.choices.push({ id: n, book: id, what, value, after: new Set(on.knows), unsure: on.fresh, ...more });
        on.knows.add(n);
    }

    choose(on: Computer, what: string): void {
        const books = on.settings.books!;
        const id = books.some(entry => entry.id === 'a') ? 'a' : on.settings.activeBookId;
        const n = this.choices.length + 1;
        const value = what === 'acts' ? 3 + n : `#${String(100000 + n)}`;
        const colors = (list: readonly string[]) => list.map((color, i) => String(i) === what ? String(value) : color);
        const direct = this.byBook.has(on.name);
        const now = direct ? bookSetup(on.settings, id).subplotColors : on.settings.subplotColors!;
        const change = what === 'acts' ? { actCount: Number(value) } : { subplotColors: colors(now) };
        if (direct && this.today) on.settings[`${id ?? 'next'} ${what}`] = value;
        else if (direct) changeBookSetup(on.settings, id, change);
        else Object.assign(on.settings, change);
        this.choices.push({ id: n, ...(direct ? { book: id } : { shared: true }), what, value, after: new Set(on.knows), ...(id === undefined ? { next: true, seen: new Set(on.seen) } : {}), older: !this.byBook.has(on.name), unsure: on.fresh && (id !== undefined || !this.byBook.has(on.name)) });
        on.knows.add(n);
        on.save();
    }

    /**
     * A book joins the vault. An updated computer starts it from the open book, or from its original when it is a
     * draft: a choice made for that one is made for this one. A book from Community or an import brings its own acts.
     * Only one from Community can come back under the id it had here (`readds`).
     * The older version shows every book with the shared acts and colors.
     */
    add(on: Computer, how: 'adds' | 'drafts' | 'imports' | 'readds'): void {
        const books = on.settings.books!;
        if (how === 'drafts' && !books.length) return;
        const back = how === 'readds' ? this.removed.get(on) : undefined;
        if (how === 'readds' && (!back || books.some(entry => entry.id === back.id))) return;
        const first = books[0];
        const id = back?.id ?? `${on.name}${++this.added}`;
        const added = back ?? (how === 'drafts' ? { ...book(id), copy: { schemaVersion: 1, kind: 'draft', sourceBookId: first.id, createdAt: '' } } : book(id));
        const own = how === 'imports' || back ? ['acts'] : [];
        const made = { knows: new Set(on.knows), own: this.byBook.has(on.name) ? [...own] : [], typed: [] as string[], copied: [] as string[], older: !this.byBook.has(on.name), first: !books.length };
        this.created.set(id, made);
        on.seen.add(id);
        const carried: Array<[string, string | number, Partial<Choice>]> = [];
        if (!books.length) for (const what of WHAT) {
            const from = this.forNext(what, on.knows);
            for (const choice of this.choices) if (choice.next && choice.what === what && on.knows.has(choice.id)) choice.used = true;
            const accept = from.flatMap(choice => choice.accept ?? [choice.value]);
            if (from.some(choice => choice.next)) made.typed.push(what);
            if (from.some(choice => !choice.shared)) carried.push([what, this.today ? this.valueOf(on, undefined, what, from[0]) : accept[0], { accept }]);
        } else if (this.byBook.has(on.name) && !back) {
            const from = how === 'drafts' ? first.id : on.settings.activeBookId!;
            for (const what of WHAT) {
                const latest = this.latest(from, what, on.knows);
                if (latest.some(choice => choice.book && !choice.accept) || (latest.length && !this.created.has(from) && latest.some(choice => choice.book))) carried.push([what, this.valueOf(on, from, what), {}]);
                else if (this.created.has(from) && this.forListed(from, what).some(choice => !choice.shared || choice.next)) carried.push([what, this.valueOf(on, from, what), { accept: [this.valueOf(on, from, what), ...this.forListed(from, what).flatMap(choice => choice.accept ?? [choice.value])] }]);
                // A copy of a book with its own.
                if (this.created.get(from)?.own.includes(what) || latest.some(choice => choice.book && !choice.carried)) made.copied.push(what);
            }
        }
        on.emptied = [];
        on.setBooks([...books, added]);
        for (const [what, value, more] of carried) this.forBook(on, id, what, value, { ...more, carried: true });
        on.save();
        if (!own.length || !this.byBook.has(on.name)) return;
        const acts = 3 + this.choices.length + 1;
        if (!this.today) changeBookSetup(on.settings, id, { actCount: acts });
        this.forBook(on, id, 'acts', acts);
        on.save();
    }

    private readonly unset = (what: string): Choice => ({ id: 0, what, value: what === 'acts' ? 3 : RINGS[Number(what)], after: new Set(), shared: true });

    /** Those that no later one of them replaced. */
    private readonly last = (choices: Choice[]): Choice[] => choices.filter(choice => !choices.some(later => later.after.has(choice.id)));

    private inGone = false;
    /** The last choices for a book that is gone, and one made in the older version while it was there. */
    private forGone(id: string, what: string, among: ReadonlySet<number>): Choice[] {
        const own = this.latest(id, what, among);
        // Typed for the next book while this one was added on another computer, or shared there beside it.
        if (this.created.has(id) && !this.inGone) {
            this.inGone = true;
            const listed = this.forListed(id, what).filter(choice => !choice.id || among.has(choice.id));
            this.inGone = false;
            if (listed.length) return [...own, ...listed, ...this.last(this.choices.filter(choice => choice.what === what && among.has(choice.id) && choice.shared && !choice.next))];
        }
        const either = this.last(this.choices.filter(choice => choice.what === what && among.has(choice.id) && !choice.next && (choice.book === id || choice.shared)));
        if (own.some(choice => choice.unsure)) own.push(...this.choices.filter(choice => choice.what === what && choice.book === id));
        return own.length ? [...own, ...either] : [this.unset(what)];
    }

    /**
     * The choices the next book starts from, while there is none: those made since the last one went, else those for
     * the last one. When neither computer had seen the other's, either is right.
     */
    private forNext(what: string, among: ReadonlySet<number>): Choice[] {
        const known = this.choices.filter(choice => among.has(choice.id));
        const gone = this.last(known.filter(choice => choice.what === GONE));
        const typed = this.last(known.filter(choice => choice.what === what && choice.next)).filter(choice => !known.some(later => later.what === GONE && later.after.has(choice.id)));
        // The older version changed its shared setup, still showing a book.
        const beside = this.last(known.filter(choice => choice.what === what && choice.shared)).filter(choice => !choice.next && typed.every(other => !other.after.has(choice.id)));
        // A removed book changed on the other computer, which didn't know yet.
        const unseen = this.last(known.filter(choice => choice.what === what && this.gone.has(choice.book!) && !choice.carried && gone.every(event => !event.after.has(choice.id))));
        const removed = gone.flatMap(({ from, older }) => [...from!.flatMap(id => this.forGone(id, what, among)), ...(older ? this.last(known.filter(choice => choice.what === what && choice.shared)) : [])]);
        // Typed before the last one went, or on a computer that never saw that one.
        if (!typed.length || gone.some(event => typed.some(choice => !choice.after.has(event.id) && event.from!.some(id => !choice.seen!.has(id) || this.created.get(id)?.own.includes(what))))
            || typed.some(choice => choice.unsure && choice.older)) return [...typed, ...beside, ...removed, ...unseen, ...(gone.some(event => event.unsure) ? known.filter(choice => choice.what === what) : [])];
        // A book took it, and went too.
        return [...typed, ...beside, ...(typed.some(choice => choice.used) ? [...removed, ...unseen, ...this.last(known.filter(choice => choice.what === what && this.gone.has(choice.book!)))] : [])];
    }

    /** The choices for a listed book. One typed on a computer without a book, while this one was added on another, is for it too. */
    private forListed(id: string, what: string): Choice[] {
        const latest = this.latest(id, what);
        const made = this.created.get(id);
        // Removed, and back because this computer no longer knew the earlier files: a number typed meanwhile is for it.
        if (!made && this.gone.has(id)) return [...latest, this.unset(what), ...this.choices.filter(choice => choice.what === what && (choice.next || choice.book === id))];
        const unsure = made && latest.some(choice => choice.unsure);
        if (!unsure && (!made || made.own.includes(what) || latest.some(choice => choice.book && !choice.carried))) return [...latest, ...this.last(this.choices.filter(choice => choice.next && choice.what === what && !made?.knows.has(choice.id)))
            .filter(choice => made && !made.own.includes(what) && latest.some(own => !own.after.has(choice.id)))];
        const either = latest.length ? [...latest] : [this.unset(what)];
        // The older version showed this book with the shared setup, and it was changed there.
        const shared = this.last(this.choices.filter(choice => choice.shared && !choice.next && choice.what === what && !made.knows.has(choice.id)));
        // Its number is the one every book shares, so a later shared one is for it too.
        const follows = latest.some(choice => choice.accept?.some(value => [this.unset(what), ...this.choices].some(other => other.what === what && other.shared && other.value === value)));
        if (made.first || made.older || follows) either.push(...shared);
        // Its computer started again before it had sent this book: what arrives wins, as for any setting.
        if (made.older && made.lost) either.push(this.unset(what));
        if (unsure) either.push(...this.choices.filter(choice => choice.what === what && choice.book === id));
        // The older version changed the acts it showed for the book this one was copied from.
        if (made.copied.includes(what)) either.push(...this.last(this.choices.filter(choice => choice.shared && !choice.next && choice.what === what)));
        // A second book there: the file doesn't tell it from the first, which took what was typed. Its own ones stood in the file as that computer knew them.
        if (made.older && !made.first) either.push(this.unset(what), ...this.choices.filter(choice => choice.next && choice.what === what), ...[...this.goneThere].flatMap(book => this.latest(book, what, made.knows)),
            ...this.choices.filter(choice => choice.carried && choice.what === what && this.created.get(choice.book!)?.older));
        // It was added there beside another book, and that one went: the file doesn't tell which came first.
        if (made.older && !made.first) either.push(...[...this.goneThere].flatMap(book => this.forGone(book, what, new Set(this.choices.map(choice => choice.id)))));
        // It was added there, and another computer added a book or removed the last one: nothing tells whether this one was the next.
        const elsewhere = this.choices.filter(choice => choice.what === GONE && !choice.seen!.has(id));
        if (made.older && ([...this.created].some(([other, its]) => other !== id && !its.older) || elsewhere.length)) {
            const all = this.last(this.choices.filter(choice => choice.shared && choice.what === what));
            either.push(...(all.length ? all : [this.unset(what)]), ...elsewhere.flatMap(({ from, after }) => from!.flatMap(book => [...this.latest(book, what, after), ...this.forGone(book, what, new Set(this.choices.map(choice => choice.id)))])));
        }
        const typed = this.choices.filter(choice => choice.next && choice.what === what && !made.knows.has(choice.id) && (!choice.seen!.has(id) || this.gone.has(id))
            && !this.choices.some(later => later.what === what && later.after.has(choice.id) && (later.next || later.book === id)));
        const nobodyTook = typed.filter(choice => !choice.used);
        // The author typed another for this book, or for the one it was made from: one of the two.
        const both = !made.first || made.typed.includes(what) || made.copied.includes(what) || shared.length
            || this.choices.some(choice => choice.what === what && choice.shared && !choice.next && typed.some(other => !other.after.has(choice.id) && !choice.after.has(other.id)));
        return nobodyTook.length && !both && !this.gone.has(id) && !unsure ? nobodyTook : [...either, ...typed];
    }

    private startsAgain(on: Computer): void {
        const other = on === this.new ? this.old : this.new;
        // This version notes what is typed while there is no book, so that one still wins.
        for (const choice of this.choices) if (on.knows.has(choice.id) && !other.knows.has(choice.id) && (!choice.next || choice.older)) choice.unsure = true;
        on.start();
        on.fresh = true;
    }

    /** The open book goes. */
    remove(on: Computer): void {
        const books = on.settings.books!;
        const gone = books.find(({ id }) => id === on.settings.activeBookId);
        if (!gone) return;
        this.removed.set(on, gone);
        on.emptied = [...(this.byBook.has(on.name) ? [] : on.emptied), gone.id];
        on.setBooks(books.filter(entry => entry !== gone));
        this.gone.add(gone.id);
        if (!this.byBook.has(on.name)) this.goneThere.add(gone.id);
        if (!on.settings.books!.length) this.lastWent(on, on.emptied);
        on.save();
    }

    /** Every book that was removed. */
    private readonly gone = new Set<string>();
    /** Those removed by the older version. */
    private readonly goneThere = new Set<string>();

    private lastWent(on: Computer, removed: string[]): void {
        const n = this.choices.length + 1;
        // The older version keeps the entry another computer made, beside its own book.
        const from = this.byBook.has(on.name) ? removed : [...new Set([...removed, ...this.choices.flatMap(choice => choice.from ?? [])])];
        this.choices.push({ id: n, what: GONE, value: '', after: new Set(on.knows), seen: new Set(on.seen), from, older: !this.byBook.has(on.name), unsure: on.fresh });
        on.knows.add(n);
    }

    /** The choices that no later one replaced. One for the book itself stands before any for the shared setup. */
    latest(id: string, what: string, among: ReadonlySet<number> = new Set(this.choices.map(choice => choice.id))): Choice[] {
        const all = this.choices.filter(choice => choice.what === what && among.has(choice.id));
        const own = all.filter(choice => choice.book === id);
        const candidates = own.length ? own : all.filter(choice => choice.shared);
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
                for (const made of this.created.values()) made.lost = true;
                this.startsAgain(on);
            }
            else if (what === 'restarts') this.startsAgain(on);
            else if (what === 'adds' || what === 'drafts' || what === 'imports' || what === 'readds') this.add(on, what);
            else if (what === 'removes') this.remove(on);
            else this.choose(on, what);
        } else if (name === 'sync to old') this.sync(this.old, this.new.file);
        else if (name === 'sync to new') this.sync(this.new, this.old.file);
        else if (name === 'sync to closed old') this.old.takeClosed(this.new.file);
        else if (name === 'sync to closed new') this.new.takeClosed(this.old.file);
        else {
            // Both saved before either file arrived.
            const [fromNew, fromOld] = [this.new.file, this.old.file];
            this.sync(this.old, fromNew);
            this.sync(this.new, fromOld);
        }
    }

    private sync(to: Computer, file: Sent): void {
        const empty = !to.settings.books!.length;
        to.take(file);
        // Each computer removed another book.
        if (!empty && !to.settings.books!.length && !this.choices.some(choice => choice.what === GONE && to.knows.has(choice.id) && [...to.seen].every(id => choice.seen!.has(id)
            && !(this.created.get(id)?.knows ?? new Set()).has(choice.id)))) this.lastWent(to, [...this.gone]);
        // An older version now shows that book with the shared acts typed for the next one: nothing in its file tells the two apart.
        if (empty && to.settings.books!.length && !this.byBook.has(to.name)) for (const choice of this.choices) if (choice.next && choice.shared && to.knows.has(choice.id)) choice.used = true;
    }

    settle(): void {
        for (let i = 0; i < 12 && this.new.file.json !== this.old.file.json; i++) this.step(i % 2 ? 'sync to new' : 'sync to old');
    }

    /** What is wrong after this order: which setting, and how. */
    problems(again = false): Array<{ what: string; how: string }> {
        this.settle();
        this.step('old updates');
        this.settle();
        const found: Array<{ what: string; how: string }> = [];
        const [books, others] = [this.new, this.old].map(on => on.settings.books!.map(({ id }) => id).sort().join());
        if (books !== others) found.push({ what: 'books', how: `${books} on one computer, ${others} on the other` });
        const all = new Set(this.choices.map(choice => choice.id));
        for (const id of books ? this.new.settings.books!.map(entry => entry.id) : [undefined]) for (const what of WHAT) {
            const name = `${id ?? 'next book'} ${what}`;
            const from = id === undefined ? this.forNext(what, all) : this.forListed(id, what);
            const typed = from.find(choice => choice.next || id === undefined);
            const [here, there] = [this.valueOf(this.new, id, what, typed), this.valueOf(this.old, id, what, typed)];
            // Typed on both, and the files crossed: each has the other's until the next save, as for any setting.
            const crossed = here !== there && (id === undefined || this.last(this.choices.filter(choice => choice.what === what && (choice.next || choice.shared))).length > 1);
            if (crossed && !again) {
                this.new.save();
                return this.problems(true);
            }
            if (here !== there) found.push({ what: name, how: `${name}: ${here} on one computer, ${there} on the other` });
            const right = from.length ? from.flatMap(choice => choice.accept ?? [choice.value]) : [what === 'acts' ? 3 : RINGS[Number(what)]];
            if (here === there && !right.includes(here)) found.push({ what: name, how: `${name}: ${here}, not ${[...new Set(right)].join(' or ')}` });
        }
        return found;
    }
}

export const run = (order: readonly string[], books: string[], today = false) => {
    const vault = new Vault(today, books);
    for (const step of order) vault.step(step);
    return vault.problems();
};

/**
 * What an order loses that 9.6.0 keeps. A computer forgets the earlier files when Obsidian restarts, so a change it
 * had not sent yet gives way to the arriving file. That is so for every setting, and the author gets a copy and a Notice.
 */
export const after = (order: readonly string[], books: string[]): string | null => {
    const problems = run(order, books);
    if (!problems.length) return null;
    const lostToday = new Set(run(order, books, true).map(problem => problem.what));
    return problems.find(problem => !lostToday.has(problem.what))?.how ?? null;
};

/** Every order of up to `length` of these steps. */
export function* orders(steps: readonly string[], length: number): Generator<string[]> {
    if (!length) return;
    for (const step of steps) {
        yield [step];
        for (const rest of orders(steps, length - 1)) yield [step, ...rest];
    }
}

/** Every order of these changes and syncs, after `first`, that loses something 9.6.0 keeps. */
export const wrongOrders = (steps: readonly string[], length: number, books: string[], first: readonly string[] = []): string[] => {
    const wrong: string[] = [];
    for (const rest of orders(steps, length)) {
        const order = [...first, ...rest];
        const problem = after(order, books);
        if (problem) wrong.push(`${order.join(', ')} → ${problem}`);
    }
    return wrong;
};
