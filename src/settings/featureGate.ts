import type RadialTimelinePlugin from '../main';

/**
 * Development-build gate. Authors see no beta features: everything released
 * is released. This gate only hides the "Dev —" commands and AI jobs (not
 * yet released; see docs/engineering/ROADMAP.md) outside vaults a local
 * development build was deployed to: esbuild.config.mjs writes this marker into those plugin
 * folders. Every build ships the same main.js, so Obsidian's review can
 * reproduce the release from a plain `npm run build`.
 */
export const BETA_FEATURES_MARKER = 'beta-features';

export async function detectBetaFeatures(plugin: Pick<RadialTimelinePlugin, 'app' | 'manifest'>): Promise<boolean> {
    const dir = plugin.manifest.dir;
    return !!dir && await plugin.app.vault.adapter.exists(`${dir}/${BETA_FEATURES_MARKER}`);
}
