import { Component, Setting as Settings, Notice } from 'obsidian';
import type RadialTimelinePlugin from '../../main';
import { t } from '../../i18n';
import { passageChoice, passageModels } from '../../sceneAnalysis/passageModels';
import { getSynopsisGenerationWordLimit } from '../../utils/synopsisLimits';

/** Configuration controls share the owning AI section lifetime. */
export function renderAiConfiguration(
    aiConfigBody: HTMLElement,
    plugin: RadialTimelinePlugin,
    scope: Component,
    options?: {
        pulseParent?: HTMLElement;
        summariesParent?: HTMLElement;
        onChange?: () => void;
    }
): { setOpenAiReady: (ready: boolean) => void } {
    const pulseHost = options?.pulseParent ?? aiConfigBody;
    const summariesHost = options?.summariesParent ?? aiConfigBody;
    const notifyChanged = (): void => { options?.onChange?.(); };
    // ── AI Configuration settings (moved from Core) ───────────────────────
    const aiConfigCreateRow = (
        parent: HTMLElement,
        options: {
            title: string;
            description: string;
            control: (setting: Settings) => void;
        }
    ): Settings => {
        const row = new Settings(parent)
            .setName(options.title)
            .setDesc(options.description);
        row.settingEl.addClass('ert-settingRow');
        options.control(row);
        return row;
    };
    const aiConfigCreateNumberInput = (
        setting: Settings,
        options: {
            value: number;
            min: number;
            max: number;
            step: number;
            invalidNotice: string;
            onSave: (value: number) => Promise<void> | void;
        }
    ): void => {
        setting.addText(text => {
            let savedValue = options.value;
            text.setValue(String(options.value));
            text.inputEl.type = 'number';
            text.inputEl.min = String(options.min);
            text.inputEl.max = String(options.max);
            text.inputEl.step = String(options.step);
            text.inputEl.addClass('ert-input--xs');

            scope.registerDomEvent(text.inputEl, 'keydown', (evt: KeyboardEvent) => {
                if (evt.key === 'Enter') {
                    evt.preventDefault();
                    text.inputEl.blur();
                }
            });

            const handleBlur = async () => {
                const parsed = parseInt(text.getValue().trim(), 10);
                if (!Number.isFinite(parsed) || parsed < options.min || parsed > options.max) {
                    new Notice(options.invalidNotice);
                    text.setValue(String(savedValue));
                    return;
                }
                await options.onSave(Math.round(parsed));
                savedValue = Math.round(parsed);
                text.setValue(String(Math.round(parsed)));
            };

            scope.registerDomEvent(text.inputEl, 'blur', () => { void handleBlur(); });
        });
    };

    // Flat rows, in the order an author meets them: Pulse, then the
    // Summary refresh defaults, then the Synopsis written beside it.
    aiConfigCreateRow(pulseHost, {
        title: t('settings.ai.config.pulseContextName'),
        description: t('settings.ai.config.pulseContextDesc'),
        control: (setting) => {
            setting.addToggle(toggle => toggle
                .setValue(plugin.settings.showFullTripletAnalysis ?? true)
                .onChange(async (value) => {
                    plugin.settings.showFullTripletAnalysis = value;
                    await plugin.saveSettings();
                    notifyChanged();
                }));
        }
    });

    const passageRow = aiConfigCreateRow(pulseHost, {
        title: t('settings.ai.config.passageDefaultName'),
        description: t('settings.ai.config.passageDefaultDesc'),
        control: setting => {
            setting.addDropdown(dropdown => {
                const initial = plugin.settings.pulsePassageDefault;
                dropdown.addOption('script', t('settings.ai.config.textOnly'))
                    .addOption('pulse', t('settings.ai.config.withPulse'));
                for (const model of passageModels) {
                    dropdown.addOption(model.choice, t('settings.ai.config.withModel', { model: model.name }));
                }
                dropdown.setValue(passageChoice(initial)).onChange(async value => {
                    plugin.settings.pulsePassageDefault = passageChoice(value);
                    await plugin.saveSettings();
                    notifyChanged();
                });
            });
        }
    });

    const numberRow = (field: {
        key: 'synopsisGenerationMaxWords' | 'synopsisTargetWords' | 'synopsisWeakThreshold';
        label: 'synopsisMaxWords' | 'targetSummary' | 'weakThreshold';
        value: number; min: number; max: number; step: number;
    }): void => {
        aiConfigCreateRow(summariesHost, {
            title: t(`settings.ai.config.${field.label}Name`),
            description: t(`settings.ai.config.${field.label}Desc`),
            control: setting => aiConfigCreateNumberInput(setting, {
                ...field,
                invalidNotice: t(`settings.ai.config.${field.label}Invalid`),
                onSave: async value => {
                    plugin.settings[field.key] = value;
                    await plugin.saveSettings();
                    notifyChanged();
                }
            })
        });
    };

    numberRow({ key: 'synopsisTargetWords', label: 'targetSummary',
        value: plugin.settings.synopsisTargetWords ?? 200, min: 75, max: 500, step: 25 });
    numberRow({ key: 'synopsisWeakThreshold', label: 'weakThreshold',
        value: plugin.settings.synopsisWeakThreshold ?? 75, min: 10, max: 300, step: 5 });

    aiConfigCreateRow(summariesHost, {
        title: t('settings.ai.config.alsoUpdateSynopsisName'),
        description: t('settings.ai.config.alsoUpdateSynopsisDesc'),
        control: (setting) => {
            setting.addToggle(toggle => toggle
                .setValue(plugin.settings.alsoUpdateSynopsis ?? false)
                .onChange(async (value) => {
                    plugin.settings.alsoUpdateSynopsis = value;
                    await plugin.saveSettings();
                    notifyChanged();
                }));
        }
    });
    numberRow({ key: 'synopsisGenerationMaxWords', label: 'synopsisMaxWords',
        value: getSynopsisGenerationWordLimit(plugin.settings), min: 10, max: 300, step: 5 });

    // Provider citations are off for every provider (they break strict-JSON
    // replies). Inquiry's Sources list shows a quote for each finding instead,
    // so this is a note, not a switch that cannot be turned on.
    pulseHost.createDiv({ cls: 'ert-ai-zone__note', text: t('settings.ai.config.sourcesNote') });

    return {
        setOpenAiReady(ready) {
            passageRow.setDesc(t(ready ? 'settings.ai.config.passageLunaDesc' : 'settings.ai.config.passageDefaultDesc'));
        }
    };
}
