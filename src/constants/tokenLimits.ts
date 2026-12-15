import { PROVIDER_CAPS } from '../ai/caps/providerCaps';

// Inquiry requests the full output ceiling. Use these provider bounds only
// until the prepared estimate supplies the selected model's actual limit.
export const PROVIDER_MAX_OUTPUT_TOKENS = {
    google: PROVIDER_CAPS.google.providerMaxOutputTokens,
    anthropic: PROVIDER_CAPS.anthropic.providerMaxOutputTokens,
    openai: PROVIDER_CAPS.openai.providerMaxOutputTokens,
    ollama: PROVIDER_CAPS.ollama.providerMaxOutputTokens
} as const;

