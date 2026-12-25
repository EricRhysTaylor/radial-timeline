import type { TimelineItem } from '../types';
import type { PositionInfo } from '../renderer/utils/SceneLayout';
import { previewSceneRanges, PREVIEW_GAP_THRESHOLD_MS, PREVIEW_GAP_WEIGHT_MS } from './compressedPreviewModel';
import { buildCompressedTimeScale } from './compressedTimeScale';

/** Input follows Chronologue's display order, including the undated followers of each anchor. */
export function compressedRingLayout(items: TimelineItem[], startAngle: number, endAngle: number) {
    const { ranges } = previewSceneRanges(items);
    const fullSpan = endAngle - startAngle;
    let scale = buildCompressedTimeScale(ranges, {
        startAngle, endAngle: endAngle - 1e-6,
        gapThresholdMs: PREVIEW_GAP_THRESHOLD_MS, compressedGapMs: PREVIEW_GAP_WEIGHT_MS,
    });
    if (!scale) return null;
    // Long gaps share at most one third of the proportional time budget when
    // there is other elapsed time to show. Keep the 14-day cap for sparse
    // timelines where every interval is a long gap.
    const longGaps = scale.segments.filter(segment => segment.compressed);
    const activeTime = scale.segments.filter(segment => !segment.compressed)
        .reduce((sum, segment) => sum + segment.endMs - segment.startMs, 0);
    if (longGaps.length && activeTime > 0) {
        const gapWeight = Math.min(PREVIEW_GAP_WEIGHT_MS, activeTime / (2 * longGaps.length));
        scale = buildCompressedTimeScale(ranges, {
            startAngle, endAngle: endAngle - 1e-6,
            gapThresholdMs: PREVIEW_GAP_THRESHOLD_MS, compressedGapMs: gapWeight,
        })!;
    }
    const positions = new Map<number, PositionInfo>();
    // Keep undated scenes beside their anchors in the supplied Chronologue
    // sequence. Only actual dates contribute time or define a calendar tick.
    const angles = new Map(scale.ranges.map(range => [range.id, (range.startAngle + range.endAngle) / 2]));
    const dated: Array<{ angle: number; indices: number[] }> = [];
    const leading: number[] = [];
    items.forEach((item, index) => {
        const angle = item.path ? angles.get(item.path) : undefined;
        if (angle === undefined) (dated.at(-1)?.indices ?? leading).push(index);
        else dated.push({ angle, indices: [index] });
    });
    const clusters: Array<{ angle: number; members: typeof dated; undated: number }> = [];
    for (const entry of dated.sort((a, b) => a.angle - b.angle)) {
        const last = clusters.at(-1);
        if (last && Math.abs(last.angle - entry.angle) < 1e-10) {
            last.members.push(entry);
            last.undated += entry.indices.length - 1;
        } else {
            clusters.push({ angle: entry.angle, members: [entry], undated: entry.indices.length - 1 });
        }
    }
    // Each undated slot gets at most one ordinary scene width. Share the
    // remaining span by elapsed time and map the overlays to the same edges.
    const undatedCount = items.length - dated.length;
    const slot = Math.min(fullSpan / items.length, 0.025);
    const datedSpan = fullSpan - undatedCount * slot;
    const minimum = Math.min(datedSpan * 0.3 / dated.length, 0.025);
    const remaining = datedSpan - minimum * dated.length;
    const boundaries = [startAngle, ...clusters.slice(1).map(c => c.angle), endAngle];
    const mapped = [startAngle + leading.length * slot];
    clusters.forEach((cluster, i) => {
        const weight = (boundaries[i + 1] - boundaries[i]) / fullSpan;
        mapped.push(mapped[i] + minimum * cluster.members.length + slot * cluster.undated + remaining * weight);
    });
    mapped[mapped.length - 1] = endAngle;
    const mapAngle = (angle: number) => {
        const i = Math.max(0, Math.min(clusters.length - 1, boundaries.findIndex((edge, index) => index > 0 && angle <= edge) - 1));
        const span = boundaries[i + 1] - boundaries[i];
        return mapped[i] + (mapped[i + 1] - mapped[i]) * (span ? (angle - boundaries[i]) / span : 0);
    };
    const angleAt = (time: number) => {
        const segments = scale.segments;
        const clamped = Math.min(segments[segments.length - 1].endMs, Math.max(segments[0].startMs, time));
        return mapAngle(scale.angleAt(clamped) ?? startAngle);
    };
    const place = (index: number, start: number, end: number) => {
        positions.set(index, { startAngle: start, endAngle: end, angularSize: end - start });
    };
    leading.forEach((index, n) => place(index, startAngle + n * slot, startAngle + (n + 1) * slot));
    clusters.forEach((cluster, i) => {
        const width = (mapped[i + 1] - mapped[i] - cluster.undated * slot) / cluster.members.length;
        let edge = mapped[i];
        cluster.members.forEach(({ indices }, n) => {
            indices.forEach((index, j) => {
                const last = n === cluster.members.length - 1 && j === indices.length - 1;
                const next = last ? mapped[i + 1] : edge + (j === 0 ? width : slot);
                place(index, edge, next);
                edge = next;
            });
        });
    });
    return { positions, scale, angleAt, mapAngle, undatedCount };
}
