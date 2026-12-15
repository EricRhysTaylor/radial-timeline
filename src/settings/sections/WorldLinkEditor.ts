/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under a Source-Available, Non-Commercial License. See LICENSE file for details.
 */

/*
 * "Link through two scenes" (board 6): the sentence that links a world to Earth,
 * "[18 Landing at Jezero] happens [30] [Earth days] [after] [4 Launch]", with the
 * moment it sets on both clocks; and the line that asks when a link scene moves or
 * is gone. Used by Planetary time and by Scene time's Link through this scene.
 */

import { ButtonComponent, DropdownComponent, TextComponent } from 'obsidian';
import { t } from '../../i18n';
import type RadialTimelinePlugin from '../../main';
import type { PlanetaryProfile, WorldLinkRelation, WorldLinkSetting, WorldLinkUnit } from '../../types';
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
    WORLD_LINK_RELATIONS, WORLD_LINK_UNITS, type LinkSceneNote,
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

function unitLabel(unit: WorldLinkUnit): string {
    switch (unit) {
        case 'minutes': return t('ui.worldLink.unitMinutes');
        case 'hours': return t('ui.worldLink.unitHours');
        case 'days': return t('ui.worldLink.unitDays');
        case 'weeks': return t('ui.worldLink.unitWeeks');
    }
}

function relationLabel(relation: WorldLinkRelation): string {
    switch (relation) {
        case 'after': return t('ui.worldLink.after');
        case 'same': return t('ui.worldLink.same');
        case 'before': return t('ui.worldLink.before');
    }
}

/** A link through two scenes, as the sentence makes it, and the offset it sets. */
export type MadeWorldLink = { link: WorldLinkSetting; epochOffsetDays: number };

export interface WorldLinkEditorOptions {
    profile: PlanetaryProfile;
    profiles: readonly PlanetaryProfile[];
    /** The book's scenes. */
    notes: readonly LinkSceneNote[];
    /** The scene on the world to start with: Scene time's own scene. */
    worldPath?: string;
    /** Each change: the link the sentence makes, or null while it is incomplete. */
    onChange: (made: MadeWorldLink | null) => void;
}

/** The same link: the same two scenes, the same distance. A change to any of them makes a new link. */
export function sameWorldLink(a: WorldLinkSetting | undefined, b: WorldLinkSetting): boolean {
    return !!a && a.world.path === b.world.path && a.other.path === b.other.path
        && a.amount === b.amount && a.unit === b.unit && a.relation === b.relation;
}

