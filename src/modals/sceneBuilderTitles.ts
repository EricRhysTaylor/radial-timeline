import { setIcon } from 'obsidian';
import { t } from '../i18n';
import { setAccessibleLabel, setTooltip } from '../utils/domTooltip';
import type { BuilderEntry } from './sceneBuilderPlan';
import { plotColor } from './sceneBuilderWheel';

/** One preview at a time. Build the list lazily, using the same reading order as creation. */
export function mountBuilderTitles(
    head: HTMLElement, wheel: HTMLElement, rows: BuilderEntry[], signal: AbortSignal,
    edit: (row: BuilderEntry) => void, rename: (index: number) => void,
    resume: number | undefined, remember: (slot: number) => void
) {
    const toggle = head.createEl('button',{attr:{type:'button','aria-expanded':'false'}});
    setIcon(toggle.createSpan(),'list-ordered');
    toggle.createSpan({text:t('sceneBuilder.order')});
    setTooltip(toggle,t('sceneBuilder.peek'));
    const list = wheel.createDiv({cls:'ert-builder-order'});
    list.hidden = true;
    list.setAttr('role','group');
    setAccessibleLabel(list,t('sceneBuilder.inOrder'));
    list.id = 'ert-builder-order-' + crypto.randomUUID();
    toggle.setAttr('aria-controls',list.id);
    function populate() {
        let index = 0;
        let act: number | undefined;
        for (const row of rows) {
            if (row.act !== act) {
                act = row.act;
                list.createDiv({cls:'ert-builder-order-act',text:t('designer.act') + ' ' + act});
            }
            if (row.opensChapter && row.chapter) {
                const chapter = index++;
                const entry = list.createEl('button',{cls:'ert-builder-order-chapter',attr:{type:'button'}});
                setIcon(entry.createSpan(),'book-open');
                entry.createSpan({text:row.chapter.title});
                entry.dataset.slot = String(-chapter-1);
                entry.onclick = () => {
                    if (pinned) remember(-chapter-1);
                    rename(chapter);
                };
            }
            const item = list.createEl('button',{attr:{type:'button'}});
            item.createSpan({cls:'ert-builder-dot'}).setCssProps({'--ert-builder-color':plotColor(row.subplotIndex)});
            item.createSpan({cls:'ert-builder-number',text:String(row.number)});
            item.createSpan({text:row.name});
            item.toggleClass('is-titled',row.titled);
            item.dataset.slot = String(row.sceneNumber);
            item.onclick = () => {
                if (pinned) remember(row.sceneNumber);
                edit(row);
            };
        }
    }
    // Positive slots are stable scene numbers. Negative slots identify chapter headers.
    let pinned = resume !== undefined;
    function display(open: boolean) {
        if (open && !list.childElementCount) populate();
        if (!open && list.contains(wheel.ownerDocument.activeElement)) toggle.focus({preventScroll:true});
        list.hidden = !open;
        toggle.setAttr('aria-expanded',String(open));
        if (!open) pinned = false;
    }
    if (pinned) {
        display(true);
        const current = list.querySelector<HTMLButtonElement>('button[data-slot="' + resume + '"]');
        current?.focus({preventScroll:true});
        current?.scrollIntoView({block:'nearest'});
    }
    toggle.onclick = () => {
        pinned = list.hidden;
        display(pinned);
        if (pinned) list.querySelector('button')?.focus({preventScroll:true});
    };
    const win = wheel.ownerDocument.win;
    win.addEventListener('keydown', event => {
        if (event.key === 'Tab' && !pinned && !list.hidden) display(false);
        if (event.key === 'Shift' && !event.repeat && !pinned && wheel.matches(':hover') &&
            !event.ctrlKey && !event.metaKey && !event.altKey &&
            !wheel.ownerDocument.activeElement?.matches('input,textarea,select,[contenteditable]')) {
            display(true);
        }
    },{capture:true,signal});
    wheel.onpointerenter = e => { if (e.shiftKey && !e.buttons && !pinned) display(true); };
    const dismissPeek = () => { if (!pinned) display(false); };
    win.addEventListener('keyup', e => { if (e.key === 'Shift') dismissPeek(); },{signal});
    win.addEventListener('blur',dismissPeek,{signal});
    wheel.onpointerleave = dismissPeek;
    // Shift normally converts vertical wheel movement to horizontal scrolling.
    list.onwheel = e => {
        if (!e.shiftKey) return;
        e.preventDefault();
        list.scrollTop += e.deltaY || e.deltaX;
    };
    return () => {
        if (list.hidden || !list.isConnected) return false;
        display(false);
        toggle.focus();
        return true;
    };
}
