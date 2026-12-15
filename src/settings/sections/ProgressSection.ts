import { setTooltip } from '../../utils/domTooltip';
import type { App, Component } from 'obsidian';
import { Setting as ObsidianSetting, Notice, setIcon} from 'obsidian';
import type RadialTimelinePlugin from '../../main';
import { t, getFormattingLocale } from '../../i18n';
import { addHeadingIcon, addWikiLink, applyErtHeaderLayout } from '../wikiLink';
import { getAllScenes } from '../../utils/manuscript';
import type { CompletionEstimate } from '../../services/TimelineMetricsService';
import { STAGE_ORDER } from '../../utils/constants';
import { getActiveBook, getActiveBookTitle, getActiveStageTargetDates } from '../../utils/books';
import { ERT_CLASSES } from '../../ui/classes';
import { IMPACT_FULL, IMPACT_PROGRESS_TICKS } from '../SettingImpact';
import { scheduleCommunityProjectSync } from '../../communityShare/communityShareClient';

type Stage = typeof STAGE_ORDER[number];

/**
 * Creates an inline SVG target tick icon for settings rows.
 * Matches the timeline target tick: line with empty square at end.
 * @param color - Hex color for the tick stroke
 * @param size - Icon size in pixels (default 16)
 */
function createTargetTickIcon(color: string, size = 16): SVGElement {
    const doc = activeDocument;
    const svg = doc.win.createSvg('svg');
    svg.setAttribute('width', String(size));
    svg.setAttribute('height', String(size));
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.classList.add('ert-target-tick-icon');

    // Vertical line (pointing up like the timeline tick)
    const line = doc.win.createSvg('line');
    line.setAttribute('x1', '8');
    line.setAttribute('y1', '14');
    line.setAttribute('x2', '8');
    line.setAttribute('y2', '5');
    line.setAttribute('stroke', color);
    line.setAttribute('stroke-width', '2');

    // Empty square at top (the marker)
    const rect = doc.win.createSvg('rect');
    rect.setAttribute('x', '4');
    rect.setAttribute('y', '1');
    rect.setAttribute('width', '8');
    rect.setAttribute('height', '8');
    rect.setAttribute('fill', 'none');
    rect.setAttribute('stroke', color);
    rect.setAttribute('stroke-width', '2');

    svg.appendChild(line);
    svg.appendChild(rect);

    return svg;
}

/**
 * Creates an inline SVG estimate tick icon for settings rows.
 * Matches the timeline estimated completion tick: line with filled dot at end.
 * @param color - Hex color for the tick stroke
 * @param size - Icon size in pixels (default 16)
 */
function createEstimateTickIcon(color: string, size = 16): SVGElement {
    const doc = activeDocument;
    const svg = doc.win.createSvg('svg');
    svg.setAttribute('width', String(size));
    svg.setAttribute('height', String(size));
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.classList.add('ert-estimate-tick-icon');

    // Vertical line (pointing up)
    const line = doc.win.createSvg('line');
    line.setAttribute('x1', '8');
    line.setAttribute('y1', '14');
    line.setAttribute('x2', '8');
    line.setAttribute('y2', '6');
    line.setAttribute('stroke', color);
    line.setAttribute('stroke-width', '2');

    // Filled circle at top (the dot marker)
    const circle = doc.win.createSvg('circle');
    circle.setAttribute('cx', '8');
    circle.setAttribute('cy', '4');
    circle.setAttribute('r', '3');
    circle.setAttribute('fill', color);
    circle.setAttribute('stroke', color);
    circle.setAttribute('stroke-width', '1');

    svg.appendChild(line);
    svg.appendChild(circle);

    return svg;
}

/**
 * Get the stage color from plugin settings
 */
function getStageColor(plugin: RadialTimelinePlugin, stage: Stage): string {
    return plugin.settings.publishStageColors[stage];
}

/**
 * Check if a date has passed (is overdue)
 */
function isOverdue(dateStr: string | undefined): boolean {
    if (!dateStr) return false;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const targetDate = new Date(dateStr + 'T00:00:00');
    return !isNaN(targetDate.getTime()) && targetDate < today;
}

/**
 * Validate stage target dates ordering.
 * Returns error message if validation fails, null if valid.
 */
