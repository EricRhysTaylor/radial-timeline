import { CANONICAL_PROVIDER_LABELS } from '../ai/runtime/runtimeSelection';
import { previewRun, sceneCalls, renderRunLine } from '../ai/cost/runPreview';
import { ButtonComponent, DropdownComponent, setIcon, type TFile } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { describeBatchStop } from '../ai/runtime/batchGuard';
import { t, tCount } from '../i18n';
import { ErtModal } from '../ui/ErtModal';
import { setAccessibleLabel, setTooltip } from '../utils/domTooltip';
import { getActiveBookTitle } from '../utils/books';
import { locatePassages, locatingPassages, watchPassageLookup } from './locatePassages';
import { passagePicker } from './passagePicker';
import { PassageBatch, pulsePermission, reservePulseRun } from './pulseRunGuard';
import type { PassageChoice } from './passageModels';
import { activeLinks, type SavedPassages } from './PulsePassageStore';
import type { PulseLines } from './types';

export function mountPassageLookup(heading: HTMLElement, plugin: RadialTimelinePlugin, file: TFile,
    lines: PulseLines, saved: SavedPassages, linked: boolean, pinned: () => boolean) {
    if (!saved.findings.length) return;
    const control = heading.createEl('button', { type: 'button', cls: 'clickable-icon ert-pulse-lookup' });
    const icon = control.createSpan();
    const label = control.createSpan();
    control.onclick = () => {
        if (pinned() && control.isConnected && !locatingPassages(file)) {
            new PassageLinkModal(plugin, { saved, lines, pinned }).open();
        }
    };
    return watchPassageLookup(file, () => {
        const busy = locatingPassages(file);
        control.disabled = busy;
        control.setAttr('aria-busy', String(busy));
        setIcon(icon, busy ? 'loader-circle' : 'text-search');
        label.setText(t(busy ? 'ui.sceneDetails.locating' : linked ? 'ui.sceneDetails.refreshLinks' : 'ui.sceneDetails.locate'));
        setTooltip(control, busy ? '' : t('ui.sceneDetails.locatePurpose'));
    });
}

export function linkingScope(entries: SavedPassages[], refresh: boolean) {
    const jobs: SavedPassages[] = [];
    let count = 0;
    for (const saved of entries) {
        const findings = saved.findings.filter(f => refresh || !activeLinks(saved, f.key).length);
        if (!findings.length) continue;
        jobs.push({ ...saved, findings });
        count += findings.length;
    }
    return { jobs, count };
}

type Single = { saved: SavedPassages; lines?: PulseLines; pinned: () => boolean };

/** The only writable output is passage metadata. No analysis command is invoked. */
export class PassageLinkModal extends ErtModal {
    private closed = false;
    private stopLookup?: () => void;
    private stopped = false;
    private readonly current: () => boolean;
    private readonly plugin: RadialTimelinePlugin;
    private readonly single?: Single;

    constructor(plugin: RadialTimelinePlugin, single?: Single) {
        super(plugin.app);
        this.plugin = plugin;
        this.single = single;
        const { activeBookId, sourcePath, showFullTripletAnalysis } = plugin.settings;
        this.current = () => !this.closed && !this.stopped && (single?.pinned() ?? true) &&
            activeBookId === plugin.settings.activeBookId && sourcePath === plugin.settings.sourcePath &&
            showFullTripletAnalysis === plugin.settings.showFullTripletAnalysis;
    }

