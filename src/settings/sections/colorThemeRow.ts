import { Notice, Setting as Settings, type DropdownComponent, type ExtraButtonComponent } from 'obsidian';
import { t } from '../../i18n';
import type RadialTimelinePlugin from '../../main';
import { confirmWithErtModal } from '../../modals/ErtConfirmModal';
import type { ColorSet } from '../../types/settings';
import { NamePromptModal } from '../../ui/NamePromptModal';
import {
    COLOR_THEMES, COLOR_THEME_IDS, colorSetNamed, colorSetsWritable, freeColorSetName, removeColorSet, renameColorSet,
    sameColors, saveColorSet, savedColorSets, wornColors, type ColorSetKind, type ColorThemeId,
} from '../../utils/colorThemes';
import { withTooltip } from '../../utils/domTooltip';

/** The menu's entry for colors that are in no set. It shows only while they are in use. */
const CUSTOM = 'custom';
const themeOption = (id: ColorThemeId): string => `theme:${id}`;
const setOption = (id: string): string => `set:${id}`;

const themeNames = (): Record<ColorThemeId, string> => ({
    standard: t('ui.colorThemes.standard'),
    illuminated: t('ui.colorThemes.illuminated'),
    jazzAge: t('ui.colorThemes.jazzAge'),
    printShop: t('ui.colorThemes.printShop'),
    wildflower: t('ui.colorThemes.wildflower'),
});

/**
 * The Theme menu above the stage or ring colors: the themes that ship, then the author's own sets. `read` gives the
 * colors in use; `apply` puts a set on the timeline, shows it in the fields below and saves settings.
 *
 * Colors the author chose by hand are never lost to a pick: they are kept as a set of their own first.
 *
 * Returns the step that brings the menu up to date after a color below it changes.
 */
