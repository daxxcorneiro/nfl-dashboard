// Color helpers for team badges. Formulas are WCAG 2.x relative luminance and contrast ratio.

const HEX = /^#[0-9A-Fa-f]{6}$/;

/** Relative luminance (0 = black, 1 = white) of a #RRGGBB color. */
export function relativeLuminance(hex: string): number {
  if (!HEX.test(hex)) throw new Error(`Expected a #RRGGBB color, got "${hex}"`);
  const channel = (start: number) => {
    const c = parseInt(hex.slice(start, start + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

/** WCAG contrast ratio between two colors, from 1 (none) to 21 (black on white). */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * Black or white, whichever reads better on `background`.
 * The 0.179 cut-off is where black and white give equal contrast, so the winner is always
 * at least 4.58:1, above the WCAG AA minimum of 4.5:1 for normal text.
 */
export function readableTextColor(background: string): "#000000" | "#FFFFFF" {
  return relativeLuminance(background) > 0.179 ? "#000000" : "#FFFFFF";
}