    onOpen() {
        this.applyShell({ size: 'md', zoned: true, shellClasses: ['ert-modal--pulse-passages'] });
        const header = this.mountHeader({ title: t('sceneAnalysis.links.title') });
        const icon = header.createSpan({ cls: 'ert-passage-quote', attr: { 'aria-hidden': 'true' } });
        setIcon(icon, 'quote');
        header.prepend(icon);
        const body = this.createBody('ert-passage-preview');
        const intro = body.createDiv();
        intro.createEl('strong', { text: this.single?.saved.files.current?.basename ?? getActiveBookTitle(this.plugin.settings) });
        const state = intro.createDiv({ cls: 'ert-passage-disclosure', text: t('sceneAnalysis.links.scanning'), attr: { role: 'status' } });
        const controls = this.mountActions();
        const cancel = new ButtonComponent(controls).setButtonText(t('ui.sceneDetails.cancelLookup')).onClick(() => {
            if (this.stopLookup) this.stopLookup();
            else this.close();
        });
        const scan = this.single
            ? (this.single.lines && this.single.saved.files.current
                ? this.plugin.pulsePassages.load(
                    this.single.saved.files.current,
                    this.single.lines,
                    this.plugin.settings.showFullTripletAnalysis ?? true
                ).then(entry => ({ saved: entry.findings.length ? [entry] : [], skipped: entry.findings.length ? 0 : 1 }))
                : Promise.resolve({ saved: [this.single.saved], skipped: 0 }))
            : this.plugin.pulsePassages.scanBook(this.current);
        void scan.then(({ saved, skipped }) => {
            if (!this.current()) { state.setText(t('ui.sceneDetails.locateChanged')); return; }
            if (!saved.length) {
                state.setText(t('sceneAnalysis.links.empty'));
                if (skipped) state.createDiv({ text: t('sceneAnalysis.links.skipped', { count: skipped }) });
                cancel.setButtonText(t('sceneAnalysis.links.close'));
                return;
            }
            this.options(body, state, controls, cancel, saved, skipped);
        }).catch(() => state.setText(t('ui.sceneDetails.locateUnavailable')));
    }

