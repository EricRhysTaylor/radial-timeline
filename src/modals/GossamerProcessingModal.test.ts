import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

describe('GossamerProcessingModal progress UX', () => {
    const source = readFileSync(resolve(process.cwd(), 'src/modals/GossamerProcessingModal.ts'), 'utf8');

    it('records one shared duration and is timed by the command, not by manuscript size', () => {
        expect(source).toContain('this.plugin.settings.gossamerLastRunTiming');
        expect(source).toContain('public apiCallStarted(estimateMs: number)');
        expect(source).toContain('this.getProgressSimulator().start(estimateMs)');
        expect(source).not.toContain('apiCallManuscriptWords');
        expect(source).not.toContain('gossamerLastRunMsBySignal');
    });

    it('fills to 100% only once the results are saved', () => {
        const received = source.slice(source.indexOf('public apiCallSuccess()'), source.indexOf('private async persistLastRunDuration'));
        expect(received).not.toContain('progressSimulator.complete()');
        expect(received).not.toContain("'100%'");
        const saved = source.slice(source.indexOf('public completeProcessing('), source.indexOf('public showRateLimitWarning('));
        expect(saved).toContain('progressSimulator.complete()');
    });

    it('does not use manuscript-size heuristics for the progress bar', () => {
        expect(source).not.toContain('tokenSeconds');
        expect(source).not.toContain('sceneSeconds');
        expect(source).not.toContain('beatSeconds');
    });
});

describe('Gossamer Stop while the confirm question is open', () => {
    it('stops a run whose answer has not come back', async () => {
        const { resolveGossamerStop } = await import('./GossamerProcessingModal');
        expect(resolveGossamerStop({ confirmed: true, processing: true, answerArrived: false })).toBe('stop');
    });

    it('keeps the scores when the answer arrived before the author confirmed', async () => {
        const { resolveGossamerStop } = await import('./GossamerProcessingModal');
        expect(resolveGossamerStop({ confirmed: true, processing: true, answerArrived: true })).toBe('too-late');
    });

    it('does nothing when the author keeps it running or the run already ended', async () => {
        const { resolveGossamerStop } = await import('./GossamerProcessingModal');
        expect(resolveGossamerStop({ confirmed: false, processing: true, answerArrived: false })).toBe('ignore');
        expect(resolveGossamerStop({ confirmed: true, processing: false, answerArrived: false })).toBe('ignore');
    });

    it('the modal checks the answer after the confirm, and the answer sets the flag', () => {
        const source = readFileSync(resolve(process.cwd(), 'src/modals/GossamerProcessingModal.ts'), 'utf8');
        const stop = source.slice(source.indexOf('private async requestStop'), source.indexOf('public setRunModel'));
        expect(stop.indexOf('answerArrived: this.answerArrived')).toBeGreaterThan(stop.indexOf('await confirmWithErtModal'));
        const success = source.slice(source.indexOf('public apiCallSuccess()'), source.indexOf('private async persistLastRunDuration'));
        expect(success).toContain('this.answerArrived = true');
    });
});

describe('GossamerProcessingModal error presentation', () => {
    const source = readFileSync(resolve(process.cwd(), 'src/modals/GossamerProcessingModal.ts'), 'utf8');

    it('renders errors as one icon-led paragraph instead of separate lines', () => {
        expect(source).toContain('setIcon(icon, \'alert-triangle\')');
        expect(source).toContain('ert-gossamer-proc-error-summary');
        expect(source).toContain('ert-gossamer-proc-error-copy');
        expect(source).toContain('this.errorMessages');
        expect(source).not.toContain('ert-gossamer-proc-error-item');
    });

    async function errorWindow() {
        const { GossamerProcessingModal } = await import('./GossamerProcessingModal');
        let shown = '';
        // SAFE: the real error methods, with only the drawn elements supplied.
        const modal = Object.assign(Object.create(GossamerProcessingModal.prototype), {
            errorMessages: [],
            errorListEl: { hasClass: () => false },
            errorMessageEl: { setText: (text: string) => { shown = text; } }
        }) as InstanceType<typeof GossamerProcessingModal>;
        return { modal, shown: () => shown };
    }

    it('shows a failed AI call once, though the run then ends with the same reason', async () => {
        const { modal, shown } = await errorWindow();
        const reason = 'Claude Haiku 5.5 can’t hold this much text for Gossamer.';
        modal.apiCallError(reason);
        modal.addRunFailure(reason);
        expect(shown()).toBe(reason);
    });

    it('keeps the details of an answer that did not match, and says the reason once', async () => {
        const { modal, shown } = await errorWindow();
        modal.apiCallError('No scores were written.');
        modal.addError('Beat 3 is missing.');
        modal.addRunFailure('No scores were written.');
        expect(shown()).toBe('No scores were written. Beat 3 is missing.');
    });

    it('still shows a failure that no step has shown', async () => {
        const { modal, shown } = await errorWindow();
        modal.addRunFailure('The note could not be saved.');
        expect(shown()).toBe('Processing failed: The note could not be saved.');
    });

    it('the run reports its end through that one method', () => {
        const command = readFileSync(resolve(process.cwd(), 'src/GossamerCommands.ts'), 'utf8');
        expect(command).toContain('modal.addRunFailure(errorMsg)');
        expect(command).not.toContain("addError(t('gossamer.notices.processingFailed'");
    });
});

describe('GossamerProcessingModal corpus tokens stat — TokenEstimate contract', () => {
    const source = readFileSync(resolve(process.cwd(), 'src/modals/GossamerProcessingModal.ts'), 'utf8');

    it('routes the Corpus Tokens stat through formatTokenShorthand (no raw .toLocaleString fallback)', () => {
        expect(source).toContain("formatTokenShorthand(info.estimatedTokens)");
        // The old raw render path is gone — it would have rendered ~0
        // when an upstream change produced 0 or unavailable.
        expect(source).not.toContain('`~${info.estimatedTokens.toLocaleString()}`');
    });

    it('declares ManuscriptInfo.estimatedTokens as the canonical TokenEstimate union', () => {
        expect(source).toContain("estimatedTokens: TokenEstimate;");
        expect(source).toContain("import { formatTokenShorthand, type TokenEstimate } from '../ai/estimates'");
    });
});

describe('formatTokenShorthand — invariant when surfacing as Corpus Tokens', () => {
    // Behavioral guard: the canonical formatter must never render a fake
    // number when the source is unavailable/pending. Re-asserted here at
    // the modal layer so a regression in the formatter would surface as
    // a Gossamer-modal test failure too.
    it('renders em-dash (not ~0) for unavailable', async () => {
        const { formatTokenShorthand } = await import('../ai/estimates');
        const rendered = formatTokenShorthand({ source: 'unavailable' });
        expect(rendered).toBe('—');
        expect(rendered).not.toBe('~0');
        expect(rendered).not.toBe('~0k');
    });

    it('renders em-dash (not ~0) for pending', async () => {
        const { formatTokenShorthand } = await import('../ai/estimates');
        const rendered = formatTokenShorthand({ source: 'pending' });
        expect(rendered).toBe('—');
        expect(rendered).not.toBe('~0');
        expect(rendered).not.toBe('~0k');
    });
});
