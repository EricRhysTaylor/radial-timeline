import { Notice, parseYaml, requestUrl, TFile, TFolder } from 'obsidian';
import { strFromU8 } from 'fflate';
import type RadialTimelinePlugin from '../main';
import { t } from '../i18n';
import type { BonusVaultDef } from '../settings/bonusVaults';
import { confirmWithErtModal } from '../modals/ErtConfirmModal';
import { demoBookDefinitions, demoProjectFolder, prepareDemoImport } from './demoImportPlan';
import { readSampleVaultManifest, registerSampleBookProfiles, addSampleWorlds } from '../utils/sampleVault';
import { systemFolderPath } from '../utils/systemFolder';
import { INQUIRY_SIDECAR_PATH } from '../inquiry/InquiryArtifactStore';
import { parseSessionArtifact } from '../inquiry/sessionArtifact';
import { initializeSampleInquirySources } from '../inquiry/sampleInquirySources';
import { matchesBookTimetable, tableFileStem } from '../timetable/timetableFiles';

const importing = new WeakSet<RadialTimelinePlugin>();

async function ensureFolder(plugin: RadialTimelinePlugin, path: string): Promise<void> {
    let current = '';
    for (const segment of path.split('/')) {
        current = current ? `${current}/${segment}` : segment;
        const existing = plugin.app.vault.getAbstractFileByPath(current);
        if (existing && !(existing instanceof TFolder)) throw new Error(t('ui.importDemoVault.fileBlocksFolder', { path: current }));
        if (!existing) await plugin.app.vault.createFolder(current);
    }
}