    private options(body: HTMLElement, state: HTMLElement, controls: HTMLElement, cancel: ButtonComponent,
        entries: SavedPassages[], skipped: number) {
        const plugin = this.plugin;
        const models = [...new Set(entries.map(e => e.analysisModel?.replace(/\s+API$/, '') || t('sceneAnalysis.links.unknown')))];
        const list = body.createEl('ul', { cls: 'ert-passage-scenes' });
        const row = (label: string, symbol: string) => {
            const li = list.createEl('li');
            const caption = li.createSpan({ cls: 'ert-passage-field' });
            setIcon(caption.createSpan(), symbol);
            caption.createSpan({ text: label });
            return li;
        };
        const analysis = row(t('sceneAnalysis.links.analysis'), 'lock');
        const mixed = models.length > 2;
        const source = analysis.createSpan({
            text: mixed ? t('sceneAnalysis.links.mixed') : models.join(' · '),
            cls: 'ert-passage-source'
        });
        if (mixed) setTooltip(source, models.join('\n'));
        const method = row(t('sceneAnalysis.links.method'), 'text-search');
        const scope = row(t('sceneAnalysis.links.scope'), 'list-filter');
        const filter = new DropdownComponent(scope)
            .addOption('missing', t('sceneAnalysis.links.missing'))
            .addOption('all', t('sceneAnalysis.links.all'));
        setAccessibleLabel(filter.selectEl, t('sceneAnalysis.links.scope'));
        const missing = linkingScope(entries, false);
        const all = linkingScope(entries, true);
        filter.setValue(this.single && !missing.count ? 'all' : 'missing');
        const selection = () => filter.getValue() === 'all' ? all : missing;
        if (skipped) body.createDiv({ cls: 'ert-passage-disclosure', text: t('sceneAnalysis.links.skipped', { count: skipped }) });
        const forecast = body.createDiv();
        const linking = method.createDiv({ cls: 'ert-passage-picker' });
        let choice: PassageChoice = 'script';
        let local = false;
        const start = new ButtonComponent(controls).setCta().setButtonText(t('sceneAnalysis.links.start'));
        const refresh = () => {
            const { jobs, count } = selection();
            const findings = tCount('finding', count);
            const summary = this.single ? findings : t('sceneAnalysis.links.count', { scenes: tCount('scene', jobs.length), findings });
            state.setText(count ? summary : t('sceneAnalysis.links.complete'));
            start.setDisabled(!count);
            forecast.empty();
            forecast.hidden = !count || choice === 'script';
            if (!forecast.hidden) {
                const sizes = jobs.map(job => Object.values(job.files).reduce((sum, file) =>
                    sum + (file.stat?.size ?? Number.NaN), JSON.stringify(job.findings).length));
                const preview = previewRun(plugin, 'PassageLookup', id => sceneCalls('PassageLookup', sizes, 0, id), choice);
                renderRunLine(forecast, preview, {
                    inPicker: true,
                    label: preview && !local
                        ? t('ui.runPreview.cloudLinks', { provider: CANONICAL_PROVIDER_LABELS[preview.provider] }) : undefined
                });
            }
        };
        let statusEl: HTMLElement | undefined;
        let syncingKeys = false;
        const picker = passagePicker(linking, plugin, () => !this.stopLookup && this.current(), (model, isLocal) => {
            choice = model;
            local = isLocal;
            if (!syncingKeys && statusEl && !statusEl.hidden && statusEl.textContent === t('sceneAnalysis.links.unavailable')) {
                statusEl.setText('');
                statusEl.hidden = true;
            }
            refresh();
        });
        setAccessibleLabel(picker.select, t('sceneAnalysis.links.method'));
        picker.apply();
        filter.onChange(refresh);
        if (plugin.settings.enableAiSceneAnalysis) {
            const status = body.createDiv({ cls: 'ert-passage-disclosure', attr: { role: 'status' } });
            statusEl = status;
            status.hidden = true;
            const check = linking.createEl('button', { type: 'button', cls: 'clickable-icon ert-passage-check' });
            setIcon(check, 'refresh-cw');
            setTooltip(check, t('sceneAnalysis.links.checkHelp'));
            const keys = async (verify: boolean) => {
                check.disabled = true;
                if (verify) {
                    status.hidden = false;
                    status.setText(t('sceneAnalysis.links.checking'));
                    start.setDisabled(true);
                    picker.select.disabled = true;
                    filter.setDisabled(true);
                }
                syncingKeys = true;
                let results: Awaited<ReturnType<typeof picker.load>>;
                try {
                    results = await picker.load(verify);
                } finally {
                    syncingKeys = false;
                }
                if (!results) {
                    if (!this.closed && !this.stopLookup && !this.current()) {
                        status.setText('');
                        status.hidden = true;
                        state.setText(t('ui.sceneDetails.locateChanged'));
                        check.disabled = true;
                        picker.select.disabled = true;
                        filter.setDisabled(true);
                        start.setDisabled(true);
                    }
                    return;
                }
                if (verify) {
                    const summary = results.providers.filter(r => r.state !== 'missing')
                        .map(r => r.name + ' · ' + t(`sceneAnalysis.links.keys.${r.state}`));
                    status.setText(summary.join('   /   ') || t('sceneAnalysis.links.noKeys'));
                    if (results.unavailable) status.createDiv({ text: t('sceneAnalysis.links.unavailable') });
                } else if (results.unavailable) {
                    status.hidden = false;
                    status.setText(t('sceneAnalysis.links.unavailable'));
                }
                check.disabled = false;
                picker.select.disabled = false;
                filter.setDisabled(false);
                refresh();
            };
            check.onclick = () => { void keys(true); };
            void keys(false);
        }
        const config = JSON.stringify(plugin.settings.aiSettings);
        const permission = pulsePermission(plugin);
        start.onClick(() => {
            if (this.stopLookup || !selection().count) return;
            if (!this.current() || (choice !== 'script' &&
                (permission.aborted || !plugin.settings.enableAiSceneAnalysis || config !== JSON.stringify(plugin.settings.aiSettings)))) {
                state.setText(t('ui.sceneDetails.locateChanged'));
                start.setDisabled(true);
                return;
            }
            const release = choice === 'script' ? undefined : reservePulseRun(plugin);
            if (choice !== 'script' && !release) {
                state.setText(t('sceneAnalysis.processingModal.alreadyRunning'));
                return;
            }
            const methodLabel = picker.select.selectedOptions[0]?.text ?? '';
            const { jobs } = selection();
            start.buttonEl.remove();
            // The modal covers the status bar. Keep the panel reachable after a quick lookup, too.
            if (choice !== 'script') {
                new ButtonComponent(controls).setButtonText(t('ui.aiActivity.title')).onClick(() => plugin.showAiActivity());
            }
            cancel.setButtonText(t('ui.sceneDetails.stopLookup'));
            body.empty();
            body.createEl('strong', { text: methodLabel });
            void this.process(body, jobs, choice, cancel, config, permission).finally(release);
        });
    }

