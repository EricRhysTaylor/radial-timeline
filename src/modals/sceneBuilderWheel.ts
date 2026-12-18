import { t } from '../i18n';
import type { BuilderDraft, BuilderEntry } from './sceneBuilderPlan';

export function plotColor(index: number) {
    return 'var(--ert-builder-plot-' + (index % 6) + ')';
}

const turn = Math.PI * 2;
function point(r: number, angle: number) {
    return { x: 240 + r * Math.sin(angle), y: 240 - r * Math.cos(angle) };
}
function slice(r: number, outer: number, start: number, end: number) {
    const xy = (radius: number, a: number) => {
        const p = point(radius, a);
        return p.x + ' ' + p.y;
    };
    const arc = (radius: number) => ' A ' + radius + ' ' + radius + ' 0 ' + (end-start > Math.PI ? 1 : 0);
    return 'M ' + xy(r,start) + ' L ' + xy(outer,start) + arc(outer) + ' 1 ' + xy(outer,end)
        + ' L ' + xy(r,end) + arc(r) + ' 0 ' + xy(r,start) + ' Z';
}

export function drawBuilderWheel(host: HTMLElement, draft: BuilderDraft, rows: BuilderEntry[], beats: { name: string; prefix: string }[],
    edit: (row: BuilderEntry) => void, move: (row: BuilderEntry, act: number, subplot: number) => void) {
    host.empty();
    const svg = host.createSvg('svg', { attr: { viewBox: '0 0 480 480' } });
    const outer = 186, inner = 78, width = (outer-inner) / draft.subplots.length;
    const span = turn / draft.selectedActs.length;
    const label = (x: number, y: number, cls: string, value: string) => {
        const node = svg.createSvg('text', { cls, attr: { x, y, 'text-anchor': 'middle' } });
        node.textContent = value;
        return node;
    };
    for (let i = 0; i < 120; i++) {
        const angle = turn * i / 120;
        const a = point(198, angle), b = point(i % 5 ? 202 : 206, angle);
        svg.createSvg('line', { attr: { x1:a.x, y1:a.y, x2:b.x, y2:b.y, stroke:'var(--background-modifier-border-hover)' } });
    }
    draft.subplots.forEach((_,i) => {
        svg.createSvg('circle', { attr: { cx:240, cy:240, r: outer - (i + .5)*width,
            fill:'none', stroke:plotColor(i), 'stroke-width':width*.94, opacity:.13 } });
    });
    const count = label(240,243,'ert-builder-total',String(rows.length));
    const noun = t(draft.entryKind === 'Sketch' ? 'sceneBuilder.sketches' : 'sceneBuilder.scenes');
    const caption = label(240,268,'ert-builder-caption',noun);
    const reset = () => { count.textContent = String(rows.length); caption.textContent = noun; };
    const show = (row: BuilderEntry, subplot: string) => {
        count.textContent = String(row.number);
        caption.textContent = subplot.length > 15 ? subplot.slice(0,14) + '…' : subplot;
    };
    const angles = new Map<number,number>();
    draft.selectedActs.forEach((act,index) => {
        const start = index * span;
        const p = point(218, start + span/2);
        label(p.x, p.y+5,'ert-builder-act',t('designer.act') + ' ' + act);
        const entries = rows.filter(row => row.act === act);
        const step = span / entries.length;
        entries.forEach((row,i) => {
            const a = start + i * step;
            angles.set(row.number,a);
            const r = outer - row.subplotIndex * width;
            const color = plotColor(row.subplotIndex);
            const gap = Math.min(.009,step*.055);
            const edge = draft.selectedActs.length > 1 ? .015 : 0;
            svg.createSvg('path', { attr: { fill:color, d:slice(190,195,a+(i ? 0 : edge),a+step-(i === entries.length-1 ? edge : 0.00001)) } });
            const wedge = svg.createSvg('path', { cls:'ert-builder-wedge', attr: {
                tabindex:0, role:'button', fill:color, d:slice(r-width*.96,r-width*.04,a+gap,a+step-gap) } });
            wedge.createSvg('title').textContent = row.number + ' ' + row.name + ' · ' + row.subplot + ' · ' + t('designer.act') + ' ' + act;
            const middle = r-width/2;
            if (width >= 15 && step*middle > String(row.number).length*7.5+2) {
                const pos = point(middle, a+step/2);
                label(pos.x,pos.y+4,'ert-builder-digit',String(row.number));
            }
            wedge.onfocus = wedge.onpointerenter = () => show(row,row.subplot);
            wedge.onblur = wedge.onpointerleave = reset;
            wedge.onkeydown = e => {
                if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); edit(row); }
            };
            wedge.onpointerdown = e => {
                if (!e.isPrimary || e.button !== 0) return;
                e.preventDefault();
                wedge.setPointerCapture(e.pointerId);
                const target = (event: PointerEvent) => {
                    const matrix = svg.getScreenCTM();
                    if (!matrix) return;
                    const xy = new DOMPoint(event.clientX,event.clientY).matrixTransform(matrix.inverse());
                    const dx = xy.x - 240, dy = xy.y - 240;
                    const subplot = Math.floor((outer-Math.hypot(dx,dy))/width);
                    const angle = (Math.atan2(dx,-dy)+turn)%turn;
                    if (subplot >= 0 && subplot < draft.subplots.length)
                        return { act:draft.selectedActs[Math.floor(angle/span)], subplot };
                };
                const cleanup = () => {
                    wedge.onpointermove = wedge.onpointerup = wedge.onlostpointercapture = null;
                    reset();
                };
                wedge.onlostpointercapture = cleanup;
                wedge.onpointermove = event => {
                    const dest = target(event);
                    if (dest) {
                        count.textContent = t('designer.act') + ' ' + dest.act;
                        caption.textContent = draft.subplots[dest.subplot].slice(0,15);
                    } else reset();
                };
                wedge.onpointerup = event => {
                    cleanup();
                    if (Math.hypot(e.clientX-event.clientX,e.clientY-event.clientY)<5) return edit(row);
                    const dest = target(event);
                    if (dest) move(row,dest.act,dest.subplot);
                };
            };
        });
    });
    const markers = new Map<number,string[]>();
    for (const beat of beats) {
        const major = parseInt(beat.prefix,10);
        const angle = angles.get(major) ?? 0; // SAFE: a 0.xx beat precedes the opening entry
        const titles = markers.get(angle) || [];
        titles.push(beat.prefix+' '+beat.name);
        markers.set(angle,titles);
    }
    markers.forEach((names,angle) => {
        const { x,y } = point(192,angle);
        svg.createSvg('rect', { attr: { x:x-4,y:y-4,width:8,height:8,transform:'rotate(45 '+x+' '+y+')',
            fill:'var(--text-normal)', stroke:'var(--background-primary)' } }).createSvg('title').textContent = names.join('\n');
    });
}
