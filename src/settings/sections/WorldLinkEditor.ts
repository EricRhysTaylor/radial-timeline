/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */

/*
 * Linking a world to Earth through two scenes (board 6). The Link panel at the top
 * of the Planet time window: "[18 Landing at Jezero] happens [30] [Earth days]
 * [after] [4 Launch]", with the moment it sets on both clocks, and Link and
 * Cancel (Eric, 2026-12-15: "Move to right-click"). The link as one sentence, for
 * Settings. And the line that asks when a link scene moves or is gone.
 */

import { ButtonComponent, DropdownComponent, TextComponent } from 'obsidian';
import { t } from '../../i18n';
import type RadialTimelinePlugin from '../../main';
import type { PlanetaryProfile, WorldLinkRelation, WorldLinkScene, WorldLinkSetting, WorldLinkUnit } from '../../types';
import { linkScenesNow } from '../../services/worldLinkScenes';
import { setAccessibleLabel } from '../../utils/domTooltip';
import { WORLD_SCHEMA_VERSION } from '../../utils/planetaryMars';
import { onZone } from '../../utils/sceneClockLabel';
import { readNoteTiming } from '../../utils/sceneTiming';
import { momentToWallClock } from '../../utils/timeZones';
import { formatSceneWhen } from '../../utils/whenFormat';
import { formatWorldWhen, worldWhenAt } from '../../utils/worldClock';
import {
    checkWorldLink, keptWorldLink, makeWorldLink, updatedWorldLink, worldEndZone, worldLinkChoices, worldLinkSpanMs,
    WORLD_LINK_RELATIONS, WORLD_LINK_UNITS, type LinkSceneNote, type WorldLinkChoices,
} from '../../utils/worldLink';
import { IMPACT_FULL } from '../SettingImpact';

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/** A world's name as the sentence says it. */
export function worldName(profile: PlanetaryProfile): string {
    return profile.label?.trim() || t('ui.sceneDetails.planet'); // SAFE: a world with no name is called what Scene details calls it
}

/** How far a scene moved, in words: `2 days`, `1.5 days`, `5 hours`, `40 minutes`. */
export function movedText(ms: number): string {
    const abs = Math.abs(ms);
    const round = (value: number) => Math.round(value * 10) / 10;
    if (abs >= DAY_MS) {
        const count = round(abs / DAY_MS);
        return count === 1 ? t('ui.worldLink.day') : t('ui.worldLink.days', { count });
    }
    if (abs >= HOUR_MS) {
        const count = round(abs / HOUR_MS);
        return count === 1 ? t('ui.worldLink.hour') : t('ui.worldLink.hours', { count });
    }
    const count = Math.max(1, Math.round(abs / MINUTE_MS));
    return count === 1 ? t('ui.worldLink.minute') : t('ui.worldLink.minutes', { count });
}

/** A link's unit, as the sentence names it: `Earth days`. */
export function linkUnitWord(unit: WorldLinkUnit): string {
    switch (unit) {
        case 'minutes': return t('ui.worldLink.unitMinutes');
        case 'hours': return t('ui.worldLink.unitHours');
        case 'days': return t('ui.worldLink.unitDays');
        case 'weeks': return t('ui.worldLink.unitWeeks');
    }
}

/** A link's direction, as the sentence names it: `after`. */
export function linkRelationWord(relation: WorldLinkRelation): string {
    switch (relation) {
        case 'after': return t('ui.worldLink.after');
        case 'same': return t('ui.worldLink.same');
        case 'before': return t('ui.worldLink.before');
    }
}

/** The saved link as one sentence: `18 Landing at Jezero happens 30 Earth days after 4 Launch.` */
export function worldLinkSentence(link: WorldLinkSetting): string {
    return link.relation === 'same'
        ? t('ui.worldLink.sentenceSame', { world: link.world.title, other: link.other.title })
        : t('ui.worldLink.sentence', {
            world: link.world.title, amount: String(link.amount), unit: linkUnitWord(link.unit),
            relation: linkRelationWord(link.relation), other: link.other.title,
        });
}

