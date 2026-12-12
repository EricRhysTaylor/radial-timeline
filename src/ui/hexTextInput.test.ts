import { describe, expect, it, vi } from 'vitest';
import type { TextComponent } from 'obsidian';
import { bindHexTextInput } from './hexTextInput';

// The node test environment has no canvas. Simulate its opaque color lookup,
// including a system color that must never be passed through as a name.
vi.mock('../utils/colour', async importOriginal => ({
    ...await importOriginal<typeof import('../utils/colour')>(),
    cssColorToHex: (_doc: Document, name: string) => new Map([
        ['blue', '#0000ff'], ['blueviolet', '#8a2be2'], ['cyan', '#00ffff'],
        ['forestgreen', '#228b22'], ['midnightblue', '#191970'], ['coral', '#ff7f50'],
        ['currentcolor', '#000000'], ['canvas', '#ffffff'], ['red', '#ff0000'],
    ]).get(name) ?? null,
}));

/** Just enough of a TextComponent: typing fires onChange, committing fires the input's change event. */
function fakeText() {
    let value = '';
    let onInput: ((value: string) => unknown) | null = null;
    let color = '#123456';
    const swatch = {
        picker: { getValue: () => color },
        setValue: (next: string) => { color = next; },
    };
    const attributes = new Map<string, string>();
    const inputEl = {
        onchange: null as (() => void) | null,
        childNodes: [],
        setAttribute: (name: string, v: string) => attributes.set(name, v),
        removeAttribute: (name: string) => attributes.delete(name),
        // Writing hover help starts the hover component in the field's window.
        ownerDocument: { defaultView: {}, addEventListener: () => {}, removeEventListener: () => {} },
    };
    const text = {
        inputEl,
        getValue: () => value,
        setValue: (next: string) => { value = next; return text; },
        onChange: (callback: (value: string) => unknown) => { onInput = callback; return text; },
    };
    const type = async (typed: string): Promise<void> => {
        for (let i = 1; i <= typed.length; i++) {
            value = typed.slice(0, i);
            await onInput?.(value);
        }
    };
    const commit = (): void => inputEl.onchange?.();
    return { text: text as unknown as TextComponent, swatch, type, commit, attributes, value: () => value, color: () => color };
}

describe('bindHexTextInput', () => {
    it('saves a six-digit color once it is complete, never its three-digit start', async () => {
        const field = fakeText();
        const saved: string[] = [];
        bindHexTextInput(field.text, field.swatch, (hex) => { saved.push(hex); });
        await field.type('#F9E784');
        expect(saved).toEqual(['#F9E784']);
        // Leaving the field does not save it again.
        field.commit();
        expect(saved).toEqual(['#F9E784']);
    });

    it('saves a shorthand #rgb only when the field is committed, and shows it expanded', async () => {
        const field = fakeText();
        const saved: string[] = [];
        bindHexTextInput(field.text, field.swatch, (hex) => { saved.push(hex); });
        await field.type('#fff');
        expect(saved).toEqual([]);
        field.commit();
        expect(saved).toEqual(['#ffffff']);
        expect(field.value()).toBe('#ffffff');
    });

    it('saves nothing for a partial color left in the field', async () => {
        const field = fakeText();
        const saved: string[] = [];
        bindHexTextInput(field.text, field.swatch, (hex) => { saved.push(hex); });
        await field.type('#F9E7');
        field.commit();
        expect(saved).toEqual([]);
        expect(field.value()).toBe('#F9E7');
    });

    it.each([
        ['Blue', '#0000FF'], ['cyan', '#00FFFF'], ['  FOREST  green ', '#228B22'],
        ['MidnightBlue', '#191970'], ['Coral', '#FF7F50'],
    ])('previews %s and commits only the hex value', async (name, hex) => {
        const field = fakeText();
        const save = vi.fn();
        bindHexTextInput(field.text, field.swatch, save);
        await field.type(name);
        expect(field.value()).toBe(name);
        expect(field.color()).toBe(hex);
        expect(save).not.toHaveBeenCalled();
        field.commit();
        expect(field.value()).toBe(hex);
        field.commit();
        expect(save).toHaveBeenCalledExactlyOnceWith(hex);
    });

    it('never saves a valid prefix or leaves a preview behind on a typo', async () => {
        const field = fakeText();
        const save = vi.fn();
        bindHexTextInput(field.text, field.swatch, save);
        await field.type('Blue Violet');
        expect(field.color()).toBe('#8A2BE2');
        expect(save).not.toHaveBeenCalled();
        await field.type('Blue Violett');
        field.commit();
        expect(field.color()).toBe('#123456');
        expect(field.attributes.get('aria-invalid')).toBe('true');
        expect(save).not.toHaveBeenCalled();
        await field.type('Blue');
        field.commit();
        expect(field.attributes.has('aria-invalid')).toBe(false);
        expect(save).toHaveBeenCalledExactlyOnceWith('#0000FF');
    });

    it('rejects contextual colors, CSS expressions, transparency and unknown names', async () => {
        const field = fakeText();
        const save = vi.fn();
        bindHexTextInput(field.text, field.swatch, save);
        for (const input of ['currentColor', 'Canvas', 'transparent', 'rgb(0,0,0)', 'var(--color)', 'blurple', '#blue']) {
            await field.type(input);
            field.commit();
            expect(field.color()).toBe('#123456');
        }
        expect(save).not.toHaveBeenCalled();
    });
});
