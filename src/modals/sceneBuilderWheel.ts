import { setAccessibleLabel } from '../utils/domTooltip';
import { t } from '../i18n';
import { moveBreak, type BuilderChapter, type BuilderDraft, type BuilderEntry } from './sceneBuilderPlan';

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

// The mark is part of the slice's hit area. Keep the same target for hover, drag and keyboard.
function titleMark(parent: SVGElement, radius: number, angle: number, span: number, size: number) {
    const { x, y } = point(radius,angle);
    parent.createSvg('circle', { cls:'ert-builder-title-mark', attr:{
        cx:x, cy:y, r:Math.min(size, radius * span * .34)
    } });
}

export function drawBuilderWheel(host: HTMLElement, draft: BuilderDraft, rows: BuilderEntry[], beats: { name: string; prefix: string }[],
    chapters: BuilderChapter[], rename: (index: number) => void, commit: (starts: number[]) => void,
    edit: (row: BuilderEntry) => void, move: (row: BuilderEntry, act: number, subplot: number) => void) {
    host.empty();
    const tip = host.createDiv({ cls:'ert-builder-tip' });
    tip.hidden = true;
    const reveal = (title: string, context: string) => {
        tip.empty();
        tip.createEl('strong',{ text:title });
        tip.createDiv({ text:context });
        tip.hidden = false;
    };
    const svg = host.createSvg('svg', { attr: { viewBox: '0 0 480 480' } });
    const outer = chapters.length ? 176 : 195, inner = 78, width = (outer-inner) / draft.subplots.length;
    const span = turn / draft.selectedActs.length;
    const label = (x: number, y: number, cls: string, value: string) => {
        const node = svg.createSvg('text', { cls, attr: { x, y, 'text-anchor': 'middle' } });
        node.textContent = value;
        return node;
    };
    draft.subplots.forEach((_,i) => {
        svg.createSvg('circle', { attr: { cx:240, cy:240, r: outer - (i + .5)*width,
            fill:'none', stroke:plotColor(i), 'stroke-width':width*.94, opacity:.13 } });
    });
    const count = label(240,243,'ert-builder-total',String(rows.length));
    const noun = t(draft.entryKind === 'Sketch' ? 'sceneBuilder.sketches' : 'sceneBuilder.scenes');
    const caption = label(240,268,'ert-builder-caption',noun);
    const reset = () => { tip.hidden = true; count.textContent = String(rows.length); caption.textContent = noun; };
    const show = (row: BuilderEntry, subplot: string) => {
        count.textContent = String(row.number);
        caption.textContent = subplot.length > 15 ? subplot.slice(0,14) + '…' : subplot;
    };
    const angles = new Map<number,number>();
    draft.selectedActs.forEach((act,index) => {
        const start = index * span;
        const p = point(224, start + span/2);
        label(p.x, p.y+5,'ert-builder-act',t('designer.act') + ' ' + act);
        const entries = rows.filter(row => row.act === act);
        const step = span / entries.length;
        entries.forEach((row,i) => {
            const a = start + i * step;
            angles.set(row.number,a);
            const r = outer - row.subplotIndex * width;
            const color = plotColor(row.subplotIndex);
            const gap = Math.min(.009,step*.055);
            const wedge = svg.createSvg('path', { cls:'ert-builder-wedge', attr: {
                tabindex:0, role:'button', fill:color, d:slice(r-width*.96,r-width*.04,a+gap,a+step-gap) } });
            const context = t('designer.act') + ' ' + act + ' · ' + row.subplot;
            const title = row.number + ' ' + row.name;
            setAccessibleLabel(wedge,title + ' · ' + context);
            const middle = r-width/2;
            const wide = step * middle > 48;
            const offset = row.titled && !wide ? Math.min(5,width*.14) : 0;
            if (row.titled) {
                const radius = wide ? middle : r - width*.2;
                titleMark(svg,radius,a+step*(wide ? .19 : .5),step,Math.min(3.5,width*.11));
            }
            if (width >= (offset ? 29 : 15) && step*middle > String(row.number).length*7.5+2) {
                const pos = point(middle-offset, a+step/2);
                label(pos.x,pos.y+4,'ert-builder-digit',String(row.number));
            }
            wedge.onfocus = wedge.onpointerenter = () => {
                show(row,row.subplot);
                reveal(title,context);
            };
            wedge.onblur = wedge.onpointerleave = reset;
            wedge.onkeydown = e => {
                if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); edit(row); }
            };
            wedge.onpointerdown = e => {
                if (!e.isPrimary || e.button !== 0) return;
                e.preventDefault();
                tip.hidden = true;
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
        const { x,y } = point(outer+5,angle);
        svg.createSvg('rect', { attr: { x:x-4,y:y-4,width:8,height:8,transform:'rotate(45 '+x+' '+y+')',
            fill:'var(--text-normal)', stroke:'var(--background-primary)' } }).createSvg('title').textContent = names.join('\n');
    });
    if (chapters.length) chapterBand(svg,rows,angles,chapters,rename,commit,(number,range,title) => {
        reveal(title,range);
        count.textContent = String(number);
        caption.textContent = range;
    },reset);
}

/** Keep the handles mounted during a drag. Angles come from the actual act wedges, not an equal-scene approximation. */
function chapterBand(svg: SVGSVGElement, rows: BuilderEntry[], angles: Map<number,number>, chapters: BuilderChapter[],
    rename: (index: number) => void, commit: (starts: number[]) => void,
    show: (number: number, range: string, title: string) => void, reset: () => void) {
    const edges = rows.map(row => angles.get(row.number)!); // SAFE: the wheel records every row before drawing chapters
    edges.push(turn);
    const original = chapters.map(c => c.start);
    let proposed = original;
    const arcs = svg.createSvg('g');
    const controls = svg.createSvg('g');
    const handles = new Map<number,SVGGElement>();
    const range = (i: number) => {
        const from = rows[proposed[i]].number;
        const to = rows[(proposed[i+1] ?? rows.length)-1].number;
        return from === to ? t('ui.setChapterModal.sceneSingle',{ number:from }) : t('sceneBuilder.rangeLabel',{ from,to });
    };
    function paint() {
        arcs.replaceChildren();
        chapters.forEach((chapter,i) => {
            const start = edges[proposed[i]];
            const end = edges[proposed[i+1] ?? rows.length];
            const gap = Math.min(.009,(end-start)/10);
            const arc = arcs.createSvg('path',{ cls:'ert-builder-chapter',attr:{
                d:slice(187,207,start+gap,end-gap),role:'button',tabindex:0
            } });
            setAccessibleLabel(arc,chapter.title + ' · ' + range(i));
            if (chapter.titled) titleMark(arcs,197,start+(end-start)*.25,end-start,2.8);
            const inspect = () => show(chapter.number,range(i),chapter.title);
            arc.onpointerenter = arc.onfocus = inspect;
            arc.onpointerleave = arc.onblur = reset;
            arc.onclick = () => rename(i);
            arc.onkeydown = event => {
                if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); rename(i); }
            };
            if ((end-start)*197 > 16 + 7*String(chapter.number).length) {
                const p = point(197,(start+end)/2);
                arcs.createSvg('text',{cls:'ert-builder-chapter-number',attr:{x:p.x,y:p.y+4,'text-anchor':'middle'}}).textContent = String(chapter.number);
            }
            const handle = handles.get(i);
            if (handle) {
                const p = point(197,start);
                handle.setAttr('transform','translate('+p.x+' '+p.y+')');
                handle.setAttr('aria-valuenow',String(proposed[i]+1));
            }
        });
    }
    chapters.forEach((chapter,i) => {
        if (!i) return;
        const handle = controls.createSvg('g',{ cls:'ert-builder-break',attr:{
            tabindex:0,role:'slider','aria-valuemin':original[i-1]+2,'aria-valuemax':original[i+1] ?? rows.length
        } });
        handles.set(i,handle);
        handle.createSvg('title').textContent = t('sceneBuilder.boundary',{ title:chapter.title });
        const hit = Math.min(11,Math.max(3,95*Math.min(edges[chapter.start]-edges[chapter.start-1],edges[chapter.start+1]-edges[chapter.start])));
        handle.createSvg('circle',{attr:{r:hit,fill:'transparent'}});
        handle.createSvg('circle',{cls:'ert-builder-grip',attr:{r:Math.min(4.5,hit*.8)}});
        handle.onfocus = handle.onpointerenter = () => show(chapter.number,range(i),chapter.title);
        handle.onblur = handle.onpointerleave = reset;
        handle.onkeydown = event => {
            const delta = ['ArrowLeft','ArrowDown'].includes(event.key) ? -1 : ['ArrowRight','ArrowUp'].includes(event.key) ? 1 : 0;
            if (!delta) return;
            event.preventDefault();
            event.stopPropagation();
            const host = svg.closest('.ert-builder-preview');
            commit(moveBreak(original,rows.length,i,original[i]+delta));
            host?.querySelectorAll<SVGGElement>('.ert-builder-break')[i-1]?.focus();
        };
        handle.onpointerdown = event => {
            if (!event.isPrimary || event.button !== 0) return;
            event.preventDefault();
            handle.setPointerCapture(event.pointerId);
            let previous = edges[original[i]];
            const drag = (e: PointerEvent) => {
                const matrix = svg.getScreenCTM();
                if (!matrix) return;
                const xy = new DOMPoint(e.clientX,e.clientY).matrixTransform(matrix.inverse());
                // Crossing twelve o’clock clamps at the end being dragged.
                const raw = Math.atan2(xy.x-240,240-xy.y);
                const angle = raw + turn*Math.round((previous-raw)/turn);
                previous = angle;
                let nearest = original[i];
                for (let j = original[i-1]+1; j < (original[i+1] ?? rows.length); j++) {
                    if (Math.abs(edges[j]-angle) < Math.abs(edges[nearest]-angle)) nearest = j;
                }
                if (nearest !== proposed[i]) {
                    proposed = moveBreak(original,rows.length,i,nearest);
                    paint();
                }
                show(chapter.number,range(i),chapter.title);
            };
            const clear = () => {
                handle.onpointermove = handle.onpointerup = handle.onlostpointercapture = null;
                reset();
            };
            handle.onpointermove = drag;
            handle.onlostpointercapture = () => { clear(); proposed = original; paint(); };
            handle.onpointerup = e => {
                drag(e);
                clear();
                if (proposed[i] !== original[i]) commit(proposed);
            };
        };
    });
    paint();
}