/** A link through two scenes, as the sentence makes it, and the offset it sets. */
export type MadeWorldLink = { link: WorldLinkSetting; epochOffsetDays: number };

/**
 * The link the panel would save, for the bars below to draw before it is saved:
 * each scene on the world with a When on its calendar moves to its moment at the
 * new offset (`moment − epochOffsetDays` Earth days).
 */
export interface WorldLinkPreview extends MadeWorldLink {
    worldId: string;
    /** The world's scenes with a When on its own calendar, at an offset of 0. */
    worldScenes: readonly WorldLinkScene[];
}

/** What the sentence starts with. */
export interface WorldLinkDraft {
    worldPath: string;
    otherPath: string;
    amount: string;
    unit: WorldLinkUnit;
    relation: WorldLinkRelation;
}

/**
 * The sentence as it opens: the saved link, with the scene it was opened from
 * already picked. A scene on the world goes in the first menu, any other scene in
 * the last. A scene that can't be an end picks nothing.
 */
export function linkDraftStart(choices: WorldLinkChoices, saved: WorldLinkSetting | undefined, scenePath?: string): WorldLinkDraft {
    const onWorld = !!scenePath && choices.world.some(scene => scene.path === scenePath);
    const other = !onWorld && !!scenePath && choices.other.some(scene => scene.path === scenePath);
    return {
        worldPath: onWorld ? scenePath : saved?.world.path ?? '', // SAFE: a world not linked through scenes starts with none picked
        otherPath: other ? scenePath : saved?.other.path ?? '', // SAFE: as above
        amount: saved && saved.relation !== 'same' ? String(saved.amount) : '',
        unit: saved?.unit ?? 'days', // SAFE: Earth days is the sentence's first unit, as on board 6
        relation: saved?.relation ?? 'after', // SAFE: as above
    };
}

export interface WorldLinkPanelOptions {
    plugin: RadialTimelinePlugin;
    profile: PlanetaryProfile;
    /** The book's scenes. */
    notes: readonly LinkSceneNote[];
    /** The scene the panel was opened from: picked in the first or the last menu. */
    scenePath?: string;
    /** After Pick another scene: the menu whose scene is missing gets the focus. */
    focusEnd?: 'world' | 'other';
    /** Each change: the link the sentence would make, or null while it is incomplete. */
    onPreview: (preview: WorldLinkPreview | null) => void;
    /** After Link saved the link. */
    onLinked: () => void;
    /** Cancel: nothing was saved. */
    onCancel: () => void;
}

/**
 * The Link panel. Nothing is saved until **Link Mars**: each change only redraws
 * the preview. **Cancel** leaves the saved link as it was.
 */