/** Draw the sentence in `container`. */
export function renderWorldLinkEditor(container: HTMLElement, options: WorldLinkEditorOptions): void {
    const { profile, profiles, notes } = options;
    const world = worldName(profile);
    const box = container.createDiv({ cls: 'ert-world-link' });
    box.createDiv({ cls: 'ert-world-link__title', text: t('ui.worldLink.title') });
    box.createDiv({ cls: 'ert-world-link__desc', text: t('ui.worldLink.desc', { world }) });

    const choices = worldLinkChoices(notes, profiles, profile.id);
    const notesByPath = new Map(notes.map(note => [note.path, note]));
    const saved = profile.link;
    // Scene time's own scene starts the sentence only when it can be the world's end.
    const startWorld = options.worldPath && choices.world.some(scene => scene.path === options.worldPath) ? options.worldPath : undefined;
    const draft = {
        worldPath: startWorld ?? saved?.world.path ?? '', // SAFE: a world not linked through scenes starts with none picked
        otherPath: saved?.other.path ?? '', // SAFE: as above
        amount: saved && saved.relation !== 'same' ? String(saved.amount) : '',
        unit: saved?.unit ?? 'days', // SAFE: Earth days is the sentence's first unit, as on board 6
        relation: saved?.relation ?? 'after', // SAFE: as above
    };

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

    // A saved scene that can no longer be picked still shows, by its name then: the line below says why.
    const sceneDropdown = (parent: HTMLElement, placeholder: string, scenes: typeof choices.world, value: string, storedTitle?: string) => {
        const dropdown = new DropdownComponent(parent);
        dropdown.selectEl.addClass('ert-world-link__scene');
        dropdown.addOption('', placeholder);
        for (const scene of scenes) dropdown.addOption(scene.path, scene.title);
        if (value && !scenes.some(scene => scene.path === value)) dropdown.addOption(value, storedTitle ?? value); // SAFE: a path with no saved name shows as written
        dropdown.setValue(value);
        return dropdown;
    };

    const first = box.createDiv({ cls: 'ert-world-link__row' });
    const worldDropdown = sceneDropdown(first, t('ui.worldLink.pickWorldScene', { world }), choices.world, draft.worldPath,
        saved?.world.path === draft.worldPath ? saved.world.title : undefined);
    first.createSpan({ cls: 'ert-world-link__word', text: t('ui.worldLink.happens') });

    const second = box.createDiv({ cls: 'ert-world-link__row' });
    const amount = new TextComponent(second);
    amount.inputEl.type = 'number';
    amount.inputEl.min = '0';
    amount.inputEl.step = 'any';
    amount.inputEl.addClass('ert-input--xs', 'ert-world-link__amount');
    setAccessibleLabel(amount.inputEl, t('ui.worldLink.amountLabel'));
    amount.setValue(draft.amount);
    const unit = new DropdownComponent(second);
    for (const value of WORLD_LINK_UNITS) unit.addOption(value, unitLabel(value));
    unit.setValue(draft.unit);
    const relation = new DropdownComponent(second);
    for (const value of WORLD_LINK_RELATIONS) relation.addOption(value, relationLabel(value));
    relation.setValue(draft.relation);

    const third = box.createDiv({ cls: 'ert-world-link__row' });
    const otherDropdown = sceneDropdown(third, t('ui.worldLink.pickOtherScene'), choices.other, draft.otherPath,
        saved?.other.path === draft.otherPath ? saved.other.title : undefined);
    const otherWhen = third.createSpan({ cls: 'ert-world-link__when' });

    const result = box.createDiv({ cls: 'ert-world-link__result' });
    box.createDiv({ cls: 'ert-world-link__note', text: t('ui.worldLink.replaces', { world }) });

    /** A scene's When on its own clock, in words: `Tue Dec 9, 2025 @ 4PM in Chicago`. */
    const whenOnItsClock = (path: string, moment?: number): string => {
        const note = notesByPath.get(path);
        const clock = note ? readNoteTiming(note.frontmatter, note.places, note.home).clock : undefined;
        if (!clock) return '';
        // A world's minute isn't an Earth minute: a moment it sets rounds to the nearest Earth minute.
        const at = moment === undefined ? clock.localWall ?? clock.local : momentToWallClock(Math.round(moment / MINUTE_MS) * MINUTE_MS, clock.zone); // SAFE: a When with no wall reading shows its local time
        return onZone(formatSceneWhen(at, true), clock.zone, clock.placeName);
    };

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
        if (!complete || !worldScene || !otherScene) {
            options.onChange(null);
            return;
        }
        const made = makeWorldLink(worldScene, otherScene, same ? 0 : distance, draft.unit, draft.relation);
        const moment = otherScene.moment + worldLinkSpanMs(made.link.amount, draft.unit, draft.relation);
        const worldNote = notesByPath.get(worldScene.path);
        result.setText(t('ui.worldLink.result', {
            world: worldScene.when,
            zone: (worldNote ? worldEndZone(worldNote, profiles, profile.id) : undefined) ?? world, // SAFE: a world end always reads on one of the world's zones
            earth: whenOnItsClock(otherScene.path, moment),
        }));
        options.onChange(made);
    };
    worldDropdown.onChange(update);
    otherDropdown.onChange(update);
    unit.onChange(update);
    relation.onChange(update);
    // The number counts once it is written: on Enter or on leaving the box.
    amount.inputEl.addEventListener('change', update);
    update();
}

/** Save a world's link, as Planetary time saves any change to a world. */
async function saveWorlds(plugin: RadialTimelinePlugin): Promise<void> {
    await plugin.saveSettings();
    plugin.onSettingChanged(IMPACT_FULL);
}

/** Put a link the sentence made on its world. */
export function applyWorldLink(profile: PlanetaryProfile, made: MadeWorldLink): void {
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
        change(profile);
        await saveWorlds(plugin);
    };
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
        await actions.save(world => {
            world.link = made.link;
            world.epochOffsetDays = made.epochOffsetDays;
            world.worldSchemaVersion = WORLD_SCHEMA_VERSION;
        });
        actions.onSaved();
    });
    new ButtonComponent(buttons).setButtonText(t('ui.worldLink.keepIt')).onClick(async () => {
        await actions.save(world => {
            world.link = keptWorldLink(link, world.epochOffsetDays ?? 0, worldNow, otherNow); // SAFE: a linked world with no number has an offset of 0
            world.worldSchemaVersion = WORLD_SCHEMA_VERSION;
        });
        actions.onSaved();
    });
    return true;
}

/** Save the link the sentence made on `profile`. */
export async function saveWorldLink(plugin: RadialTimelinePlugin, profile: PlanetaryProfile, made: MadeWorldLink): Promise<void> {
    applyWorldLink(profile, made);
    await saveWorlds(plugin);
}
