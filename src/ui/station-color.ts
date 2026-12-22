/** Relative luminance of a #rrggbb color, or null when it is not a six-digit hex color. */
export function relativeLuminance(color: string): number | null {
  const match = /^#?([\da-f]{6})$/i.exec(color.trim());
  if (!match) return null;
  const value = parseInt(match[1]!, 16);
  const channels = [(value >> 16) & 255, (value >> 8) & 255, value & 255].map(channel => {
    const c = channel / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0]! + 0.7152 * channels[1]! + 0.0722 * channels[2]!;
}

const contrast = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

/** Dark or light text for a user-chosen station color, always picking the higher-contrast ink. */
export function readableInk(color?: string): string {
  const luminance = color ? relativeLuminance(color) : null;
  if (luminance === null) return '#ffffff';
  const white = contrast(luminance, 1);
  const dark = contrast(luminance, relativeLuminance('#111111')!);
  return dark >= white ? '#111111' : '#ffffff';
}
