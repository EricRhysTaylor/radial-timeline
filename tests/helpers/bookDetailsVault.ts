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
    return {
        vault: { getMarkdownFiles: () => files },
        metadataCache: {
            getFileCache: (file: { folder?: string }) => {
                if (file.folder === undefined || !(file.folder in titles)) return null;
                const title = titles[file.folder];
                return { frontmatter: { Class: 'BookMeta', Book: title === undefined ? {} : { title } } };
            },
        },
    };
}
