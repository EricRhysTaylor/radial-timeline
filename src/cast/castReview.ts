import type { SceneProposal } from '../onboarding/OnboardingService';
import { sanitizeFileName } from '../onboarding/paths';

export interface CastMember {
    /** Resolved note path in the audit, or the proposed profile name during import. */
    key: string;
    name: string;
    /** What a link to them holds before any "|": the note's name, or its path when notes share that name. */
    target: string;
    appearances: Appearance[];
    bulk?: CastChoice;
    bio?: { path: string; aliases: string[]; book: string; character: boolean };
}

export interface Appearance {
    scene: number;
    title: string;
    original: string;
    display: string;
    choice?: CastChoice;
    excluded?: boolean;
}

export interface CastChoice {
    mode: 'merge' | 'alias';
    target: CastMember;
}

// Only suggest an exact title difference. Shared surnames and similar spelling
// carry no identity information. Suggestions never become assignments.
const TITLE = /^(?:mr|mrs|ms|mx|miss|dr|prof|sir|dame|lord|lady|captain|capt|rev|colonel)\.?\s+(.+)$/i;

export function possibleMatches(person: CastMember, cast: CastMember[]): CastMember[] {
    if (TITLE.test(person.name)) return [];
    return cast.filter(other => TITLE.exec(other.name)?.[1].toLowerCase() === person.name.toLowerCase());
}

export function castLink(appearance: Appearance, choice?: CastChoice): string {
    if (!choice) return appearance.original;
    const { target, name } = choice.target;
    const shown = choice.mode === 'alias' ? appearance.display : name;
    return '[[' + target + (shown === target ? '' : '|' + shown) + ']]';
}

function isLinkList(value: unknown): value is string[] {
    return Array.isArray(value) && value.every(item => typeof item === 'string');
}

function safeName(name: string): boolean {
    return !!name && sanitizeFileName(name) === name && !/[\r\n]/.test(name);
}

/** Only the author's per-scene choices affect the proposed import. No vault writes here. */
export class ImportCast {
    readonly members: CastMember[];
    private readonly rows = new Map<SceneProposal, Map<string, Appearance>>();

    constructor(private readonly proposals: SceneProposal[]) {
        const members = new Map<string, CastMember>();
        proposals.forEach((scene, index) => {
            if (!scene.frontmatter) return;
            const links = scene.frontmatter.Character;
            if (!isLinkList(links)) return;
            // The profile list omits carried paths and deduplicates repeated targets.
            // Match each eligible entry by target, never by its position in that list.
            const authored = new Set<string>();
            const plain = new Map<string, string>();
            for (const link of links) {
                const match = /^\[\[([^\]|]+)(?:\|[^\]]+)?\]\]$/.exec(link);
                if (!match) continue;
                const key = match[1].toLowerCase();
                if (link !== '[[' + match[1] + ']]') authored.add(key);
                else plain.set(key, link);
            }
            // A mismatched list of profiles is not safe to rewrite.
            if (scene.characters.some(name => safeName(name) && !plain.has(name.toLowerCase()) && !authored.has(name.toLowerCase()))) return;
            const row = new Map<string, Appearance>();
            scene.characters.forEach(name => {
                const original = plain.get(name.toLowerCase());
                if (!original || !safeName(name) || authored.has(name.toLowerCase())) return;
                const key = name.toLowerCase();
                const member: CastMember = members.get(key) ?? { key, name, target: name, appearances: [] };
                const occurrence = {
                    scene: index, title: (index + 1) + ' · ' + (scene.title || scene.sourceRef),
                    original, display: name
                };
                member.appearances.push(occurrence);
                members.set(key, member);
                row.set(key, occurrence);
            });
            this.rows.set(scene, row);
        });
        this.members = [...members.values()];
    }

    /** Keep a single destination. No A → B → C chains or circular redirects. */
    targets(source: CastMember): CastMember[] {
        if (this.members.some(person => person.appearances.some(row => row.choice?.target === source))) return [];
        return this.members.filter(person => person !== source && !person.appearances.some(row => row.choice));
    }

    choose(source: CastMember, row: Appearance, choice?: CastChoice): boolean {
        if (!source.appearances.includes(row) || !this.members.includes(source)) return false;
        if (choice && !this.targets(source).includes(choice.target)) return false;
        row.excluded = !!source.bulk && !choice;
        row.choice = choice;
        return true;
    }

    /** Stage only the chosen name's eligible appearances. Preserve exclusions
     * when changing the target or switching between merge and alias. */
    chooseAll(source: CastMember, choice?: CastChoice): boolean {
        if (!this.members.includes(source) || (choice && !this.targets(source).includes(choice.target))) return false;
        for (const row of source.appearances) {
            if (!choice) row.excluded = false;
            if (!row.excluded) row.choice = choice;
        }
        source.bulk = choice;
        return true;
    }

    /** Keep the staged values, but allow a different decision in every scene. */
    editIndividually(source: CastMember): void {
        if (this.members.includes(source)) source.bulk = undefined;
    }

    /** Only an unambiguous alias used for the entire name belongs on a new bio. */
    aliasesFor(name: string): string[] {
        return this.members.filter(source => source.appearances.every(row =>
            row.choice?.mode === 'alias' && row.choice.target.key === name.toLowerCase()
        ) && !this.proposals.some(scene =>
            scene.characters.some(value => value.toLowerCase() === source.key) && !this.rows.get(scene)?.has(source.key)
        )).map(source => source.name);
    }

    preview(row: Appearance): string {
        const links = this.resolve(this.proposals[row.scene]).frontmatter?.Character;
        return Array.isArray(links) ? links.join(', ') : row.original;
    }

    resolve(scene: SceneProposal): SceneProposal {
        const row = this.rows.get(scene);
        const original = scene.frontmatter?.Character;
        if (!row || !isLinkList(original) || ![...row.values()].some(entry => entry.choice)) return scene;
        // The first character carries POV. Keep that order and count each target
        // only once even when two names for the same person appear together.
        const seen = new Set<string>();
        const names = new Map<string, string>();
        for (const name of scene.characters) {
            const resolved = row.get(name.toLowerCase())?.choice?.target.name ?? name; // SAFE: preserve untouched names.
            if (!names.has(resolved.toLowerCase())) names.set(resolved.toLowerCase(), resolved);
        }
        const characters = [...names.values()];
        const links: string[] = [];
        for (const link of original) {
            const target = /^\[\[([^\]|]+)(?:\|[^\]]+)?\]\]$/.exec(link)?.[1];
            const entry = target ? row.get(target.toLowerCase()) : undefined;
            const key = entry?.choice?.target.key ?? target?.toLowerCase();
            if (key && seen.has(key)) continue;
            if (key) seen.add(key);
            links.push(entry?.choice ? castLink(entry, entry.choice) : link);
        }
        return { ...scene, characters, frontmatter: { ...scene.frontmatter, Character: links } };
    }
}
