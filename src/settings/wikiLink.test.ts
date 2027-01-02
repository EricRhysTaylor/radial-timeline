import { describe, expect, it, vi } from 'vitest';
import type { Setting } from 'obsidian';
import { FakeElement } from '../../tests/mocks/fakeDom';
import { cascade, cascadeNode } from '../../tests/helpers/cssCascade';
import { addHeadingIcon, addVideoLink, addWikiLink, applyErtHeaderLayout } from './wikiLink';

vi.mock('../utils/domTooltip', () => ({ withAccessibleLabel: (el: unknown) => el }));
vi.mock('../../tests/mocks/obsidian', async original => ({
    ...await original<typeof import('../../tests/mocks/obsidian')>(),
    setIcon: (el: FakeElement, icon: string) => { el.setAttribute('data-icon', icon); },
}));

class HeaderElement extends FakeElement {
    get innerHTML(): string { return this.text; }

    appendChild(child: FakeElement): FakeElement {
        if (child.parent) {
            child.parent.children = child.parent.children.filter(el => el !== child);
        }
        child.parent = this;
        this.children.push(child);
        return child;
    }

    querySelectorAll(selector: string): FakeElement[] {
        const classes = selector.split(',').map(part => part.trim().replace(/^\./, ''));
        return this.all().filter(el => classes.some(cls => el.classList.contains(cls)));
    }
}

function makeHeading(desc = ''): { setting: Setting; settingEl: HeaderElement; infoEl: HeaderElement; nameEl: HeaderElement; descEl: HeaderElement; controlEl: HeaderElement } {
    const settingEl = new HeaderElement('div');
    settingEl.addClass('setting-item', 'setting-item-heading');
    const infoEl = new HeaderElement('div');
    infoEl.addClass('setting-item-info');
    infoEl.parent = settingEl;
    settingEl.children.push(infoEl);

    const nameEl = new HeaderElement('div');
    nameEl.addClass('setting-item-name');
    nameEl.text = 'Story beats system';
    nameEl.parent = infoEl;
    infoEl.children.push(nameEl);

    const descEl = new HeaderElement('div');
    descEl.addClass('setting-item-description');
    descEl.text = desc;
    descEl.parent = infoEl;
    infoEl.children.push(descEl);

    const controlEl = new HeaderElement('div');
    controlEl.addClass('setting-item-control');
    controlEl.parent = settingEl;
    settingEl.children.push(controlEl);

    // Override createDiv/createEl on infoEl/nameEl so nested children also support appendChild/querySelectorAll.
    const upgrade = (el: FakeElement): HeaderElement => {
        Object.setPrototypeOf(el, HeaderElement.prototype);
        const origAdd = el.createDiv.bind(el);
        el.createDiv = (opts) => upgrade(origAdd(opts));
        const origSpan = el.createSpan.bind(el);
        el.createSpan = (opts) => upgrade(origSpan(opts));
        const origEl = el.createEl.bind(el);
        el.createEl = (tag, opts) => upgrade(origEl(tag, opts));
        return el as HeaderElement;
    };
    upgrade(infoEl);
    upgrade(nameEl);
    upgrade(descEl);
    upgrade(settingEl);

    // Mirror FakeSetting's querySelector for `.setting-item-info`
    const origQS = infoEl.querySelector.bind(infoEl);
    infoEl.querySelector = (s: string) => origQS(s);

    const setting = { settingEl, nameEl, descEl, controlEl } as unknown as Setting;
    return { setting, settingEl, infoEl, nameEl, descEl, controlEl };
}

