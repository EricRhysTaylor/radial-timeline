import { Component, Notice, Setting as Settings } from 'obsidian';
import type { App } from 'obsidian';
import type RadialTimelinePlugin from '../../main';
import type { AiSettingsV1 } from '../../ai/types';
import { validateProviderKeyQuick, type CloudProviderId } from '../../ai/credentials/keyValidation';
import {
    getCredentialSecretId,
    getDefaultCredentialSecretId,
    setCredentialSecretId
} from '../../ai/credentials/credentials';
import { looksLikeRawApiKey } from '../../ai/credentials/rawKeyShape';
import { preferredSecretName, readSecretEntry, setSecret } from '../../ai/credentials/secretStorage';
import { t } from '../../i18n';

export type ProviderKeyUiState = 'ready' | 'not_configured' | 'rejected' | 'network_blocked' | 'checking';
interface CredentialPanelOptions {
    section: HTMLElement;
    provider: CloudProviderId;
    providerName: string;
    keyPlaceholder: string;
    docsUrl: string;
    app: App;
    plugin: RadialTimelinePlugin;
    parentScope: Component;
    secretStorageAvailable: boolean;
    ensureCanonicalAiSettings: () => AiSettingsV1;
    persistCanonical: () => Promise<void>;
    onStateChange: (state: ProviderKeyUiState) => void;
    onInput: (input: HTMLInputElement) => void;
}

