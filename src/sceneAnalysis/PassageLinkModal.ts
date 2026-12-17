import { ButtonComponent, DropdownComponent, setIcon, type TFile } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { t } from '../i18n';
import { ErtModal } from '../ui/ErtModal';
import { setAccessibleLabel, setTooltip } from '../utils/domTooltip';
import { getActiveBookTitle } from '../utils/books';
import { locatePassages, locatingPassages } from './locatePassages';
import { passagePicker } from './passagePicker';
import type { PassageChoice } from './passageModels';
import type { SavedPassages } from './PulsePassageStore';

export function mountPassageLookup(heading: HTMLElement, plugin: RadialTimelinePlugin, file: TFile,
    saved: SavedPassages, linked: boolean, pinned: () => boolean) {
    if (!saved.findings.length) return;
    const control = heading.createEl('button', { type: 'button', cls: 'clickable-icon ert-pulse-lookup' });
    setIcon(control, 'text-search');
    control.appendText(t(linked ? 'ui.sceneDetails.refreshLinks' : 'ui.sceneDetails.locate'));
    setTooltip(control, t('ui.sceneDetails.locatePurpose'));
    control.onclick = () => {
        if (pinned() && control.isConnected && !locatingPassages(file)) {
            new PassageLinkModal(plugin, { saved, pinned }).open();
        }
    };
}

export function linkingScope(entries: SavedPassages[], refresh: boolean) {
    const jobs: SavedPassages[] = [];
    let count = 0;
    for (const saved of entries) {
        const findings = saved.findings.filter(f => refresh || !saved.record.links[f.key]?.length);
        if (!findings.length) continue;
        jobs.push({ ...saved, findings });
        count += findings.length;
    }
    return { jobs, count };
}

type Single = { saved: SavedPassages; pinned: () => boolean };

