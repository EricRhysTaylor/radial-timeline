import type { WorkspaceLeaf } from 'obsidian';

export interface Session {
    outlinePath?: string;
    open: boolean;
    matrix: boolean;
    filter: string;
    selected?: string;
    revealOnOpen?: string;
    compare?: string;
    query: string;
    draft: string;
    composing?: boolean;
    focusIdea?: boolean;
    saving?: boolean;
    pick?: string;
    reviewBook?: string;
    scroll: Map<string, number>;
    returnTo?: { book?: string; top: number };
}
const sessions = new WeakMap<WorkspaceLeaf | HTMLElement, Session>();

export function designerSession(key: WorkspaceLeaf | HTMLElement): Session {
    let session = sessions.get(key);
    if (!session) {
        session = { open:false, matrix:false, filter:'all', query:'', draft:'', scroll:new Map() };
        sessions.set(key,session);
    }
    return session;
}

export function designerIsOpen(leaf: WorkspaceLeaf) { return sessions.get(leaf)?.open; }

/** Delivery survives an asynchronous Bases mount. Never write an override to the author's Base. */
export function requestDesigner(leaf: WorkspaceLeaf, path: string, selected?: string) {
    const session = designerSession(leaf);
    session.open = true;
    session.outlinePath = path;
    session.matrix = false;
    session.pick = session.compare = undefined;
    session.composing = session.focusIdea = false;
    session.scroll.clear();
    session.filter = 'all';
    session.query = '';
    session.selected = selected;
    session.revealOnOpen = selected;
}