export function renderAiCredentialPanel(options: CredentialPanelOptions): { refresh: () => Promise<void> } {
    const { app, plugin, secretStorageAvailable, ensureCanonicalAiSettings, persistCanonical } = options;
    const scope = options.parentScope.addChild(new Component());
    const statusScope = scope.addChild(new Component());
    let disposed = false;
    scope.register(() => { disposed = true; if (secureKeyInput) secureKeyInput.value = ''; });
    const configureSensitiveInput = (inputEl: HTMLInputElement): void => {
        inputEl.type = 'password';
        inputEl.autocomplete = 'new-password';
        inputEl.spellcheck = false;
    };
    // Descriptions are composed straight into Setting.descEl. A
    // DocumentFragment handed to setDesc() rendered as the literal text
    // "[object DocumentFragment]" in the live plugin, so no fragment is
    // built here at all.
    const firstSecretSentence = t('ui.aiCredentialPanel.secretNameDesc', { provider: options.providerName }).trim();
    const secondSecretSentence = t('ui.aiCredentialPanel.secretSharedNote').trim();
    const secretSentenceSep = /[。！？]$/u.test(firstSecretSentence) ? '' : ' ';
    const secretIdSetting = new Settings(options.section)
        .setName(t('ui.aiCredentialPanel.secretNameName', { provider: options.providerName }))
        .setDesc(`${firstSecretSentence}${secretSentenceSep}${secondSecretSentence}`);
    const keyStatusSetting = new Settings(options.section)
        .setName(t('ui.aiCredentialPanel.keyStatusName', { provider: options.providerName }));
    keyStatusSetting.settingEl.addClass('ert-ai-provider-key-status-row');

    let providerState: ProviderKeyUiState = 'checking';
    let providerStateDetail = '';
    let replaceRequested = false;
    let revealSecretName = false;
    let storedName: { configured: string; id: string } | undefined;
    const displayName = (id: string): string => storedName?.configured === id
        ? storedName.id : preferredSecretName(app, id);
    let nameInput: HTMLInputElement;
    let secureKeySetting: Settings | null = null;
    let secureKeyInput: HTMLInputElement | null = null;
    const setSettingRowVisible = (setting: Settings, visible: boolean): void => {
        if (visible) {
            setting.settingEl.removeAttribute('hidden');
        } else {
            setting.settingEl.setAttribute('hidden', '');
        }
        setting.settingEl.toggleClass('ert-settings-hidden', !visible);
        setting.settingEl.toggleClass('ert-settings-visible', visible);
    };

    const setProviderState = (next: ProviderKeyUiState): void => {
        if (disposed) return;
        statusScope.unload();
        statusScope.load();
        providerState = next;
        const ai = ensureCanonicalAiSettings();
        const secretId = getCredentialSecretId(ai, options.provider).trim();
        const shownName = displayName(secretId);
        const vars = { provider: options.providerName, secret: shownName };
        if (next !== 'network_blocked') providerStateDetail = '';

        const descEl = keyStatusSetting.descEl;
        descEl.empty();
        keyStatusSetting.controlEl.empty();
        // One plain row: the state in the description, its buttons on the right.
        const body = descEl.createDiv({ cls: `ert-ai-provider-key-state is-${next}` });
        // The headline answers the two questions an author actually has:
        // is a key stored in Obsidian secret storage, and does the
        // provider accept it. Every state names the storage and the name.
        const headline = !secretStorageAvailable
            ? t('settings.ai.credential.statusNoSecretStorage', vars)
            : !secretId
                ? t('settings.ai.credential.statusNoSecretName', vars)
                : next === 'ready'
                    ? t('settings.ai.credential.statusReady', vars)
                    : next === 'rejected'
                        ? t('settings.ai.credential.statusRejected', vars)
                        : next === 'network_blocked'
                            ? t('settings.ai.credential.statusNetworkBlocked', vars)
                            : next === 'checking'
                                ? t('settings.ai.credential.statusChecking', vars)
                                : t('settings.ai.credential.statusNotConfigured', vars);
        // "Ready ✓ — a key is stored…": the word before the dash takes the
        // state's colour, the rest reads as the row's description.
        const textEl = body.createSpan({ cls: 'ert-ai-provider-key-state__text' });
        const dash = headline.indexOf(' \u2014 ');
        if (dash > 0) {
            textEl.createSpan({ cls: 'ert-ai-provider-key-state__word', text: headline.slice(0, dash) });
            textEl.appendText(headline.slice(dash));
        } else {
            textEl.appendText(headline);
        }

        let helperText = '';
        if (secretStorageAvailable && secretId) {
            if (next === 'not_configured') {
                helperText = t('settings.ai.credential.helperNotConfigured', vars);
            } else if (next === 'rejected') {
                helperText = t('settings.ai.credential.helperRejected', vars);
            } else if (next === 'network_blocked') {
                helperText = providerStateDetail || t('settings.ai.credential.helperNetworkBlocked', vars);
            } else if (next === 'checking') {
                helperText = t('settings.ai.credential.helperChecking', vars);
            }
        }
        if (helperText) {
            body.createSpan({ cls: 'ert-ai-provider-key-state__helper', text: helperText });
        }

        if (secretStorageAvailable) {
            const actions = keyStatusSetting.controlEl;

            if (next === 'ready' || next === 'network_blocked') {
                const replaceBtn = actions.createEl('button', {
                    cls: 'ert-ai-provider-key-action',
                    text: t('settings.ai.credential.replaceKeyButton'),
                    attr: { type: 'button' }
                });
                statusScope.registerDomEvent(replaceBtn, 'click', () => {
                    replaceRequested = true;
                    setProviderState(providerState);
                    secureKeyInput?.focus();
                });
            }

            if (secretId && next !== 'checking') {
                const copyBtn = actions.createEl('button', {
                    cls: 'ert-ai-provider-key-action',
                    text: t('settings.ai.credential.copyKeyNameButton'),
                    attr: { type: 'button' }
                });
                statusScope.registerDomEvent(copyBtn, 'click', () => {
                    revealSecretName = true;
                    setProviderState(providerState);
                    secretIdSetting.settingEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                    void navigator.clipboard.writeText(shownName)
                        .then(() => new Notice(t('settings.ai.credential.keyNameCopiedNotice')))
                        .catch(() => new Notice(t('settings.ai.credential.keyNameCopyFailNotice')));
                });
            }
        }

        // Keep first-time setup to one API key box when the default secret
        // name is still set. Reveal the secret-name row when the author asked
        // for it, when storage or the name is missing, or when a custom name
        // has no key stored under it (so a mistyped name can be fixed).
        const defaultSecretId = getDefaultCredentialSecretId(options.provider);
        const hasCustomSecretId = Boolean(secretId) && secretId !== defaultSecretId;
        const needsSecretNameFix = !secretStorageAvailable || !secretId || (next === 'not_configured' && hasCustomSecretId);
        const showSecretIdRow = needsSecretNameFix || revealSecretName;
        setSettingRowVisible(secretIdSetting, showSecretIdRow);

        if (secureKeySetting) {
            const shouldShowInput = Boolean(secretId)
                && (replaceRequested || next === 'not_configured' || next === 'rejected');
            setSettingRowVisible(secureKeySetting, shouldShowInput);
            if (!shouldShowInput && secureKeyInput) secureKeyInput.value = '';
        }
        options.onStateChange(next);

    };

    let revision = 0;
    let checkedAt = 0;
    let failedSaveRevision = -1;
    let inFlight: Promise<void> | null = null;
    // Serialize writes so an older save cannot finish after its replacement.
    let writes: Promise<void> = Promise.resolve();
    const invalidate = (): void => { revision++; checkedAt = 0; inFlight = null; };
    const refresh = async (): Promise<void> => {
        if (disposed) return;
        // The key check lists the provider's models: a network call. While
        // AI is off the panel is hidden and asks nothing; turning AI on
        // refreshes every panel.
        if (plugin.settings.enableAiSceneAnalysis !== true) return;
        if (inFlight) return inFlight;
        if (checkedAt && Date.now() - checkedAt < 10_000) return;
        const currentRevision = revision;
        const secretId = getCredentialSecretId(ensureCanonicalAiSettings(), options.provider).trim();
        const isCurrent = (): boolean => !disposed && currentRevision === revision
            && secretId === getCredentialSecretId(ensureCanonicalAiSettings(), options.provider).trim();
        const check = async (): Promise<void> => {
            await writes;
            if (!isCurrent()) return;
            setProviderState('checking');
            const entry = secretStorageAvailable && secretId ? await readSecretEntry(app, secretId) : null;
            if (!isCurrent()) return;
            const previous = displayName(secretId);
            storedName = entry ? { configured: secretId, id: entry.id } : undefined;
            if (nameInput.value === previous) nameInput.value = displayName(secretId);
            const key = entry?.value;
            if (!key || key.length < 8) {
                replaceRequested = false;
                revealSecretName = false;
                setProviderState('not_configured');
                return;
            }
            const validation = await validateProviderKeyQuick(options.provider, key);
            if (!isCurrent()) return;
            providerStateDetail = validation.detail;
            if (validation.state === 'ready' && failedSaveRevision !== currentRevision) {
                replaceRequested = false;
                revealSecretName = false;
            }
            setProviderState(validation.state);
        };
        inFlight = check().finally(() => {
            if (isCurrent()) { inFlight = null; checkedAt = Date.now(); }
        });
        return inFlight;
    };
    secretIdSetting.addText(text => {
        const aiSettings = ensureCanonicalAiSettings();
        nameInput = text.inputEl;
        text.inputEl.addClass('ert-input--full');
        text
            .setPlaceholder(`${options.provider}-main`)
            .setValue(displayName(getCredentialSecretId(aiSettings, options.provider)));
        scope.registerDomEvent(text.inputEl, 'keydown', (event: KeyboardEvent) => {
            if (event.key === 'Enter') {
                event.preventDefault();
                text.inputEl.blur();
            }
        });
        scope.registerDomEvent(text.inputEl, 'blur', () => {
            void (async () => {
                const ai = ensureCanonicalAiSettings();
                const prevId = getCredentialSecretId(ai, options.provider);
                const nextId = text.getValue().trim();
                if (nextId && (nextId === prevId || nextId === displayName(prevId))) {
                    text.setValue(displayName(prevId));
                    return;
                }
                if (looksLikeRawApiKey(nextId)) {
                    text.setValue(displayName(prevId));
                    if (!secretStorageAvailable) {
                        new Notice(t('ui.aiCredentialPanel.requiresSecretStorage', { provider: options.providerName }));
                        return;
                    }
                    replaceRequested = true;
                    setProviderState(providerState);
                    new Notice(t('ui.aiCredentialPanel.secretNameLooksLikeApiKeyNotice', { provider: options.providerName }));
                    secureKeyInput?.focus();
                    return;
                }
                invalidate();
                setCredentialSecretId(ai, options.provider, nextId);
                await persistCanonical();
                text.setValue(displayName(getCredentialSecretId(ensureCanonicalAiSettings(), options.provider)));
                await refresh();
            })().catch(() => { if (!disposed) new Notice(t('ui.aiCredentialPanel.saveSecretNameFailedNotice', { provider: options.providerName })); });
        });
    });
    secretIdSetting.settingEl.addClass('ert-setting-full-width-input');
    if (secretStorageAvailable) {
        setSettingRowVisible(secretIdSetting, false);
    }

    if (secretStorageAvailable) {
        secureKeySetting = new Settings(options.section)
            .setName(t('ui.aiCredentialPanel.apiKeyName', { provider: options.providerName }));
        secureKeySetting.descEl.createSpan({ text: `${t('ui.aiCredentialPanel.apiKeyDesc')} ` });
        secureKeySetting.descEl.createEl('a', {
            text: t('ui.aiCredentialPanel.getKeyLink'),
            href: options.docsUrl,
            attr: { target: '_blank', rel: 'noopener' }
        });
        secureKeySetting.addText(text => {
            text.inputEl.addClass('ert-input--full');
            configureSensitiveInput(text.inputEl);
            text.setPlaceholder(options.keyPlaceholder);
            secureKeyInput = text.inputEl;
            options.onInput(text.inputEl);

            scope.registerDomEvent(text.inputEl, 'keydown', (event: KeyboardEvent) => {
                if (event.key === 'Enter') {
                    event.preventDefault();
                    text.inputEl.blur();
                }
            });

            scope.registerDomEvent(text.inputEl, 'blur', () => {
                const value = text.getValue().trim();
                if (!value) return;
                const secretId = getCredentialSecretId(ensureCanonicalAiSettings(), options.provider);
                if (!secretId) {
                    new Notice(t('ui.aiCredentialPanel.setKeyNameFirstNotice', { provider: options.providerName }));
                    return;
                }
                invalidate();
                const saveRevision = revision;
                text.setValue('');
                setProviderState('checking');
                writes = writes.then(async () => {
                    const stored = await setSecret(app, secretId, value);
                    if (!stored) {
                        if (!disposed && saveRevision === revision) {
                            failedSaveRevision = saveRevision;
                            text.setValue(value);
                            replaceRequested = true;
                            new Notice(t('ui.aiCredentialPanel.saveKeyFailedNotice', { provider: options.providerName }));
                        }
                        return;
                    }
                    // Presence belongs to the plugin even if this pane closed during the save.
                    await plugin.refreshCredentialPresence();
                }).catch(() => {
                    if (!disposed) new Notice(t('ui.aiCredentialPanel.refreshStatusFailedNotice', { provider: options.providerName }));
                });
                void refresh();
            });
        });
        secureKeySetting.settingEl.addClass('ert-setting-full-width-input');
        setSettingRowVisible(secureKeySetting, false);
    }

    // Visual order: status first, masked API key input second, optional secret name last.
    options.section.appendChild(keyStatusSetting.settingEl);
    if (secureKeySetting) {
        options.section.appendChild(secureKeySetting.settingEl);
    }
    options.section.appendChild(secretIdSetting.settingEl);

    setProviderState(secretStorageAvailable ? providerState : 'not_configured');

    void refresh();

    if (!secretStorageAvailable) {
        options.section.createDiv({
            cls: 'ert-field-note',
            text: t('ui.aiCredentialPanel.requiresSecretStorage', { provider: options.providerName })
        });
    }
    return { refresh };
}
