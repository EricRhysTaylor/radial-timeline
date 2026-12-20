/*
 * Radial Timeline Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under a Source-Available, Non-Commercial License. See LICENSE file for details.
 */

import type { AIProviderId } from './types';

/** The hosted AI providers: the ones with a model catalog, prices and an API key. */
export const CLOUD_PROVIDERS = ['openai', 'anthropic', 'google'] as const satisfies readonly AIProviderId[];

export type CloudProviderId = typeof CLOUD_PROVIDERS[number];

export function isCloudProvider(value: unknown): value is CloudProviderId {
    return typeof value === 'string' && (CLOUD_PROVIDERS as readonly string[]).includes(value);
}