function validateStageOrder(plugin: RadialTimelinePlugin, stage: Stage, newDate: string): string | null {
    const dates = getActiveStageTargetDates(plugin.settings);
    const stageIndex = STAGE_ORDER.indexOf(stage);
    const newDateObj = new Date(newDate + 'T00:00:00');

    // Check earlier stages - their dates should be before this one
    for (let i = 0; i < stageIndex; i++) {
        const earlierStage = STAGE_ORDER[i];
        const earlierDateStr = dates[earlierStage];
        if (earlierDateStr) {
            const earlierDate = new Date(earlierDateStr + 'T00:00:00');
            if (!isNaN(earlierDate.getTime()) && newDateObj <= earlierDate) {
                return t('ui.progressSection.stageMustBeAfter', { stage, otherStage: earlierStage, date: earlierDateStr });
            }
        }
    }

    // Check later stages - their dates should be after this one
    for (let i = stageIndex + 1; i < STAGE_ORDER.length; i++) {
        const laterStage = STAGE_ORDER[i];
        const laterDateStr = dates[laterStage];
        if (laterDateStr) {
            const laterDate = new Date(laterDateStr + 'T00:00:00');
            if (!isNaN(laterDate.getTime()) && newDateObj >= laterDate) {
                return t('ui.progressSection.stageMustBeBefore', { stage, otherStage: laterStage, date: laterDateStr });
            }
        }
    }

    return null;
}


// Keep milestone messages behind a disclosure. Loading a book must never
// write a preference or force the forecast open for the next book.
function milestoneMessages() {
    return {
        press: [
            { title: t('ui.progressSection.pressCelebration1Title'), subtitle: t('ui.progressSection.pressCelebration1Subtitle') },
            { title: t('ui.progressSection.pressCelebration2Title'), subtitle: t('ui.progressSection.pressCelebration2Subtitle') },
            { title: t('ui.progressSection.pressCelebration3Title'), subtitle: t('ui.progressSection.pressCelebration3Subtitle') },
            { title: t('ui.progressSection.pressCelebration4Title'), subtitle: t('ui.progressSection.pressCelebration4Subtitle') },
            { title: t('ui.progressSection.pressCelebration5Title'), subtitle: t('ui.progressSection.pressCelebration5Subtitle') },
            { title: t('ui.progressSection.pressCelebration6Title'), subtitle: t('ui.progressSection.pressCelebration6Subtitle') },
            { title: t('ui.progressSection.pressCelebration7Title'), subtitle: t('ui.progressSection.pressCelebration7Subtitle') },
            { title: t('ui.progressSection.pressCelebration8Title'), subtitle: t('ui.progressSection.pressCelebration8Subtitle') },
        ],
        zero: [
            { title: t('ui.progressSection.zeroCelebration1Title'), subtitle: t('ui.progressSection.zeroCelebration1Subtitle') },
            { title: t('ui.progressSection.zeroCelebration2Title'), subtitle: t('ui.progressSection.zeroCelebration2Subtitle') },
            { title: t('ui.progressSection.zeroCelebration3Title'), subtitle: t('ui.progressSection.zeroCelebration3Subtitle') },
            { title: t('ui.progressSection.zeroCelebration4Title'), subtitle: t('ui.progressSection.zeroCelebration4Subtitle') },
            { title: t('ui.progressSection.zeroCelebration5Title'), subtitle: t('ui.progressSection.zeroCelebration5Subtitle') },
            { title: t('ui.progressSection.zeroCelebration6Title'), subtitle: t('ui.progressSection.zeroCelebration6Subtitle') },
            { title: t('ui.progressSection.zeroCelebration7Title'), subtitle: t('ui.progressSection.zeroCelebration7Subtitle') },
            { title: t('ui.progressSection.zeroCelebration8Title'), subtitle: t('ui.progressSection.zeroCelebration8Subtitle') },
        ],
        author: [
            { title: t('ui.progressSection.authorCelebration1Title'), subtitle: t('ui.progressSection.authorCelebration1Subtitle') },
            { title: t('ui.progressSection.authorCelebration2Title'), subtitle: t('ui.progressSection.authorCelebration2Subtitle') },
            { title: t('ui.progressSection.authorCelebration3Title'), subtitle: t('ui.progressSection.authorCelebration3Subtitle') },
            { title: t('ui.progressSection.authorCelebration4Title'), subtitle: t('ui.progressSection.authorCelebration4Subtitle') },
            { title: t('ui.progressSection.authorCelebration5Title'), subtitle: t('ui.progressSection.authorCelebration5Subtitle') },
            { title: t('ui.progressSection.authorCelebration6Title'), subtitle: t('ui.progressSection.authorCelebration6Subtitle') },
            { title: t('ui.progressSection.authorCelebration7Title'), subtitle: t('ui.progressSection.authorCelebration7Subtitle') },
            { title: t('ui.progressSection.authorCelebration8Title'), subtitle: t('ui.progressSection.authorCelebration8Subtitle') },
        ],
        house: [
            { title: t('ui.progressSection.houseCelebration1Title'), subtitle: t('ui.progressSection.houseCelebration1Subtitle') },
            { title: t('ui.progressSection.houseCelebration2Title'), subtitle: t('ui.progressSection.houseCelebration2Subtitle') },
            { title: t('ui.progressSection.houseCelebration3Title'), subtitle: t('ui.progressSection.houseCelebration3Subtitle') },
            { title: t('ui.progressSection.houseCelebration4Title'), subtitle: t('ui.progressSection.houseCelebration4Subtitle') },
            { title: t('ui.progressSection.houseCelebration5Title'), subtitle: t('ui.progressSection.houseCelebration5Subtitle') },
            { title: t('ui.progressSection.houseCelebration6Title'), subtitle: t('ui.progressSection.houseCelebration6Subtitle') },
            { title: t('ui.progressSection.houseCelebration7Title'), subtitle: t('ui.progressSection.houseCelebration7Subtitle') },
            { title: t('ui.progressSection.houseCelebration8Title'), subtitle: t('ui.progressSection.houseCelebration8Subtitle') },
        ],
    };
}

