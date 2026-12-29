import type { Component } from 'obsidian';
import { getFormattingLocale, t } from '../../i18n';
import { getModelDisplayName } from '../../utils/modelResolver';
import { claudeComparison, checkGroups, modelChecks, type CheckGroup, type CheckTask, type ModelRun } from '../../ai/certification/modelChecks';

const copy = 'settings.ai.modelTests.';

function showDate(cell: HTMLElement, run: Pick<ModelRun, 'tested'>): void {
    const text = new Intl.DateTimeFormat(getFormattingLocale(), {
        day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC'
    }).format(new Date(run.tested));
    cell.createEl('time', { text, attr: { datetime: run.tested } });
}

function showScore(cell: HTMLElement, run: ModelRun, total: number): void {
    if (run.result === null) cell.setText(t(copy + 'incomplete'));
    else if (total === 1) cell.setText(t(copy + (run.result ? 'found' : 'missed')));
    else cell.setText(t(copy + 'count', { count: run.result, total }));
}

/** No credentials or live calls. Compare only like tasks on the same sample. */
export function renderTestTable(parent: HTMLElement, task: CheckTask): void {
    parent.empty();
    if (task === 'claude') {
        const table = parent.createEl('table', { cls: 'ert-ai-model-tests' });
        table.createEl('caption', { cls: 'setting-item-description', text: t(copy + 'claude.guide') });
        const header = table.createEl('thead').createEl('tr');
        for (const key of ['model', 'faults', 'elapsed', 'cost']) {
            header.createEl('th', { text: t(copy + 'claude.' + key), attr: { scope: 'col' } });
        }
        const body = table.createEl('tbody');
        for (const item of claudeComparison) {
            const row = body.createEl('tr');
            row.createEl('th', { text: item.label, attr: { scope: 'row' } });
            row.createEl('td', { text: item.faults.join(' · ') });
            row.createEl('td', { text: t(copy + 'claude.seconds', { count: item.seconds }) });
            row.createEl('td', { text: '$' + item.cost.toFixed(2) });
        }
        const note = parent.createDiv({ cls: 'ert-ai-cost-footnote', text: t(copy + 'claude.sample') + ' ' });
        showDate(note, { tested: '2026-12-21' });
        return;
    }
    const check = modelChecks[task];
    const inquiry = task === 'inquiry';
    const table = parent.createEl('table', { cls: 'ert-ai-model-tests' });
    table.createEl('caption', { cls: 'setting-item-description', text: t(copy + task + '.guide') });
    const header = table.createEl('thead').createEl('tr');
    const titles = [t('settings.ai.modelOverride.name'), t(copy + task + '.metric'),
        t(copy + (inquiry ? 'conflict' : 'tested')), t(copy + 'cost')];
    for (const text of titles) header.createEl('th', { text, attr: { scope: 'col' } });

    const body = table.createEl('tbody');
    for (const run of check.runs) {
        const row = body.createEl('tr');
        row.createEl('th', { text: getModelDisplayName(run.model), attr: { scope: 'row' } });
        const score = row.createEl('td');
        showScore(score, run, check.total);
        const detail = row.createEl('td');
        let spent = run.cost;
        if (inquiry) {
            // The two questions may have been run on different days.
            showDate(score, run);
            const second = modelChecks.continuity.runs.find(r => r.model === run.model);
            if (second) {
                showScore(detail, second, modelChecks.continuity.total);
                showDate(detail, second);
                spent += second.cost;
            } else detail.setText(t(copy + 'untested'));
        } else showDate(detail, run);
        row.createEl('td', { text: `$${spent.toFixed(spent < 0.01 ? 4 : 2)}` });
    }
    parent.createDiv({ cls: 'ert-ai-cost-footnote', text: t(copy + task + '.sample') });
}

export function renderModelTests(parent: HTMLElement, scope: Component, group: CheckGroup): void {
    const label = parent.createEl('label', { cls: 'ert-ai-test-task' });
    label.createSpan({ text: t(copy + group) });
    const pick = label.createEl('select', { cls: 'dropdown ert-input' });
    const tasks = checkGroups[group];
    for (const task of tasks) {
        pick.createEl('option', { text: t(copy + task + '.title'), attr: { value: task } });
    }
    const panel = parent.createDiv();
    scope.registerDomEvent(pick, 'change', () => renderTestTable(panel, tasks[pick.selectedIndex] ?? tasks[0]));
    renderTestTable(panel, tasks[0]);
}