export function renderWorldLinkPanel(container: HTMLElement, options: WorldLinkPanelOptions): void {
    const { plugin, profile, notes } = options;
    const profiles = plugin.settings.planetaryProfiles ?? []; // SAFE: a vault with no profiles offers no other worlds
    const world = worldName(profile);
    const box = container.createDiv({ cls: 'ert-world-link ert-world-link--panel' });
    box.createDiv({ cls: 'ert-world-link__title', text: t('ui.worldLink.modalTitle', { world }) });
    box.createDiv({ cls: 'ert-world-link__desc', text: t('ui.worldLink.desc', { world }) });

    const choices = worldLinkChoices(notes, profiles, profile.id);
    const notesByPath = new Map(notes.map(note => [note.path, note]));
    const saved = profile.link;
    const draft = linkDraftStart(choices, saved, options.scenePath);

    if (!choices.world.length) {
        const example = worldWhenAt(Date.now(), { offsetMinutes: 0 }, profile);
        box.createDiv({ cls: 'ert-world-link__note', text: t('ui.worldLink.noWorldScenes', { world, example: example ? formatWorldWhen(example, profile) : '' }) });
    }
    if (choices.earthDated) {
        box.createDiv({ cls: 'ert-world-link__note', text: choices.earthDated === 1
            ? t('ui.worldLink.earthDatedOne', { world })
            : t('ui.worldLink.earthDatedMany', { world, count: choices.earthDated }) });
    }
    if (!choices.other.length) box.createDiv({ cls: 'ert-world-link__note', text: t('ui.worldLink.noOtherScenes') });

    // A saved scene that can no longer be picked still shows, by its name then: the line in Settings says why.
    const sceneDropdown = (parent: HTMLElement, placeholder: string, scenes: typeof choices.world, value: string, storedTitle?: string) => {
        const dropdown = new DropdownComponent(parent);
        dropdown.selectEl.addClass('ert-world-link__scene');
        dropdown.addOption('', placeholder);
        for (const scene of scenes) dropdown.addOption(scene.path, scene.title);
        if (value && !scenes.some(scene => scene.path === value)) dropdown.addOption(value, storedTitle ?? value); // SAFE: a path with no saved name shows as written
        dropdown.setValue(value);
        return dropdown;
    };

    const row = box.createDiv({ cls: 'ert-world-link__row' });
    const worldDropdown = sceneDropdown(row, t('ui.worldLink.pickWorldScene', { world }), choices.world, draft.worldPath,
        saved?.world.path === draft.worldPath ? saved.world.title : undefined);
    row.createSpan({ cls: 'ert-world-link__word', text: t('ui.worldLink.happens') });
    const amount = new TextComponent(row);
    amount.inputEl.type = 'number';
    amount.inputEl.min = '0';
    amount.inputEl.step = 'any';
    amount.inputEl.addClass('ert-input--xs', 'ert-world-link__amount');
    setAccessibleLabel(amount.inputEl, t('ui.worldLink.amountLabel'));
    amount.setValue(draft.amount);
    const unit = new DropdownComponent(row);
    for (const value of WORLD_LINK_UNITS) unit.addOption(value, linkUnitWord(value));
    unit.setValue(draft.unit);
    const relation = new DropdownComponent(row);
    for (const value of WORLD_LINK_RELATIONS) relation.addOption(value, linkRelationWord(value));
    relation.setValue(draft.relation);
    const otherDropdown = sceneDropdown(row, t('ui.worldLink.pickOtherScene'), choices.other, draft.otherPath,
        saved?.other.path === draft.otherPath ? saved.other.title : undefined);
    const otherWhen = box.createDiv({ cls: 'ert-world-link__when' });

    const result = box.createDiv({ cls: 'ert-world-link__result' });
    box.createDiv({ cls: 'ert-world-link__note', text: t('ui.worldLink.panelNote') });
    const actions = box.createDiv({ cls: 'ert-world-link__actions' });
    new ButtonComponent(actions).setButtonText(t('common.cancel')).onClick(() => {
        options.onPreview(null);
        options.onCancel();
    });
    const linkButton = new ButtonComponent(actions).setButtonText(t('ui.worldLink.link', { world })).setCta().setDisabled(true);

    /** A scene's When on its own clock, in words: `Tue Dec 9, 2025 @ 4PM in Chicago`. */
    const whenOnItsClock = (path: string, moment?: number): string => {
        const note = notesByPath.get(path);
        const clock = note ? readNoteTiming(note.frontmatter, note.places, note.home).clock : undefined;
        if (!clock) return '';
        // A world's minute isn't an Earth minute: a moment it sets rounds to the nearest Earth minute.
        const at = moment === undefined ? clock.localWall ?? clock.local : momentToWallClock(Math.round(moment / MINUTE_MS) * MINUTE_MS, clock.zone); // SAFE: a When with no wall reading shows its local time
        return onZone(formatSceneWhen(at, true), clock.zone, clock.placeName);
    };

    let made: MadeWorldLink | null = null;
    const update = () => {
        draft.worldPath = worldDropdown.getValue();
        draft.otherPath = otherDropdown.getValue();
        draft.amount = amount.getValue();
        draft.unit = unit.getValue() as WorldLinkUnit;
        draft.relation = relation.getValue() as WorldLinkRelation;
        const same = draft.relation === 'same';
        amount.inputEl.toggleClass('ert-world-link__hidden', same);
        unit.selectEl.toggleClass('ert-world-link__hidden', same);
        otherWhen.setText(draft.otherPath ? whenOnItsClock(draft.otherPath) : '');

        const worldScene = choices.world.find(scene => scene.path === draft.worldPath);
        const otherScene = choices.other.find(scene => scene.path === draft.otherPath);
        const distance = Number(draft.amount);
        const complete = !!worldScene && !!otherScene && (same || (draft.amount.trim() !== '' && Number.isFinite(distance) && distance >= 0));
        result.empty();
        result.toggleClass('ert-world-link__hidden', !complete);
        made = complete && worldScene && otherScene ? makeWorldLink(worldScene, otherScene, same ? 0 : distance, draft.unit, draft.relation) : null;
        linkButton.setDisabled(!made);
        if (!made || !worldScene || !otherScene) {
            options.onPreview(null);
            return;
        }
        const moment = otherScene.moment + worldLinkSpanMs(made.link.amount, draft.unit, draft.relation);
        const worldNote = notesByPath.get(worldScene.path);
        result.setText(t('ui.worldLink.result', {
            world: worldScene.when,
            zone: (worldNote ? worldEndZone(worldNote, profiles, profile.id) : undefined) ?? world, // SAFE: a world end always reads on one of the world's zones
            earth: whenOnItsClock(otherScene.path, moment),
        }));
        options.onPreview({ ...made, worldId: profile.id, worldScenes: choices.world });
    };
    worldDropdown.onChange(update);
    otherDropdown.onChange(update);
    unit.onChange(update);
    relation.onChange(update);
    // The number counts once it is written: on Enter or on leaving the box.
    amount.inputEl.addEventListener('change', update);
    linkButton.onClick(async () => {
        const current = profiles.find(item => item.id === profile.id);
        if (!made || !current) return;
        linkButton.setDisabled(true);
        try {
            await saveWorldLink(plugin, current, made);
        } catch (error) {
            // saveSettings has already told the author the settings weren't written.
            console.error('[Radial Timeline] Could not save the world link', error);
            linkButton.setDisabled(false);
            return;
        }
        options.onLinked();
    });
    update();
    if (options.focusEnd) (options.focusEnd === 'world' ? worldDropdown : otherDropdown).selectEl.focus();
}

