/**
 * Which local build destinations a development build may write.
 *
 * A vault plugin folder that already exists is updated. A missing one is
 * created only in a vault folder that exists and has never used Radial
 * Timeline (no `Radial Timeline/` folder at its root), such as a test vault a
 * script has just made.
 *
 * Otherwise the vault is skipped. On 2026-11-26 the build created the Author
 * vault's plugin folder on a new Mac while Obsidian Sync was still bringing
 * the vault down. The plugin then loaded with code and no data.json, wrote
 * default settings, and those replaced the author's real settings when Sync
 * caught up. A vault that has used Radial Timeline gets its plugin folder,
 * settings included, from Sync or from the author, never from a build.
 * (Command Center/Agent Runs/2026-11-30 Lost Community connection on a new Mac.md)
 *
 * Destinations outside a vault (./release, ./build) are always written.
 *
 * @param {Array<{ path: string, name: string }>} dests
 * @param {(path: string) => boolean} exists
 * @returns {{ write: Array<{ path: string, name: string }>, skipped: Array<{ dest: { path: string, name: string }, reason: 'no_vault' | 'used_vault' }> }}
 */
export function selectBuildTargets(dests, exists) {
	const write = [];
	const skipped = [];
	for (const dest of dests) {
		const at = dest.path.indexOf('/.obsidian/plugins/');
		if (at === -1 || exists(dest.path)) {
			write.push(dest);
			continue;
		}
		const vaultRoot = dest.path.slice(0, at);
		if (!exists(vaultRoot)) {
			skipped.push({ dest, reason: 'no_vault' });
		} else if (exists(`${vaultRoot}/Radial Timeline`)) {
			skipped.push({ dest, reason: 'used_vault' });
		} else {
			write.push(dest);
		}
	}
	return { write, skipped };
}

/** One console line per skipped vault. */
export function describeSkippedTarget({ dest, reason }) {
	return reason === 'no_vault'
		? `Skipped ${dest.name}: no vault folder at ${dest.path.slice(0, dest.path.indexOf('/.obsidian/plugins/'))}.`
		: `Skipped ${dest.name}: Radial Timeline is not installed in that vault yet, but the vault has used it. Let Obsidian Sync bring the plugin folder with its settings, or install the plugin there by hand.`;
}
