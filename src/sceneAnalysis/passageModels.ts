/** Explicit passage-only choices. The primary Pulse selection stays independent. */
export const passageModels = [
    { choice: 'haiku', name: 'Haiku', provider: 'anthropic', id: 'claude-haiku-5-5' },
    { choice: 'luna', name: 'Luna', provider: 'openai', id: 'gpt-6-luna' },
    { choice: 'hydrogen', name: 'Hydrogen', provider: 'google', id: 'gemini-4-hydrogen' }
] as const;

export type PassageChoice = 'script' | 'pulse' | typeof passageModels[number]['choice'];

/** Unknown or retired preferences must never opt a run into an AI request. */
export function passageChoice(value: unknown): PassageChoice {
    if (value === 'pulse') return value;
    return passageModels.find(model => model.choice === value)?.choice ?? 'script';
}
