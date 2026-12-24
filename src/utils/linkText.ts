const WIKILINK = /(!?)\[\[([^\][|]*)(?:\|([^\][]*))?\]\]/g;
/** Any markdown link or image: `[shown](target)`, `[shown](<target with spaces>)`, `![alt](target)`.
 * A bare target may hold balanced parentheses, as in `wiki/Foo_(bar)`, so the
 * link ends at its own closing parenthesis rather than the first one. */
const MARKDOWN_LINK = /(!?)\[([^\]]*)\]\((?:<[^>]*>|(?:[^()]|\([^()]*\))*)\)/g;
/** File types Obsidian embeds as media rather than as a note. Their embeds carry nothing a reader reads. */
const ATTACHMENT = /\.(?:png|jpe?g|gif|bmp|svg|webp|avif|heic|tiff?|mp3|wav|m4a|ogg|3gp|flac|webm|mp4|ogv|mov|mkv|pdf)$/i;

/**
 * Stands in for a removed embed until the spaces around it close up: U+FFFC,
 * Unicode's own placeholder for a removed embedded object. A control character
 * here would put one in the regular expression below, which Obsidian's
 * community review flags.
 */
const REMOVED = '\uFFFC';

function markdownTarget(link: string): string {
    const open = link.lastIndexOf('](');
    const target = link.slice(open + 2, -1).trim();
    const bare = target.startsWith('<') ? target.slice(1, target.indexOf('>')) : target.split(/\s+/)[0];
    return bare.split(/[?#]/)[0];
}

/**
 * Text as the reader sees it in Obsidian, with no link target left in it. The
 * authored form of a link carries its target, which can be a folder path in
 * the vault (`[[People/Mira]]`, `[Mira](People/Mira.md)`) or a web address,
 * so every link leaves as its shown text and never as the link itself:
 *
 * - `[[People/Mira]]` and `[[Mira#Bio]]` leave as `Mira`; `[[People/Mira|M.]]` as `M.`.
 * - A note embed `![[Letters/Note]]` leaves as its alias or the note's name.
 * - An attachment embed (`![[map.png]]`, `![alt](scan.pdf)`) is removed: it
 *   shows a picture or a file, not words, and its name is often a path or a
 *   camera file name.
 * - A markdown link, to a note or to the web, leaves as its shown text. No URL
 *   in link form leaves the vault.
 */
export function linkText(text: string): string {
    return text
        .replace(WIKILINK, (_match: string, embed: string, target: string, alias?: string) => {
            const [path, heading = ''] = target.split('#');
            if (embed && ATTACHMENT.test(path.trim())) return REMOVED;
            const shown = alias?.trim();
            if (shown) return shown;
            const note = path.split('/').pop() ?? ''; // SAFE: split always yields at least one segment
            return (note.replace(/\.md$/i, '').trim() || heading.trim());
        })
        .replace(MARKDOWN_LINK, (match: string, embed: string, shown: string) => (
            embed && ATTACHMENT.test(markdownTarget(match)) ? REMOVED : shown.trim()
        ))
        .replace(/[ \t]*\uFFFC[ \t]*/g, ' ')
        .trim();
}