/** A note's YAML header as a plain object, or undefined when it has none. */
function readYamlHeader(text: string): Record<string, unknown> | undefined {
    const header = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
    const value: unknown = header ? parseYaml(header[1]) : undefined;
    return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function assertIdle(plugin: RadialTimelinePlugin): void {
    if (plugin._inquiryRunInFlight) throw new Error(t('ui.importDemoVault.inquiryRunning'));
}

/** Wait only during an import/open, until Obsidian has read the Markdown files. */
async function awaitDemoIndex(plugin: RadialTimelinePlugin, paths: string[]): Promise<void> {
    const ready = () => paths.every(path => {
        const file = plugin.app.vault.getAbstractFileByPath(path);
        return file instanceof TFile && !!plugin.app.metadataCache.getFileCache(file);
    });
    const deadline = Date.now() + 15000;
    while (!ready()) {
        if (Date.now() >= deadline) throw new Error(t('ui.importDemoVault.indexingTimeout'));
        await new Promise(resolve => window.setTimeout(resolve, 100));
    }
}

async function openDemo(plugin: RadialTimelinePlugin, demo: BonusVaultDef): Promise<void> {
    assertIdle(plugin);
    const definitions = demoBookDefinitions(demo);
    const current = plugin.settings.books;
    const registration = registerSampleBookProfiles(current, definitions, definitions[0].sourceFolder);
    // Demo books must not silently become evidence in an author's existing saga.
    if (current.some(book => book.sourceFolder.trim() && !book.sourceFolder.startsWith('Demo Projects/'))) {
        const currentIds = new Set(current.map(book => book.id));
        for (const book of registration.books) if (!currentIds.has(book.id)) book.includeInSaga = false;
    }
    plugin.settings.books = registration.books;
    // The story's invented worlds, which its scenes name in their Time zone.
    addSampleWorlds(plugin.settings, demo.worlds);
    for (const definition of definitions) {
        const book = registration.books.find(entry => entry.sourceFolder === definition.sourceFolder);
        if (!book || plugin.settings.timetableFiles?.[book.id]) continue;
        const path = `${demoProjectFolder(demo)}/Radial Timeline/Timetables/${tableFileStem(definition.title)}.base`;
        const file = plugin.app.vault.getAbstractFileByPath(path);
        if (!(file instanceof TFile)) continue;
        const parsed: unknown = parseYaml(await plugin.app.vault.cachedRead(file));
        if (!matchesBookTimetable(parsed, definition.sourceFolder)) continue;
        plugin.settings.timetableFiles = { ...plugin.settings.timetableFiles, [book.id]: { path, folders: [definition.sourceFolder] } };
    }
    initializeSampleInquirySources(plugin.settings);
    await plugin.saveSettings();
    await plugin.setActiveBookId(registration.targetId);
    for (const view of plugin.getInquiryService().getInquiryViews()) await view.onDemoProjectsChanged();
    await plugin.getTimelineService().activateView();
}

/** One complete folder becomes visible at once; existing destinations are never replaced. */
export async function importDemoVault(
    plugin: RadialTimelinePlugin,
    demo: BonusVaultDef,
    report: (status: string) => void = () => undefined
): Promise<void> {
    if (importing.has(plugin)) throw new Error(t('ui.importDemoVault.anotherImport'));
    if (!demo.books?.length) throw new Error(t('ui.importDemoVault.notAvailable'));
    importing.add(plugin);
    let staging: TFolder | null = null;
    let installed = false;
    try {
        assertIdle(plugin);
        const destination = demoProjectFolder(demo);
        const existing = plugin.app.vault.getAbstractFileByPath(destination);
        if (existing) {
            const manifest = plugin.app.vault.getAbstractFileByPath(`${destination}/Sample Vault Config.md`);
            if (!(existing instanceof TFolder) || !(manifest instanceof TFile)) throw new Error(t('ui.importDemoVault.folderNotDemo', { folder: destination }));
            const header = readYamlHeader(await plugin.app.vault.read(manifest));
            const config = header ? readSampleVaultManifest(header) : null;
            const definitions = demoBookDefinitions(demo);
            if (config?.displayName !== demo.title || config.books?.length !== definitions.length
                || !definitions.every(book => config.books?.some(entry => entry.sourceFolder === book.sourceFolder))) {
                throw new Error(t('ui.importDemoVault.folderMismatch'));
            }
            const sessionFile = plugin.app.vault.getAbstractFileByPath(`${destination}/${INQUIRY_SIDECAR_PATH}`);
            const sessions = sessionFile instanceof TFile ? parseSessionArtifact(await plugin.app.vault.read(sessionFile)) : null;
            if (!sessions?.length || !definitions.every(book => sessions.some(session => session.activeBookId === book.sourceFolder))) {
                throw new Error(t('ui.importDemoVault.briefingsMissing'));
            }
            report(t('ui.importDemoVault.statusOpening'));
            const manuscript = plugin.app.vault.getMarkdownFiles().filter(file => definitions.some(book => file.path.startsWith(`${book.sourceFolder}/`)));
            await awaitDemoIndex(plugin, [manifest.path, ...manuscript.map(file => file.path)]);
            if (!manuscript.length) throw new Error(t('ui.importDemoVault.manuscriptMissing'));
            await openDemo(plugin, demo);
            return;
        }
        if (!demo.archive || demo.status !== 'available') throw new Error(t('ui.importDemoVault.notAvailable'));
        report(t('ui.importDemoVault.statusDownloading'));
        const response = await requestUrl({ url: demo.archive.url, method: 'GET' }).catch((error: unknown) => {
            const message = error instanceof Error ? error.message : String(error);
            if (/ERR_TIMED_OUT|timed?\s*out/i.test(message)) {
                throw new Error(t('ui.importDemoVault.downloadTimedOut'));
            }
            throw error;
        });
        if (response.status !== 200) throw new Error(t('ui.importDemoVault.downloadFailed'));
        const registered = registerSampleBookProfiles(plugin.settings.books, demoBookDefinitions(demo), demoBookDefinitions(demo)[0].sourceFolder);
        const bookNumbers = new Map(registered.books.map((book, index) => [book.sourceFolder, index + 1]));
        report(t('ui.importDemoVault.statusChecking'));
        const plan = await prepareDemoImport(new Uint8Array(response.arrayBuffer), demo, bookNumbers);
        const hasPlaces = Object.values(plan.sceneTimeMarks).some(marks => Object.values(marks).some(mark => mark.action === 'zone'));
        if (hasPlaces && !await confirmWithErtModal(plugin.app, {
            title: t('sceneTime.travel.demoTitle'),
            message: t('sceneTime.travel.demoMessage'),
            confirmText: t('sceneTime.travel.demoAccept'),
            cancelText: t('common.cancel'),
        })) throw new Error(t('sceneTime.travel.demoCancelled'));
        for (const file of plugin.app.vault.getMarkdownFiles()) {
            const fm: Record<string, unknown> | undefined = plugin.app.metadataCache.getFileCache(file)?.frontmatter
                ?? readYamlHeader(await plugin.app.vault.read(file));
            const id = fm?.ID;
            if (typeof id === 'string' && plan.ids.has(id)) throw new Error(t('ui.importDemoVault.manuscriptExists'));
        }
        assertIdle(plugin);
        report(t('ui.importDemoVault.statusAdding'));
        const stagingPath = systemFolderPath('Demo Imports', `${demo.id}-${crypto.randomUUID()}`);
        await ensureFolder(plugin, stagingPath);
        const stagingFolder = plugin.app.vault.getAbstractFileByPath(stagingPath);
        if (!(stagingFolder instanceof TFolder)) throw new Error(t('ui.importDemoVault.stagingFailed'));
        staging = stagingFolder;
        for (const [path, bytes] of plan.files) {
            const target = `${stagingPath}/${path}`;
            await ensureFolder(plugin, target.slice(0, target.lastIndexOf('/')));
            if (/\.(md|json|html|base|canvas)$/.test(path)) await plugin.app.vault.create(target, strFromU8(bytes));
            else await plugin.app.vault.createBinary(target, new Uint8Array(bytes).buffer);
        }
        // Let Obsidian finish reading all staged Markdown before its paths
        // move. Renaming during those reads can leave metadata missing until reload.
        report(t('ui.importDemoVault.statusIndexing'));
        await awaitDemoIndex(plugin, Array.from(plan.files.keys())
            .filter(path => path.endsWith('.md')).map(path => `${stagingPath}/${path}`));
        assertIdle(plugin);
        await ensureFolder(plugin, 'Demo Projects');
        if (plugin.app.vault.getAbstractFileByPath(destination)) throw new Error(t('ui.importDemoVault.destinationAppeared'));
        // The story's time marks join the vault's marks file before its folder appears. If they can't be saved
        // (the file is unreadable or the write fails), the staging folder goes and Add story can simply run again;
        // after the folder appears, Open story could not bring them (fresh review 2026-12-16).
        await plugin.sceneTime.addStoryMarks(destination, plan.sceneTimeMarks);
        await plugin.app.vault.rename(staging, destination);
        installed = true;
        staging = null;
        report(t('ui.importDemoVault.statusPreparing'));
        await awaitDemoIndex(plugin, [...plan.indexedPaths, `${destination}/Sample Vault Config.md`]);
        await openDemo(plugin, demo);
        new Notice(t('ui.importDemoVault.readyNotice', { title: demo.title }));
    } catch (error) {
        if (staging) await plugin.app.fileManager.trashFile(staging);
        if (installed) throw new Error(t('ui.importDemoVault.savedNeedsSetup', { error: error instanceof Error ? error.message : '' }).trim());
        throw error;
    } finally {
        importing.delete(plugin);
    }
}
