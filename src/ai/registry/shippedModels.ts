/**
 * Every cloud model ID and name the plugin has shipped, over every version
 * (taken from this repository's history, 2026-12-24). Older notes carry them in
 * their stamps, so nothing is ever taken out. A new catalog model joins here
 * the day it ships: shippedModels.test.ts fails until it does.
 */
export const SHIPPED_CLOUD_MODELS: readonly string[] = [
    // IDs
    'claude-3-5-sonnet-20240620', 'claude-3-7-sonnet-20250219', 'claude-3-opus-20240229', 'claude-4-opus', 'claude-4-sonnet', 'claude-4.1-opus',
    'claude-fable-5', 'claude-fable-5-1', 'claude-fable-5-2', 'claude-haiku-4', 'claude-haiku-4-5', 'claude-haiku-5-5',
    'claude-opus-4-0', 'claude-opus-4-1', 'claude-opus-4-1-20250805', 'claude-opus-4-20250514', 'claude-opus-4-5-20251101', 'claude-opus-4-6',
    'claude-opus-4-7', 'claude-opus-4-8', 'claude-opus-4.6', 'claude-opus-4.7', 'claude-opus-4.8', 'claude-opus-5',
    'claude-opus-5-5', 'claude-opus-5-6', 'claude-sonnet-4-0', 'claude-sonnet-4-1', 'claude-sonnet-4-20250514', 'claude-sonnet-4-5',
    'claude-sonnet-4-5-20250929', 'claude-sonnet-4-6', 'claude-sonnet-4.5', 'claude-sonnet-4.6', 'claude-sonnet-5', 'claude-sonnet-5-5',
    'claude-sonnet-5-6',
    'chatgpt-4o-latest', 'gpt-4', 'gpt-4-1', 'gpt-4-turbo', 'gpt-4.1', 'gpt-4o',
    'gpt-4o-mini', 'gpt-4o-mini-high', 'gpt-5', 'gpt-5-chat-latest', 'gpt-5-pro', 'gpt-5.1-2025-11-13',
    'gpt-5.1-chat-latest', 'gpt-5.1-latest', 'gpt-5.2-chat-latest', 'gpt-5.2-latest', 'gpt-5.3', 'gpt-5.4',
    'gpt-5.4-2026-03-05', 'gpt-5.4-pro', 'gpt-5.4-pro-2026-03-05', 'gpt-5.5', 'gpt-5.5-2026-04-23', 'gpt-5.5-pro',
    'gpt-5.6', 'gpt-5.6-luna', 'gpt-5.6-sol', 'gpt-5.6-terra', 'gpt-6', 'gpt-6-astra',
    'gpt-6-luna', 'gpt-6-pro', 'gpt-6-sol', 'gpt-6.1-sol', 'gpt-6.2-astra', 'gpt-6.2-sol',
    'o1', 'o1-mini', 'o1-preview', 'o3', 'o4-mini', 'o4-mini-high',
    'gemini-1.0-pro', 'gemini-1.5-flash', 'gemini-1.5-pro', 'gemini-1.5-pro-001', 'gemini-2.0-flash-exp', 'gemini-2.5-flash',
    'gemini-2.5-flash-lite', 'gemini-2.5-pro', 'models/gemini-2.5-pro', 'gemini-3-pro-preview', 'gemini-3.1-pro-preview', 'gemini-3.5-flash',
    'gemini-3.8-flash', 'gemini-4-argon', 'gemini-4-carbon', 'gemini-4-hydrogen', 'gemini-creative', 'gemini-flash-latest',
    'gemini-flash-lite-latest', 'gemini-pro-latest', 'gemini-ultra',
    // Names
    'Claude Fable 5', 'Claude Fable 5.1', 'Claude Fable 5.2', 'Claude Haiku 4', 'Claude Haiku 4.5', 'Claude Haiku 5.5',
    'Claude Opus 4.1', 'Claude Opus 4.5', 'Claude Opus 4.6', 'Claude Opus 4.7', 'Claude Opus 4.8', 'Claude Opus 5',
    'Claude Opus 5.5', 'Claude Opus 5.6', 'Claude Sonnet 4', 'Claude Sonnet 4.5', 'Claude Sonnet 4.6', 'Claude Sonnet 5',
    'Claude Sonnet 5.5', 'Claude Sonnet 5.6',
    'ChatGPT-4o', 'ChatGPT-4o (Latest)', 'GPT-4.1', 'GPT-5', 'GPT-5 (Latest)', 'GPT-5.1',
    'GPT-5.1 (Latest)', 'GPT-5.1 (Nov 2025 build)', 'GPT-5.2', 'GPT-5.2 (Latest)', 'GPT-5.2 Chat (Latest)', 'GPT-5.3',
    'GPT-5.4', 'GPT-5.4 (2026-03-05)', 'GPT-5.4 (snapshot)', 'GPT-5.4 Pro', 'GPT-5.4 Pro (2026-03-05)', 'GPT-5.4 Pro (snapshot)',
    'GPT-5.5', 'GPT-5.5 (2026-04-23)', 'GPT-5.5 (snapshot)', 'GPT-5.6 Luna', 'GPT-5.6 Sol', 'GPT-5.6 Terra',
    'GPT-6 Astra', 'GPT-6 Luna', 'GPT-6 Sol', 'GPT-6.1 Sol', 'GPT-6.2 Astra', 'GPT-6.2 Sol',
    'o4 Mini',
    'Gemini 1.5 Flash', 'Gemini 2.0 Flash Exp', 'Gemini 2.0 Flash Experimental', 'Gemini 2.5 Flash', 'Gemini 2.5 Pro', 'Gemini 3 Flash Preview',
    'Gemini 3 Pro Preview', 'Gemini 3.1 Flash Lite Preview', 'Gemini 3.1 Pro Preview', 'Gemini 3.5 Flash', 'Gemini 3.8 Flash', 'Gemini 4 Argon',
    'Gemini 4 Carbon', 'Gemini 4 Hydrogen', 'Gemini Flash (Latest)', 'Gemini Flash Latest', 'Gemini Flash Lite', 'Gemini Flash Lite (Latest)',
    'Gemini Pro (Latest)', 'Gemini Pro Latest', 'Google 2.5 Pro', 'Google 3.1 Pro Preview', 'Google 3.5 Flash',
];