export function renderCompletionEstimatePreview(params: {
    app: App;
    plugin: RadialTimelinePlugin;
    containerEl: HTMLElement;
    scope: Component;
}): void {
    const { app, plugin, containerEl, scope } = params;
    const panel = containerEl.createDiv({ cls: 'ert-stage-progress', attr: { 'data-preview': 'completion' } });
    let disposed = false;
    scope.register(() => { disposed = true; });
    const formatDate = (date: Date) => new Intl.DateTimeFormat(getFormattingLocale(), {
        year: 'numeric', month: 'short', day: 'numeric'
    }).format(date);

    function summary(title: string, note?: string, icon?: string, details?: HTMLDetailsElement): void {
        const row = details
            ? details.createEl('summary', { cls: 'ert-stage-progress__row' })
            : panel.createDiv({ cls: 'ert-stage-progress__row' });
        if (icon) setIcon(row.createSpan({ attr: { 'aria-hidden': 'true' } }), icon);
        row.createSpan({ cls: 'ert-stage-progress__title', text: title });
        if (note) row.createSpan({ cls: 'ert-stage-progress__note', text: note });
        if (details) setIcon(row.createSpan({ cls: 'ert-stage-progress__arrow', attr: { 'aria-hidden': 'true' } }), 'chevron-right');
    }

    function milestone(type?: string): void {
        const stage = type === 'book-complete' || type === 'stage-press-complete' ? 'press'
            : type === 'stage-house-complete' ? 'house'
            : type === 'stage-author-complete' ? 'author'
            : type === 'stage-zero-complete' ? 'zero' : null;
        if (!stage) {
            summary(t('ui.progressSection.completeScenesHint'));
            return;
        }
        const titles = {
            press: t('ui.progressSection.bookCompleteHeading'),
            house: t('ui.progressSection.houseCompleteTitle'),
            author: t('ui.progressSection.authorCompleteTitle'),
            zero: t('ui.progressSection.zeroCompleteTitle'),
        };
        const details = panel.createEl('details');
        summary(titles[stage], undefined, 'circle-check', details);
        const messages = milestoneMessages()[stage];
        const message = messages[Math.floor(Math.random() * messages.length)];
        details.createDiv({ cls: 'ert-stage-progress__detail', text: message.title + ' ' + message.subtitle });
    }

    function renderEstimate(estimate: CompletionEstimate): void {
        const { stage, total, remaining, date, rate, lastProgressDate, windowDays, lastKnownPaceEnd } = estimate;
        const title = t('ui.progressSection.stageCount', { stage, completed: total - remaining, total });
        const last = lastProgressDate && lastProgressDate.getTime() <= Date.now()
            ? t('ui.progressSection.lastCompletion', { date: formatDate(lastProgressDate) })
            : undefined;
        // Fewer than two dated completions ever: no pace to project.
        if (!date || rate <= 0) {
            summary(title, last ?? t('ui.progressSection.paceHint', { days: windowDays }));
            return;
        }
        // Too few or too old completions still project, on the last known
        // pace, with the projected months in the stale colour.
        const lastKnownPace = estimate.labelText === '?';
        summary(title, lastKnownPace ? last : t('ui.progressSection.forecastDate', { date: formatDate(date) }));
        const paceRate = rate.toLocaleString(getFormattingLocale(), { maximumFractionDigits: 1 });
        // A quiet window's pace belongs to the 30 days before the last completion.
        const pace = lastKnownPaceEnd
            ? t('ui.progressSection.paceBefore', {
                remaining, rate: paceRate, days: windowDays, date: new Intl.DateTimeFormat(getFormattingLocale(), {
                    month: 'short', day: 'numeric',
                    ...(lastKnownPaceEnd.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }),
                }).format(lastKnownPaceEnd),
            })
            : t('ui.progressSection.pace', { remaining, rate: paceRate, days: windowDays });
        const paceNote = lastKnownPace ? t('ui.progressSection.lastKnownPace') : last;
        panel.createDiv({ cls: 'ert-stage-progress__detail', text: paceNote ? pace + ' · ' + paceNote : pace });
        renderMonthlyProjection(panel.createDiv({ cls: 'ert-completion-projection' }), estimate);
    }

    async function load(): Promise<void> {
        summary(t('ui.progressSection.loadingEstimates'));
        try {
            // Timeline data can belong to a saga or the previous book. Read the
            // active folder and discard requests from a replaced settings section.
            const scenes = await getAllScenes(app, plugin);
            if (disposed) return;
            panel.empty();
            if (!scenes.length) {
                summary(t('ui.progressSection.createScenesHint'));
                return;
            }
            const estimate = plugin.calculateCompletionEstimate(scenes);
            if (estimate) renderEstimate(estimate);
            else milestone(plugin.milestonesService.detectMilestone(scenes)?.type);
        } catch (error) {
            if (disposed) return;
            panel.empty();
            summary(t('ui.progressSection.estimateError'), undefined, 'triangle-alert');
            console.error('Completion estimate preview error', error);
        }
    }
    void load();

    function renderMonthlyProjection(container: HTMLElement, estimate: CompletionEstimate): void {
        if (!estimate.date || estimate.rate <= 0) return;

        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const targetDate = estimate.date;
        // Use the forecast date itself. Rounding a weekly pace independently
        // each month can finish the table early or leave it short of 100%.
        const calendarDay = (date: Date) => Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
        const duration = calendarDay(targetDate) - calendarDay(today);

        // Get the active book's stage target dates for markers
        const stageTargetDates = getActiveStageTargetDates(plugin.settings);

        let remaining = estimate.remaining;
        let cumulative = estimate.total - estimate.remaining;
        interface MonthData {
            month: string;
            added: number;
            cumulative: number;
            isLast: boolean;
            stageTargets: { stage: Stage; date: Date; isOverdue: boolean }[];
        }
        const months: MonthData[] = [];

        // Start from current month
        let current = new Date(today.getFullYear(), today.getMonth(), 1);
        const maxMonths = 24; // Limit to 2 years

        for (let i = 0; i < maxMonths && remaining > 0; i++) {
            const monthStart = new Date(current);
            const monthEnd = new Date(current.getFullYear(), current.getMonth() + 1, 0);

            const elapsed = calendarDay(monthEnd) - calendarDay(today);
            const scenesThisMonth = elapsed >= duration ? remaining
                : Math.floor(estimate.remaining * elapsed / duration) - (estimate.remaining - remaining);

            if (scenesThisMonth > 0 || i === 0) {
                remaining -= scenesThisMonth;
                cumulative += scenesThisMonth;

                // Find stage targets that fall within this month
                const stageTargets: { stage: Stage; date: Date; isOverdue: boolean }[] = [];
                for (const stage of STAGE_ORDER) {
                    const dateStr = stageTargetDates[stage];
                    if (!dateStr) continue;
                    try {
                        const stageDate = new Date(dateStr + 'T00:00:00');
                        if (isNaN(stageDate.getTime())) continue;
                        if (stageDate >= monthStart && stageDate <= monthEnd) {
                            stageTargets.push({ stage, date: stageDate, isOverdue: stageDate < today });
                        }
                    } catch { /* skip unparsable stage dates */ }
                }

                const monthFormatter = new Intl.DateTimeFormat(getFormattingLocale(), { month: 'short' });
                const shortYear = String(monthStart.getFullYear()).slice(-2);
                months.push({
                    month: `${monthFormatter.format(monthStart)} '${shortYear}`,
                    added: scenesThisMonth,
                    cumulative: Math.min(cumulative, estimate.total),
                    isLast: remaining <= 0 || monthEnd >= targetDate,
                    stageTargets
                });
            }

            if (monthEnd >= targetDate) break;
            current = new Date(current.getFullYear(), current.getMonth() + 1, 1);
        }

        // Render the projection table
        if (months.length === 0) return;

        const dateFormatter = new Intl.DateTimeFormat(getFormattingLocale(), { month: 'short', day: 'numeric' });

        // Every +N is projected, this month's too, so every row takes the
        // pace's stale colour. Scenes already completed this month are in the
        // bar and named in this month's tooltip.
        const staleRow = estimate.staleness === 'fresh' ? null : estimate.staleness;
        const completedThisMonth = estimate.completedThisMonth ?? 0;
        months.forEach((m, index) => {
            const hasTargets = m.stageTargets.length > 0;
            const rowClasses = [
                'ert-completion-projection-row',
                m.isLast ? 'ert-completion-projection-final' : '',
                staleRow ? `ert-completion-projection-${staleRow}` : '',
                hasTargets ? 'ert-completion-projection-has-target' : ''
            ].filter(Boolean).join(' ');

            const row = container.createDiv({ cls: rowClasses });

            // Month cell with target markers
            const monthCell = row.createSpan({ cls: 'ert-completion-projection-month' });
            monthCell.createSpan({ text: m.month });

            // Add target markers for this month
            if (hasTargets) {
                const markersContainer = monthCell.createSpan({ cls: 'ert-completion-target-markers' });
                for (const target of m.stageTargets) {
                    const stageColor = getStageColor(plugin, target.stage);
                    const displayColor = target.isOverdue ? 'var(--rt-color-due)' : stageColor;
                    const marker = markersContainer.createSpan({ cls: 'ert-completion-target-marker' });
                    marker.setCssStyles({ backgroundColor: displayColor });

                    // Tooltip with stage and date (Obsidian's styled tooltip)
                    const tooltipText = target.isOverdue
                        ? t('ui.progressSection.stageTargetOverdueTooltip', { stage: target.stage, date: dateFormatter.format(target.date) })
                        : t('ui.progressSection.stageTargetTooltip', { stage: target.stage, date: dateFormatter.format(target.date) });
                    setTooltip(marker, tooltipText, { placement: 'top' });
                }
            }

            const added = row.createSpan({ cls: 'ert-completion-projection-added', text: `+${m.added}` });
            const addedLabel = t('ui.progressSection.projectionAddedTooltip', { added: m.added, done: m.cumulative, total: estimate.total });
            const doneLabel = index === 0 && completedThisMonth > 0
                ? ' · ' + t('ui.progressSection.projectionCompletedThisMonth', { count: completedThisMonth })
                : '';
            setTooltip(added, addedLabel + doneLabel, { placement: 'top' });

            const percent = m.cumulative === estimate.total ? 100 : Math.floor(m.cumulative / estimate.total * 100);
            const progressContainer = row.createSpan({ cls: 'ert-completion-projection-progress' });
            const track = progressContainer.createSpan({ cls: 'ert-completion-projection-track' });
            const progressBar = track.createSpan({
                cls: staleRow ? `ert-completion-projection-bar ert-completion-bar-${staleRow}` : 'ert-completion-projection-bar',
            });
            progressBar.setCssStyles({ width: `${percent}%` });
            progressContainer.createSpan({ cls: 'ert-completion-projection-percent', text: `${percent}%` });
        });

        // The table stops at two years; say what is left past it.
        if (remaining > 0) {
            container.createDiv({
                cls: 'ert-completion-projection-beyond',
                text: t('ui.progressSection.projectionBeyond', {
                    remaining, month: months[months.length - 1].month, date: formatDate(targetDate),
                }),
            });
        }
    }

}