export function renderColorThemeRow(
    container: HTMLElement,
    plugin: RadialTimelinePlugin,
    kind: ColorSetKind,
    read: () => readonly string[],
    apply: (colors: readonly string[]) => Promise<void>
): () => void {
    const row = new Settings(container)
        .setName(t('ui.colorThemes.name'))
        .setDesc(t(kind === 'stages' ? 'ui.colorThemes.stagesDesc' : 'ui.colorThemes.ringsDesc'));
    let menu: DropdownComponent | undefined;
    const buttons: Partial<Record<'save' | 'rename' | 'remove', ExtraButtonComponent>> = {};
    let picked: string | undefined;
    const worn = () => wornColors(plugin.settings, kind, read(), picked);
    /** Another computer's settings can arrive while a question is open. A yes counts only for the set it was asked about. */
    const unchanged = (was: ColorSet, is: ColorSet | undefined): boolean => {
        if (is && is.id === was.id && is.name === was.name && sameColors(is.colors, was.colors)) return true;
        new Notice(t('ui.colorThemes.changedNotice'));
        update();
        return false;
    };

    const update = (): void => {
        const now = worn();
        if (menu) {
            menu.selectEl.empty();
            for (const id of COLOR_THEME_IDS) menu.addOption(themeOption(id), themeNames()[id]);
            for (const set of savedColorSets(plugin.settings, kind)) menu.addOption(setOption(set.id), `★ ${set.name}`);
            if (!now) menu.addOption(CUSTOM, t('ui.colorThemes.custom'));
            menu.setValue(!now ? CUSTOM : 'theme' in now ? themeOption(now.theme) : setOption(now.set.id));
        }
        const writable = colorSetsWritable(plugin.settings);
        const isSet = !!now && 'set' in now;
        buttons.save?.extraSettingsEl.toggleClass('ert-settings-hidden', !writable || !!now);
        buttons.rename?.extraSettingsEl.toggleClass('ert-settings-hidden', !writable || !isSet);
        buttons.remove?.extraSettingsEl.toggleClass('ert-settings-hidden', !writable || !isSet);
    };

    const pick = async (option: string): Promise<void> => {
        const set = savedColorSets(plugin.settings, kind).find(saved => setOption(saved.id) === option);
        const colors = set?.colors ?? COLOR_THEME_IDS.filter(id => themeOption(id) === option).map(id => COLOR_THEMES[id][kind])[0];
        if (!colors) return update();
        if (!worn()) {
            if (!colorSetsWritable(plugin.settings)) {
                new Notice(t('ui.colorThemes.newerNotice'));
                return update();
            }
            const kept = saveColorSet(plugin.settings, kind, freeColorSetName(plugin.settings, kind, t('ui.colorThemes.keptName')), read());
            new Notice(t('ui.colorThemes.keptNotice', { name: kept.name }));
        }
        picked = set?.id;
        await apply(colors);
        update();
    };

    const save = (): void => {
        const colors = [...read()];
        new NamePromptModal(plugin.app, {
            title: t('ui.colorThemes.saveTitle'),
            initialValue: freeColorSetName(plugin.settings, kind, t('ui.colorThemes.keptName')),
            actionLabel: t('ui.colorThemes.saveAction'),
            emptyNotice: t('ui.colorThemes.emptyName'),
            onSubmit: async (name) => {
                const existing = colorSetNamed(plugin.settings, kind, name);
                if (existing) {
                    const confirmed = await confirmWithErtModal(plugin.app, {
                        title: t('ui.colorThemes.replaceTitle', { name: existing.name }),
                        message: t('ui.colorThemes.replaceMessage'),
                        confirmText: t('ui.colorThemes.replaceAction'),
                        cancelText: t('common.cancel'),
                    });
                    if (!confirmed || !unchanged(existing, colorSetNamed(plugin.settings, kind, name))) return false;
                }
                picked = saveColorSet(plugin.settings, kind, name, colors).id;
                await plugin.saveSettings();
                update();
            },
        }).open();
    };

    const rename = (): void => {
        const now = worn();
        if (!now || !('set' in now)) return;
        const { id, name: old } = now.set;
        new NamePromptModal(plugin.app, {
            title: t('ui.colorThemes.renameTitle'),
            initialValue: old,
            actionLabel: t('ui.colorThemes.renameAction'),
            emptyNotice: t('ui.colorThemes.emptyName'),
            onSubmit: async (name) => {
                const taken = colorSetNamed(plugin.settings, kind, name);
                if (taken && taken.id !== id) {
                    new Notice(t('ui.colorThemes.nameTaken', { name: taken.name }));
                    return false;
                }
                renameColorSet(plugin.settings, kind, id, name);
                await plugin.saveSettings();
                update();
            },
        }).open();
    };

    const remove = async (): Promise<void> => {
        const now = worn();
        if (!now || !('set' in now)) return;
        const { id, name } = now.set;
        const confirmed = await confirmWithErtModal(plugin.app, {
            title: t('ui.colorThemes.removeTitle', { name }),
            message: t(kind === 'stages' ? 'ui.colorThemes.removeStagesMessage' : 'ui.colorThemes.removeRingsMessage'),
            confirmText: t('ui.colorThemes.removeAction'),
            cancelText: t('common.cancel'),
        });
        if (!confirmed) return;
        const still = worn();
        if (!unchanged(now.set, still && 'set' in still ? still.set : undefined)) return;
        removeColorSet(plugin.settings, kind, id);
        await apply(COLOR_THEMES.standard[kind]);
        update();
    };

    row.addDropdown(dropdown => {
        menu = dropdown;
        dropdown.onChange(option => { void pick(option); });
    });
    row.addExtraButton(button => {
        buttons.save = button;
        withTooltip(button.setIcon('save'), t('ui.colorThemes.saveTooltip')).onClick(save);
    });
    row.addExtraButton(button => {
        buttons.rename = button;
        withTooltip(button.setIcon('pencil'), t('ui.colorThemes.renameTooltip')).onClick(rename);
    });
    row.addExtraButton(button => {
        buttons.remove = button;
        withTooltip(button.setIcon('trash-2'), t('ui.colorThemes.removeTooltip')).onClick(() => { void remove(); });
    });
    update();
    return update;
}
