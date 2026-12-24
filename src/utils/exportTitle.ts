import { t } from '../i18n';
import { hasDesktopFeatures } from '../platform/nodeModules';

/** The exporter's name in menus, commands and its own window: a tablet makes Markdown only. */
export function exportTitle(): string {
    return hasDesktopFeatures() ? t('commands.manuscriptExport') : t('commands.manuscriptExportTablet');
}