export function renderProgressSection(params: {
    /** Owns this render's listeners; the settings tab re-renders the section when the active book changes. */
    scope: Component;
    plugin: RadialTimelinePlugin;
    containerEl: HTMLElement;
}): void {
    const { scope, plugin, containerEl } = params;
    containerEl.classList.add(ERT_CLASSES.STACK);

    const progressHeading = new ObsidianSetting(containerEl)
        .setName(t('settings.progress.heading'))
        .setHeading();
    addHeadingIcon(progressHeading, 'activity');
    addWikiLink(progressHeading, 'Settings-Core#progress-and-status');
    applyErtHeaderLayout(progressHeading);
    renderCompletionEstimatePreview({ app: plugin.app, plugin, containerEl, scope });

    const stackEl = containerEl.createDiv({ cls: ERT_CLASSES.STACK });

    // --- Stage Target Dates (per book: read/write the ACTIVE book's profile) ---
    // Create target date settings for each progress stage (Zero, Author, House, Press)
    const stageDescriptions: Record<Stage, string> = {
        Zero: t('ui.progressSection.stageDescZero'),
        Author: t('ui.progressSection.stageDescAuthor'),
        House: t('ui.progressSection.stageDescHouse'),
        Press: t('ui.progressSection.stageDescPress')
    };

    stackEl.createDiv({
        cls: 'setting-item-description',
        text: t('ui.progressSection.targetDatesPerBook', { title: getActiveBookTitle(plugin.settings) })
    });

    for (const stage of STAGE_ORDER) {
        const stageColor = getStageColor(plugin, stage);
        const currentDateStr = getActiveStageTargetDates(plugin.settings)[stage];
        const overdue = isOverdue(currentDateStr);
        const displayColor = overdue ? '#d05e5e' : stageColor;

        const setting = new ObsidianSetting(stackEl)
            .setDesc(stageDescriptions[stage])
            .addText(text => {
                text.inputEl.type = 'date';
                text.inputEl.addClass('ert-input--md');
                text.setValue(currentDateStr || '');

                // Apply overdue styling
                if (overdue) {
                    text.inputEl.addClass('ert-setting-input-overdue');
                }

                text.onChange(() => {
                    text.inputEl.removeClass('ert-setting-input-error');
                    text.inputEl.removeClass('ert-setting-input-overdue');
                });

                scope.registerDomEvent(text.inputEl, 'keydown', (evt: KeyboardEvent) => {
                    if (evt.key === 'Enter') {
                        evt.preventDefault();
                        text.inputEl.blur();
                    }
                });

                const handleBlur = async () => {
                    const value = text.getValue();

                    // Target dates live on the ACTIVE book's profile.
                    const activeBook = getActiveBook(plugin.settings);
                    if (!activeBook) return;
                    if (!activeBook.stageTargetDates) {
                        activeBook.stageTargetDates = {};
                    }

                    if (!value) {
                        activeBook.stageTargetDates[stage] = undefined;
                        text.inputEl.removeClass('ert-setting-input-error');
                        text.inputEl.removeClass('ert-setting-input-overdue');
                        await plugin.saveSettings();
                        plugin.onSettingChanged(IMPACT_PROGRESS_TICKS); // Tier 2: target date tick marks on timeline
                        // Target dates ride to the website with project sync —
                        // throttled so a burst of edits lands as one push.
                        void scheduleCommunityProjectSync(plugin);
                        // Update icon color
                        const icon = setting.nameEl.querySelector('.ert-target-tick-icon');
                        if (icon) {
                            icon.remove();
                            const newIcon = createTargetTickIcon(stageColor);
                            setting.nameEl.insertBefore(newIcon, setting.nameEl.firstChild);
                        }
                        return;
                    }

                    // Validate stage ordering
                    const validationError = validateStageOrder(plugin, stage, value);
                    if (validationError) {
                        new Notice(validationError);
                        text.inputEl.addClass('ert-setting-input-error');
                        text.setValue(activeBook.stageTargetDates[stage] || ''); // SAFE: an unset target date renders as an empty date field, which is also how the author clears it
                        return;
                    }

                    activeBook.stageTargetDates[stage] = value;
                    text.inputEl.removeClass('ert-setting-input-error');

                    // Check if now overdue and update styling
                    const nowOverdue = isOverdue(value);
                    if (nowOverdue) {
                        text.inputEl.addClass('ert-setting-input-overdue');
                    } else {
                        text.inputEl.removeClass('ert-setting-input-overdue');
                    }

                    // Update icon color
                    const icon = setting.nameEl.querySelector('.ert-target-tick-icon');
                    if (icon) {
                        icon.remove();
                        const newColor = nowOverdue ? '#d05e5e' : stageColor;
                        const newIcon = createTargetTickIcon(newColor);
                        setting.nameEl.insertBefore(newIcon, setting.nameEl.firstChild);
                    }

                    await plugin.saveSettings();
                    plugin.onSettingChanged(IMPACT_PROGRESS_TICKS); // Tier 2: target date tick marks on timeline
                    void scheduleCommunityProjectSync(plugin);
                };

                scope.registerDomEvent(text.inputEl, 'blur', () => { void handleBlur(); });
            });

        // Create custom name with icon
        setting.nameEl.empty();
        const icon = createTargetTickIcon(displayColor);
        setting.nameEl.appendChild(icon);
        setting.nameEl.appendText(` ${t('ui.progressSection.stageTargetDateName', { stage })}`);

        // Add stage color indicator class
        setting.settingEl.addClass(`ert-stage-target-${stage.toLowerCase()}`);
        if (overdue) {
            setting.settingEl.addClass('ert-stage-target-overdue');
        }
    }

    // --- Show completion estimate ---
    // Estimated completion uses a dot instead of square, different from target ticks
    const estimateToggle = new ObsidianSetting(stackEl)
        .setDesc(t('settings.configuration.showEstimate.desc'))
        .addToggle(toggle => toggle
            .setValue(plugin.settings.showCompletionEstimate ?? true)
            .onChange(async (value) => {
                plugin.settings.showCompletionEstimate = value;
                await plugin.saveSettings();
                plugin.onSettingChanged(IMPACT_FULL); // Tier 3: estimate dot on timeline
            }));

    // Add estimate icon (line with dot at end, like the estimated completion tick)
    estimateToggle.nameEl.empty();
    const estimateIcon = createEstimateTickIcon(getStageColor(plugin, 'Press'));
    estimateToggle.nameEl.appendChild(estimateIcon);
    estimateToggle.nameEl.appendText(` ${t('settings.configuration.showEstimate.name')}`);

    // --- Zero draft mode toggle ---
    const zeroStageColor = getStageColor(plugin, 'Zero');
    const zeroDraftSetting = new ObsidianSetting(stackEl)
        .setName(t('ui.progressSection.zeroDraftModeName'))
        .setDesc(t('ui.progressSection.zeroDraftModeDesc'))
        .addToggle(toggle => toggle
            .setValue(plugin.settings.enableZeroDraftMode ?? false)
            .onChange(async (value) => {
                plugin.settings.enableZeroDraftMode = value;
                await plugin.saveSettings();
                zeroDraftSetting.settingEl.toggleClass('is-enabled', value);
                // Zero-draft mode syncs to the active book's website shell.
                void scheduleCommunityProjectSync(plugin);
            }));

    // Dashed frame in the Zero stage color; tinted while the mode is on.
    zeroDraftSetting.settingEl.addClass('ert-zero-draft-setting');
    zeroDraftSetting.settingEl.setCssProps({ '--ert-zero-draft-color': zeroStageColor });
    zeroDraftSetting.settingEl.toggleClass('is-enabled', plugin.settings.enableZeroDraftMode ?? false); // SAFE: an unset setting is off, its default

}
