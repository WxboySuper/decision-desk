// Candidate-name fitting for the Barlow Condensed Bold display face.
// Widths are advance widths from public/broadcast/broadcast-bold.ttf, in em units,
// so long surnames shrink to the actual room in their slot instead of wrapping mid-word.
const NAME_WIDTHS: Record<string, number> = {
  A: .482, B: .47, C: .464, D: .476, E: .438, F: .421, G: .467, H: .48, I: .23, J: .452, K: .491, L: .426, M: .548,
  N: .514, O: .473, P: .465, Q: .461, R: .471, S: .444, T: .468, U: .479, V: .488, W: .689, X: .475, Y: .474, Z: .412,
  '0': .55, '1': .4, '2': .5, '3': .5, '4': .52, '5': .5, '6': .51, '7': .48, '8': .52, '9': .52,
  '-': .331, '.': .223, "'": .17, '\u2019': .17, ' ': .2,
};

export function displayNameEm(name: string): number {
  return [...name.trim().toUpperCase()].reduce((sum, char) => sum + (NAME_WIDTHS[char] ?? .56), 0);
}

/** Largest font size (in board cqw) that keeps name on one line inside availableCqw. */
export function fitNameCqw(name: string, maxCqw: number, availableCqw: number, safety = .94): number {
  const width = displayNameEm(name);
  if (!width) return maxCqw;
  return Math.round(Math.max(.1, Math.min(maxCqw, availableCqw * safety / width)) * 1000) / 1000;
}