/** The only writable output is passage metadata. No analysis command is invoked. */
export class PassageLinkModal extends ErtModal {
    private closed = false;
    private running = false;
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
            if (!this.running) this.close();
            else {
                this.stopped = true;
                cancel.setDisabled(true).setButtonText(t('sceneAnalysis.links.stopping'));
            }
        });
        const scan = this.single ? Promise.resolve({ saved: [this.single.saved], skipped: 0 })
            : this.plugin.pulsePassages.scanBook(this.current);
        void scan.then(({ saved, skipped }) => {
            if (!this.current()) { state.setText(t('ui.sceneDetails.locateChanged')); return; }
            if (!saved.length) {
                state.setText(t('sceneAnalysis.links.empty', { skipped }));
                cancel.setButtonText(t('sceneAnalysis.links.close'));
                return;
            }
            this.options(body, state, controls, cancel, saved, skipped);
        }).catch(() => state.setText(t('ui.sceneDetails.locateUnavailable')));
    }

    private options(body: HTMLElement, state: HTMLElement, controls: HTMLElement, cancel: ButtonComponent,
        entries: SavedPassages[], skipped: number) {
        const plugin = this.plugin;
        const models = [...new Set(entries.map(e => e.analysisModel || t('sceneAnalysis.links.unknown')))];
        const list = body.createEl('ul', { cls: 'ert-passage-scenes' });
        const row = (label: string, symbol: string) => {
            const li = list.createEl('li');
            const caption = li.createSpan({ cls: 'ert-passage-field' });
            setIcon(caption.createSpan(), symbol);
            caption.createSpan({ text: label });
            return li;
        };
        const analysis = row(t('sceneAnalysis.links.analysis'), 'lock');
        const authors = models.length <= 3 ? models.join(' · ') : t('sceneAnalysis.links.mixed', { count: models.length });
        const source = analysis.createSpan({ text: authors, cls: 'ert-passage-source' });
        if (models.length > 3) setTooltip(source, models.join('\n'));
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
        body.createEl('p', { text: t('sceneAnalysis.links.unchanged') });
        const details = body.createDiv({ cls: 'ert-passage-disclosure' });
        if (this.single) {
            const scenes = Object.values(this.single.saved.files).map(file => file.basename).join(' · ');
            details.createDiv({ text: t('sceneAnalysis.links.sources', { scenes }) });
        } else {
            details.createDiv({ text: t('sceneAnalysis.links.folder', { path: plugin.settings.sourcePath }) });
        }
        if (entries.some(e => !e.record.sources.previous && !e.record.sources.next)) {
            details.createDiv({ text: t('sceneAnalysis.links.legacy') });
        }
        if (skipped) details.createDiv({ text: t('sceneAnalysis.links.skipped', { count: skipped }) });
        const disclosure = body.createEl('p', { cls: 'ert-passage-disclosure' });
        let choice: PassageChoice = 'script';
        let local = false;
        const start = new ButtonComponent(controls).setCta().setButtonText(t('sceneAnalysis.links.start'));
        const refresh = () => {
            const { jobs, count } = selection();
            state.setText(count ? t('sceneAnalysis.links.count', { scenes: jobs.length, findings: count })
                : t('sceneAnalysis.links.complete'));
            start.setDisabled(!count);
            disclosure.setText(choice === 'script' ? t('sceneAnalysis.links.offline')
                : t(local ? 'sceneAnalysis.links.local' : 'sceneAnalysis.links.cloud', { count: jobs.length }));
        };
        const picker = passagePicker(method, plugin, () => !this.running && this.current(), (model, isLocal) => {
            choice = model;
            local = isLocal;
            refresh();
        });
        setAccessibleLabel(picker.select, t('sceneAnalysis.links.method'));
        picker.apply();
        filter.onChange(refresh);
        if (plugin.settings.enableAiSceneAnalysis) {
            const audit = body.createDiv({ cls: 'ert-passage-audit' });
            const status = audit.createDiv({ cls: 'ert-passage-disclosure', attr: { role: 'status' } });
            const check = new ButtonComponent(audit).setButtonText(t('sceneAnalysis.links.check'));
            setTooltip(check.buttonEl, t('sceneAnalysis.links.checkHelp'));
            const keys = async (verify: boolean) => {
                check.setDisabled(true);
                status.setText(t('sceneAnalysis.links.checking'));
                if (verify) { start.setDisabled(true); picker.select.disabled = true; filter.setDisabled(true); }
                const results = await picker.load(verify);
                if (!results) return;
                const summary = results.providers.filter(r => r.state !== 'missing')
                    .map(r => r.name + ' · ' + t(`sceneAnalysis.links.keys.${r.state}`));
                status.setText(summary.join('   /   ') || t('sceneAnalysis.links.noKeys'));
                if (results.unavailable) status.createDiv({ text: t('sceneAnalysis.links.unavailable') });
                check.setDisabled(false);
                picker.select.disabled = false;
                filter.setDisabled(false);
                refresh();
            };
            check.onClick(() => { void keys(true); });
            void keys(false);
        }
        const config = JSON.stringify(plugin.settings.aiSettings);
        start.onClick(() => {
            if (this.running || !selection().count) return;
            if (!this.current() || (choice !== 'script' && config !== JSON.stringify(plugin.settings.aiSettings))) {
                state.setText(t('ui.sceneDetails.locateChanged'));
                start.setDisabled(true);
                return;
            }
            const methodLabel = picker.select.selectedOptions[0].text;
            const { jobs } = selection();
            this.running = true;
            start.buttonEl.remove();
            cancel.setButtonText(t('ui.sceneDetails.stopLookup'));
            body.empty();
            body.createEl('strong', { text: methodLabel });
            void this.process(body, jobs, choice, cancel, config);
        });
    }

    private async process(body: HTMLElement, jobs: SavedPassages[], choice: PassageChoice,
        cancel: ButtonComponent, config: string) {
        const progress = body.createEl('progress', { attr: { max: String(jobs.length), value: '0' } });
        const status = body.createDiv({ attr: { role: 'status' } });
        const valid = () => this.current() && (choice === 'script' ||
            (this.plugin.settings.enableAiSceneAnalysis && config === JSON.stringify(this.plugin.settings.aiSettings)));
        let count = 0, failed = 0, fallback = 0, done = 0;
        try {
            for (const saved of jobs) {
                if (!valid()) break;
                status.setText(t('sceneAnalysis.links.working', { index: done + 1, total: jobs.length, scene: saved.files.current!.basename }));
                const result = await locatePassages(this.plugin, saved, choice, valid).catch(() => undefined);
                if (!valid() && !result) break;
                if (!result) failed++;
                else {
                    count += result.count;
                    if (result.fallback) fallback++;
                }
                progress.value = ++done;
            }
        } finally {
            this.running = false;
            if (count) for (const view of this.plugin.getTimelineViews()) view.sceneDetails.refresh();
            if (!this.closed) {
                status.setText(t(done === jobs.length ? 'sceneAnalysis.links.done' : 'sceneAnalysis.links.stopped',
                    { done, total: jobs.length, count }));
                if (fallback) body.createDiv({ text: t('sceneAnalysis.links.fallback', { count: fallback }) });
                if (failed) body.createDiv({ text: t('sceneAnalysis.links.skipped', { count: failed }) });
                body.createDiv({ cls: 'ert-passage-disclosure', text: t('sceneAnalysis.links.unchanged') });
                cancel.setDisabled(false).setButtonText(t('sceneAnalysis.links.close'));
            }
        }
    }

    onClose() { this.closed = true; }
}
