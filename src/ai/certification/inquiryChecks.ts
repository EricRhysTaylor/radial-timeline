import { ALL_CANONICAL_QUESTIONS } from '../../inquiry/questions/canonicalQuestions';

export const THREADS_ID = 'payoff-abandoned-threads';
export const continuityQuestion = {
    id: 'check-continuity',
    zone: 'setup' as const,
    standardPrompt: 'Where do details about the same event, character, or place contradict each other across scenes? Identify both versions and the scenes where they appear.'
};

export function inquiryQuestion(id: string) {
    if (id === continuityQuestion.id) return continuityQuestion;
    const question = ALL_CANONICAL_QUESTIONS.find(entry => entry.id === id);
    if (!question) throw new Error(`Unknown Inquiry question: ${id}`);
    return question;
}

interface Fault {
    id: string;
    kind: string;
    keywords: string[];
    requireAll?: boolean;
}

// A review aid only. A person checks the findings before publishing results.
export function matchInquiryFaults(questionId: string, faults: Fault[], findings: string[]) {
    const kind = questionId === THREADS_ID ? 'abandoned-thread'
        : questionId === continuityQuestion.id ? 'continuity' : undefined;
    if (!kind) return undefined;
    const matches = faults.filter(fault => fault.kind === kind);
    if (!matches.length) return undefined;
    const texts = findings.map(text => text.toLowerCase());
    return matches.map(({ id, keywords, requireAll }) => ({
        id,
        found: keywords.length > 0 && texts.some(text => {
            const contains = (word: string) => text.includes(word.toLowerCase());
            return requireAll ? keywords.every(contains) : keywords.some(contains);
        })
    }));
}
