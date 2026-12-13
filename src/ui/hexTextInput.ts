import type { TextComponent } from 'obsidian';
import { t } from '../i18n';
import { completeHexColor, cssColorToHex } from '../utils/colour';
import { setTooltip } from '../utils/domTooltip';

// Only fixed CSS named colors are portable between themes. The canvas also
// accepts contextual keywords like currentColor and CanvasText.
const namedColors = new Set(`
    aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond
    blue blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue
    cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey
    darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon
    darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet
    deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen
    fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew
    hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon
    lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey
    lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey
    lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine
    mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen
    mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite
    navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen
    paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple
    rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell
    sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan
    teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen
`.trim().split(/\s+/));

function namedColorHex(doc: Document, value: string): string | null {
    const name = value.replace(/\s+/g, '').toLowerCase();
    if (!namedColors.has(name)) return null;
    return cssColorToHex(doc, name)?.toUpperCase() ?? null;
}

interface ColorPreview {
    picker: { getValue(): string };
    setValue(hex: string): void;
}

export function resolveHexColorInput(doc: Document, value: string): string | null {
    return completeHexColor(value) ?? namedColorHex(doc, value);
}

/** Full hex saves live. Names and shorthand wait for Enter or blur, since
 * "blue" can become "blue violet" and "#F9E" can become "#F9E784". */
export function bindHexTextInput(
    text: TextComponent, swatch: ColorPreview, save: (hex: string) => void | Promise<void>
): void {
    const input = text.inputEl;
    setTooltip(input, t('ui.colorsSection.colorInputHint'));
    let beforePreview: string | undefined;
    let errorTimer: number | undefined;
    const clearError = () => {
        window.clearTimeout(errorTimer);
        input.removeAttribute('aria-invalid');
    };

    text.onChange(async (value) => {
        clearError();
        const hex = completeHexColor(value, { shorthand: false });
        if (hex) {
            beforePreview = undefined;
            swatch.setValue(hex);
            await save(hex);
            return;
        }
        const preview = namedColorHex(input.ownerDocument, value);
        if (preview) {
            beforePreview ??= swatch.picker.getValue();
            swatch.setValue(preview);
        } else if (beforePreview !== undefined) {
            swatch.setValue(beforePreview);
            beforePreview = undefined;
        }
    });

    input.addEventListener?.('keydown', (event: KeyboardEvent) => {
        if (event.key !== 'Escape') return;
        const revert = beforePreview ?? swatch.picker.getValue();
        const dirty = beforePreview !== undefined
            || input.getAttribute('aria-invalid') === 'true'
            || (!!revert && text.getValue().trim().toUpperCase() !== revert.trim().toUpperCase());
        if (!revert || !dirty) return;
        event.preventDefault();
        event.stopPropagation();
        clearError();
        beforePreview = undefined;
        swatch.setValue(revert);
        text.setValue(revert);
    });

    input.onchange = () => {
        const value = text.getValue();
        if (completeHexColor(value, { shorthand: false })) return;
        const hex = resolveHexColorInput(input.ownerDocument, value);
        if (!hex) {
            input.setAttribute('aria-invalid', 'true');
            errorTimer = window.setTimeout(clearError, 1400);
            return;
        }
        beforePreview = undefined;
        text.setValue(hex);
        swatch.setValue(hex);
        void save(hex);
    };
}
