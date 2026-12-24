export type Rgb = [number, number, number];

export const hex = (value: string): Rgb => {
    const full = value.length === 4 ? value.replace(/[0-9a-f]/gi, digit => digit + digit) : value;
    return [1, 3, 5].map(i => parseInt(full.slice(i, i + 2), 16)) as Rgb;
};

const luminance = (c: Rgb): number => {
    const [r, g, b] = c.map(v => {
        const s = v / 255;
        return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

export const contrast = (a: Rgb, b: Rgb): number => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
};