/** Put a link the sentence made on its world. */
function applyWorldLink(profile: PlanetaryProfile, made: MadeWorldLink): void {
    profile.link = made.link;
    profile.epochOffsetDays = made.epochOffsetDays;
    profile.linkedToEarth = true;
    profile.worldSchemaVersion = WORLD_SCHEMA_VERSION;
}

/** A change to one world, made and saved by the window it is drawn in. */
export type SaveWorldChange = (change: (profile: PlanetaryProfile) => void) => Promise<void>;

/** Save a change to a world as the plugin's settings hold it when the change is made. */
export function saveWorldChange(plugin: RadialTimelinePlugin, profileId: string): SaveWorldChange {
    return async change => {
        const profile = plugin.settings.planetaryProfiles?.find(item => item.id === profileId);
        if (!profile) return; // A world removed while the window was open has nothing to save.
        await changeAndSaveWorld(plugin, profile, change);
    };
}

/**
 * Change a world and save the settings. If they can't be written, the world goes
 * back to how it was, so a later save of other settings can't write a change the
 * author was told wasn't saved (saveSettings shows that notice).
 */
async function changeAndSaveWorld(plugin: RadialTimelinePlugin, profile: PlanetaryProfile, change: (profile: PlanetaryProfile) => void): Promise<void> {
    const before = structuredClone(profile);
    change(profile);
    try {
        await plugin.saveSettings();
    } catch (error) {
        for (const key of Object.keys(profile) as Array<keyof PlanetaryProfile>) {
            if (!(key in before)) delete profile[key];
        }
        Object.assign(profile, before);
        throw error;
    }
    plugin.onSettingChanged(IMPACT_FULL);
}