describe('applyErtHeaderLayout workflow video placement', () => {
    it('keeps the wiki docs link beside the title and moves the video link to the far right on inline headings', () => {
        const { setting, settingEl } = makeHeading();
        addHeadingIcon(setting, 'activity');
        addWikiLink(setting, 'Settings-Core#story-beats-system');
        addVideoLink(setting, 'beat-manager');

        const layout = applyErtHeaderLayout(setting);
        expect(layout).not.toBeNull();
        const header = layout!.header as unknown as HeaderElement;
        const right = layout!.right as unknown as HeaderElement;

        expect(right.children).toHaveLength(1);
        expect(right.children[0].classList.contains('ert-wiki-link')).toBe(true);
        expect(right.children[0].classList.contains('ert-video-link')).toBe(false);

        const lastChild = header.children[header.children.length - 1];
        expect(lastChild.classList.contains('ert-video-link')).toBe(true);
        expect(header.classList.contains('ert-header--has-video')).toBe(true);
        expect(settingEl.classList.contains('ert-setting-heading--has-video')).toBe(true);
    });

    it('expands the wrapped header when a heading with a description also has a video link', () => {
        const { setting, settingEl, infoEl } = makeHeading('Install Pandoc and LaTeX.');
        addHeadingIcon(setting, 'settings');
        addWikiLink(setting, 'Publishing#installing-pandoc-and-latex');
        addVideoLink(setting, 'pandoc-setup');

        const layout = applyErtHeaderLayout(setting);
        expect(layout).not.toBeNull();
        const headerWrapper = infoEl.children[0];
        const header = layout!.header as unknown as HeaderElement;
        const right = layout!.right as unknown as HeaderElement;

        expect(headerWrapper.classList.contains('ert-header2')).toBe(true);
        expect(headerWrapper.classList.contains('ert-header2--full')).toBe(true);
        expect(header.classList.contains('ert-header--has-video')).toBe(true);
        expect(settingEl.classList.contains('ert-setting-heading--has-video')).toBe(true);
        expect(right.children).toHaveLength(1);
        expect(right.children[0].classList.contains('ert-video-link')).toBe(false);
        expect(header.children[header.children.length - 1].classList.contains('ert-video-link')).toBe(true);
    });

    it('leaves headings without a video link untouched', () => {
        const { setting, settingEl } = makeHeading();
        addHeadingIcon(setting, 'activity');
        addWikiLink(setting, 'Settings-Core#acts');

        const layout = applyErtHeaderLayout(setting);
        expect(layout).not.toBeNull();
        const header = layout!.header as unknown as HeaderElement;
        const right = layout!.right as unknown as HeaderElement;

        expect(header.classList.contains('ert-header--has-video')).toBe(false);
        expect(settingEl.classList.contains('ert-setting-heading--has-video')).toBe(false);
        expect(right.children).toHaveLength(1);
        expect(right.children[0].classList.contains('ert-wiki-link')).toBe(true);
    });

    it('stretches the heading row and pushes only the video link to the far right edge', () => {
        const settingsRoot = [
            cascadeNode('html'),
            cascadeNode('body', 'theme-dark'),
            cascadeNode('div', 'ert-ui', 'ert-scope--settings', 'ert-settings-root'),
            cascadeNode('div', 'setting-item', 'setting-item-heading', 'ert-setting-heading--has-video'),
            cascadeNode('div', 'setting-item-info'),
        ];
        const header2 = [...settingsRoot, cascadeNode('div', 'ert-header2', 'ert-header2--flush', 'ert-header2--full')];
        const header = [...settingsRoot, cascadeNode('div', 'ert-header', 'ert-header--inline', 'ert-header--has-video')];
        const videoLink = [...header, cascadeNode('a', 'ert-wiki-link', 'ert-video-link')];

        expect(cascade(header2, ['width']).won.width).toBe('100%');
        expect(cascade(header, ['width']).won.width).toBe('100%');
        expect(cascade(videoLink, ['margin-left', 'flex', 'color', 'opacity']).won).toEqual({
            'margin-left': 'auto',
            flex: '0 0 auto',
            color: 'var(--text-normal)',
            opacity: '0.8',
        });

        const modalBadgeVideo = [
            cascadeNode('html'),
            cascadeNode('body', 'theme-dark'),
            cascadeNode('div', 'modal', 'ert-ui', 'ert-scope--modal'),
            cascadeNode('span', 'ert-modal-badge'),
            cascadeNode('a', 'ert-modal-badge__wikiLink', 'ert-video-link'),
        ];
        expect(cascade(modalBadgeVideo, ['color', 'opacity']).won).toEqual({
            color: 'var(--text-normal)',
            opacity: '0.8',
        });
    });
});
