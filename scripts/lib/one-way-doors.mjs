/*
 * One-way doors for a plugin release (Decision 2026-12-05, "Fresh reviewer and one-way doors").
 * The list lives in the workspace: Platform/Community Test Environment/one-way-doors.json, the same file
 * the Community release train reads. This module only applies the plugin's doors to a diff.
 */

/** fnmatch-style glob, as run-train.py reads it: * also crosses /. */
export function globToRegExp(glob) {
    return new RegExp('^' + glob.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$');
}

const matchesAny = (file, globs) => globs.some(glob => globToRegExp(glob).test(file));

/**
 * The plugin doors a unified diff opens: a file under a door's paths, or an added line matching its pattern.
 * @param {string} diff  output of `git diff <last tag> HEAD`
 * @param {string} doorsJson  the text of one-way-doors.json
 * @returns {{ door: object, files: string[] }[]}
 */
export function pluginDoorsOpened(diff, doorsJson) {
    const data = JSON.parse(doorsJson);
    if (data.schema !== 'rt-one-way-doors/1') throw new Error('one-way-doors.json: schema is not rt-one-way-doors/1');
    const opened = [];
    for (const door of data.doors.filter(d => d.repo === 'plugin')) {
        const caseless = door.added?.startsWith('(?i)');
        const pattern = door.added ? new RegExp(caseless ? door.added.slice(4) : door.added, caseless ? 'i' : '') : null;
        const files = new Set();
        let file = null;
        // A "+++ " line is a file header only before the file's first hunk; inside a hunk it is
        // an added line whose text starts with "++ ", and must not end the current file.
        let inHeader = false;
        for (const line of diff.split('\n')) {
            if (line.startsWith('diff --git ')) { inHeader = true; continue; }
            if (line.startsWith('@@')) { inHeader = false; continue; }
            if (inHeader && line.startsWith('+++ ')) {
                file = line === '+++ /dev/null' ? null : line.slice(4).replace(/^b\//, '');
                if (file && matchesAny(file, data.exclude ?? [])) file = null;
                if (file && matchesAny(file, door.paths ?? [])) files.add(file);
                continue;
            }
            if (file && pattern && line.startsWith('+') && matchesAny(file, door.added_in ?? []) && pattern.test(line.slice(1))) {
                files.add(file);
            }
        }
        if (files.size > 0) opened.push({ door, files: [...files].sort() });
    }
    return opened;
}