/** Run a world button's save; a failed one stays on screen to press again. */
async function saveFromButton(save: () => Promise<void>, onSaved: () => void): Promise<void> {
    try {
        await save();
    } catch (error) {
        console.error('[Radial Timeline] Could not save the world', error);
        return;
    }
    onSaved();
}

export interface WorldLinkCheckActions {
    /** Saves Update link or Keep it on the world. */
    save: SaveWorldChange;
    /** After Update link or Keep it is saved. */
    onSaved: () => void;
    /** Pick another scene, for a link scene that is gone: which end to pick again. */
    onPick: (end: 'world' | 'other') => void;
}

/**
 * The line for a world whose link scene has moved or is gone, with what the author
 * can do about it. Nothing is drawn while the link's scenes are where they were.
 * True when the line is drawn.
 */
export function renderWorldLinkCheck(container: HTMLElement, plugin: RadialTimelinePlugin, profile: PlanetaryProfile, actions: WorldLinkCheckActions): boolean {
    const link = profile.link;
    // A world turned off from Earth keeps its link for later, and isn't asked about it.
    if (profile.linkedToEarth === false) return false;
    const now = linkScenesNow(plugin, profile);
    if (!link || !now) return false;
    const check = checkWorldLink(link, now.world, now.other);
    if (check.kind === 'ok') return false;
    const world = worldName(profile);
    const line = container.createDiv({ cls: 'ert-world-link__check' });
    const buttons = line.createDiv({ cls: 'ert-world-link__buttons' });
    if (check.kind === 'lost') {
        line.prepend(...check.scenes.map(({ scene, why }) => createDiv({
            cls: 'ert-world-link__check-text',
            text: why === 'gone' ? t('ui.worldLink.gone', { scene: scene.title })
                : scene === link.world ? t('ui.worldLink.unplacedWorld', { scene: scene.title, world })
                    : t('ui.worldLink.unplacedOther', { scene: scene.title }),
        })));
        new ButtonComponent(buttons).setButtonText(t('ui.worldLink.pickAnother')).setCta().onClick(() => actions.onPick(check.scenes[0].scene === link.world ? 'world' : 'other'));
        return true;
    }
    const move = check.moves[0];
    const text = check.moves.length > 1 ? t('ui.worldLink.movedBoth', { world, first: link.other.title, second: link.world.title })
        : move.sameWhen ? t('ui.worldLink.movedSameWhen', { world, scene: move.scene.title, amount: movedText(move.ms) })
            : t('ui.worldLink.movedOne', { world, scene: move.scene.title, amount: movedText(move.ms) });
    line.prepend(createDiv({ cls: 'ert-world-link__check-text', text }));
    const worldNow = now.world;
    const otherNow = now.other;
    if (typeof worldNow !== 'object' || !worldNow || typeof otherNow !== 'object' || !otherNow) return true;
    new ButtonComponent(buttons).setButtonText(t('ui.worldLink.updateLink')).setCta().onClick(async () => {
        const made = updatedWorldLink(link, worldNow, otherNow);
        await saveFromButton(() => actions.save(world => {
            world.link = made.link;
            world.epochOffsetDays = made.epochOffsetDays;
            world.worldSchemaVersion = WORLD_SCHEMA_VERSION;
        }), actions.onSaved);
    });
    new ButtonComponent(buttons).setButtonText(t('ui.worldLink.keepIt')).onClick(async () => {
        await saveFromButton(() => actions.save(world => {
            world.link = keptWorldLink(link, world.epochOffsetDays ?? 0, worldNow, otherNow); // SAFE: a linked world with no number has an offset of 0
            world.worldSchemaVersion = WORLD_SCHEMA_VERSION;
        }), actions.onSaved);
    });
    return true;
}

/** Save the link the sentence made on `profile`; a failed save leaves the old link. */
export async function saveWorldLink(plugin: RadialTimelinePlugin, profile: PlanetaryProfile, made: MadeWorldLink): Promise<void> {
    await changeAndSaveWorld(plugin, profile, world => applyWorldLink(world, made));
}
