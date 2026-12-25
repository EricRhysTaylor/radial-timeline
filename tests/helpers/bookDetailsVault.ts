/**
 * A vault, for tests, that holds only Book Details notes: one per book
 * folder, with the Title set in Settings → Publish. It is what
 * `pluginBookTitle` reads (publishing/activeBookNotes.ts), so a test gives a
 * book its public name the way an author does.
 *
 *   app: { ...bookDetailsVault({ 'Books/Orchard': 'The Paper Orchard' }) }
 *
 * A folder mapped to undefined has a Book Details note with no Title.
 */

export function bookDetailsVault(titles: Record<string, string | undefined> = {}) {
    const files = Object.keys(titles).map(folder => ({ path: `${folder}/000 Book Details.md`, basename: '000 Book Details', folder }));
    const frontmatter = (folder: string) => ({ Class: 'BookMeta', Book: titles[folder] === undefined ? {} : { title: titles[folder] } });
    return {
        // The vault is open and its notes are read.
        workspace: { layoutReady: true, onLayoutReady: (run: () => void) => run() },
        vault: {
            getFolderByPath: (path: string) => (path in titles ? { path } : null),
            getMarkdownFiles: () => files,
            getFileByPath: (path: string) => files.find(file => file.path === path) ?? null,
            /** The note as its file has it. JSON is YAML. */
            read: async (file: { folder: string }) => `---\nClass: BookMeta\nBook: ${JSON.stringify(frontmatter(file.folder).Book)}\n---\n`,
        },
        metadataCache: {
            on: (_event: string, _run: () => void) => ({}),
            offref: () => undefined,
            getFileCache: (file: { folder?: string }) => {
                if (file.folder === undefined || !(file.folder in titles)) return null;
                return { frontmatter: frontmatter(file.folder) };
            },
        },
    };
}
