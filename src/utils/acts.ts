import type { TimelineItem } from '../types';
import { t } from '../i18n';
import { bookSetup, type BookSetupSettings } from './bookSetup';
import { getBookIdForPath } from './books';

/** A book's Act count. `undefined` is a note outside every book: it takes the active book's. */
export function getConfiguredActCount(settings: BookSetupSettings, bookId: string | undefined): number {
    return bookSetup(settings, bookId).actCount;
}

/** The Act count for the scenes of a folder: its book's. */
export function actCountForPath(settings: BookSetupSettings, path: string): number {
    return getConfiguredActCount(settings, getBookIdForPath(settings.books, path));
}

/** A book's act labels, one for each act it names. */
export function parseActLabels(settings: BookSetupSettings, bookId: string | undefined): string[] {
    const { actCount, actLabelsRaw } = bookSetup(settings, bookId);
    if (!actLabelsRaw.trim()) return [];
    return actLabelsRaw
        .split(',')
        .map(label => label.trim())
        .slice(0, actCount);
}

export function resolveActLabel(
    actIndex: number,
    labels: string[]
): string {
    const label = labels[actIndex];
    return label && label.length > 0 ? label : t('timeline.acts.actFallback', { number: actIndex + 1 });
}

/** A timeline item's 1-based act as manuscript renumbering reads it: actNumber, else the Act text, else act 1. */
export function timelineItemAct(item: Pick<TimelineItem, 'act' | 'actNumber'>): number {
    const fromActNumber = Number(item.actNumber);
    if (Number.isFinite(fromActNumber) && fromActNumber > 0) return fromActNumber;
    const fromAct = Number(item.act);
    return Number.isFinite(fromAct) && fromAct > 0 ? fromAct : 1;
}

/** The name of an act in a list that can span several books: their shared label, or its number when their labels differ. */
export function actLabelAcross(settings: BookSetupSettings, bookIds: ReadonlyArray<string | undefined>, act: number): string {
    const names = new Set(bookIds.map(id => resolveActLabel(act - 1, parseActLabels(settings, id))));
    return names.size === 1 ? [...names][0] : resolveActLabel(act - 1, []);
}

export function clampActNumber(actNumber: number | undefined, actCount: number): number {
    const n = typeof actNumber === 'number' && Number.isFinite(actNumber) ? Math.floor(actNumber) : 1;
    if (n < 1) return 1;
    if (n > actCount) return actCount;
    return n;
}

