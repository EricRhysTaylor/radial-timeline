/*
 * Radial Timeline Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 *
 * A problem with the author's Inquiry sources (a missing scene summary, a
 * missing or empty source note, nothing selected). Settings → AI shows it
 * on the Inquiry card with links to fix it. Any other error is shown as an
 * error. The type decides which is which, never the message text, which is
 * translated.
 */

export type InquiryCorpusSetupReason =
    | 'summary-missing'
    | 'scene-missing'
    | 'source-missing'
    | 'source-no-body'
    | 'no-evidence'
    | 'corpus-file-missing';

export class InquiryCorpusSetupError extends Error {
    readonly reason: InquiryCorpusSetupReason;

    constructor(reason: InquiryCorpusSetupReason, message: string) {
        super(message);
        this.name = 'InquiryCorpusSetupError';
        this.reason = reason;
    }
}

export function isInquiryCorpusSetupError(error: unknown): error is InquiryCorpusSetupError {
    return error instanceof InquiryCorpusSetupError;
}
