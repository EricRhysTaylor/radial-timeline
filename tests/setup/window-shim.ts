import { createRequire } from 'node:module';

// Tests run in a Node environment; production code uses `window` (timers,
// crypto) per Obsidian's popout-compatibility guidance. Alias it to
// globalThis so those call sites work under vitest.
if (typeof (globalThis as { window?: unknown }).window === 'undefined') {
    (globalThis as { window?: unknown }).window = globalThis;
}

// Obsidian's desktop app puts Node's loader on its window; src/platform/nodeModules.ts asks it there.
if (typeof (globalThis as { require?: unknown }).require === 'undefined') {
    (globalThis as { require?: unknown }).require = createRequire(import.meta.url);
}
