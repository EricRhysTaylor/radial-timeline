import type { InquiryZone } from '../state';

/** A current brief next to this one: its question and zone, as the glyph shows them. */
export type InquiryBriefingNeighbor = {
    path: string;
    /** The saved answer behind the brief, so the bar opens exactly that one. */
    sessionKey: string;
    label: string;
    zone: InquiryZone;
};

/** Previous and Next across the current briefs, in glyph order, Setup through Payoff. */
export type BriefingPosition = {
    /** 1-based. */
    position: number;
    total: number;
    previous: InquiryBriefingNeighbor | null;
    next: InquiryBriefingNeighbor | null;
};

export type BriefingSide = 'previous' | 'next';

/**
 * Where a brief sits among the current briefs. Null when it is not one of
 * them (an outdated brief, or one from another book or AI engine) or when it
 * is the only one, so there is nowhere to go.
 */
export function locateBriefInSequence(briefs: readonly InquiryBriefingNeighbor[], briefPath: string): BriefingPosition | null {
    const index = briefs.findIndex(brief => brief.path === briefPath);
    if (index < 0 || briefs.length < 2) return null;
    return {
        position: index + 1,
        total: briefs.length,
        previous: briefs[index - 1] ?? null,
        next: briefs[index + 1] ?? null
    };
}

/**
 * What the bar calls a question: its own name, or its words when it is named
 * only by its zone ("Setup"), since the bar already shows the zone.
 */
export function briefingNeighborLabel(name: string, zone: InquiryZone, zoneName: string, questionText: string): string {
    const named = name.trim();
    const lower = named.toLocaleLowerCase();
    const zoneOnly = !named || lower === zone || lower === zoneName.toLocaleLowerCase();
    return zoneOnly ? questionText : named;
}