    private async process(body: HTMLElement, jobs: SavedPassages[], choice: PassageChoice,
        cancel: ButtonComponent, config: string, permission: AbortSignal) {
        const progress = body.createEl('progress', { attr: { max: String(jobs.length), value: '0' } });
        const status = body.createDiv({ attr: { role: 'status' } });
        const valid = () => this.current() && (choice === 'script' ||
            (!permission.aborted && this.plugin.settings.enableAiSceneAnalysis && config === JSON.stringify(this.plugin.settings.aiSettings)));
        this.stopLookup = () => {
            if (this.stopped) return;
            this.stopped = true;
            job?.markStopping();
            if (!this.closed) cancel.setDisabled(true).setButtonText(t('sceneAnalysis.links.stopping'));
        };
        const job = choice === 'script' ? undefined : this.plugin.aiActivity.begin({
            name: t('ui.aiActivity.jobNames.pulseLinks'),
            features: ['PulseAnalysis'],
            total: jobs.length,
            stop: this.stopLookup
        });
        const batch = new PassageBatch(job?.id);
        let count = 0, failed = 0, fallback = 0, processed = 0, succeeded = 0;
        try {
            for (const saved of jobs) {
                if (!valid()) break;
                job?.setProgress(processed + 1);
                status.setText(t('sceneAnalysis.links.working', { index: processed + 1, total: jobs.length, scene: saved.files.current!.basename }));
                const result = await locatePassages(this.plugin, saved, choice, valid, batch).catch(() => undefined);
                if (!valid() && !result) break;
                if (!result) failed++;
                else {
                    succeeded++;
                    count += result.count;
                    if (result.fallback) fallback++;
                }
                progress.value = ++processed;
            }
        } finally {
            this.stopLookup = undefined;
            if (!valid()) job?.end('stopped');
            else if (batch.stopReason) job?.end('stoppedItself', describeBatchStop(batch.stopReason), batch.stopReason);
            else job?.end(processed === jobs.length && succeeded > 0 ? 'finished' : 'failed');
            // The links are saved; a view that fails to redraw must not leave the modal on Stopping.
            if (count) for (const view of this.plugin.getTimelineViews()) {
                try { view.sceneDetails.refresh(); }
                catch (error) { console.error('[Radial Timeline] Could not refresh scene details after linking passages', error); }
            }
            if (!this.closed) {
                if (processed === jobs.length && failed === jobs.length) {
                    status.setText(t('sceneAnalysis.links.skipped', { count: failed }));
                } else {
                    status.setText(t(processed === jobs.length ? 'sceneAnalysis.links.done' : 'sceneAnalysis.links.stopped',
                        { done: succeeded, total: jobs.length, links: tCount('passageLink', count) }));
                    if (fallback) body.createDiv({ text: t('sceneAnalysis.links.fallback', { scenes: tCount('scene', fallback) }) });
                    if (failed) body.createDiv({ text: t('sceneAnalysis.links.skipped', { count: failed }) });
                }
                cancel.setDisabled(false).setButtonText(t('sceneAnalysis.links.close'));
            }
        }
    }

    onClose() {
        this.closed = true;
        this.stopLookup?.();
    }
}
