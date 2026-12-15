import { setIcon } from 'obsidian';
import { t } from '../../i18n';
import { docsUrl } from '../../utils/docsUrl';

/** The help links at the top of Settings → Resources, each with its own icon and the outbound arrow. */
export const RESOURCE_LINKS = [
    { key: 'resourcesGettingStarted', icon: 'rocket', href: docsUrl('Getting-Started') },
    { key: 'resourcesWiki', icon: 'book-open', href: docsUrl() },
    { key: 'resourcesVideos', icon: 'circle-play', href: 'https://www.youtube.com/@RadialTimeline' },
] as const;

export function renderResourceLinks(containerEl: HTMLElement): void {
    // The heading names the nav, so "Learn more" is announced once.
    const links = containerEl.createEl('nav', { cls: 'ert-resource-links' });
    const helpHeading = links.createEl('h2', { text: t('ui.settingsTab.resourcesHelp') });
    helpHeading.id = `ert-resources-help-${crypto.randomUUID()}`;
    links.setAttribute('aria-labelledby', helpHeading.id);
    for (const { key, icon, href } of RESOURCE_LINKS) {
        const link = links.createEl('a', { href, attr: { target: '_blank', rel: 'noopener noreferrer' } });
        setIcon(link.createSpan({ cls: 'ert-resource-link-icon', attr: { 'aria-hidden': 'true' } }), icon);
        link.createSpan({ text: t(`ui.settingsTab.${key}`) });
        setIcon(link.createSpan({ cls: 'ert-resource-link-arrow', attr: { 'aria-hidden': 'true' } }), 'arrow-up-right');
    }
}
