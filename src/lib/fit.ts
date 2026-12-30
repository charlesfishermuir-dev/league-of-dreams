/** Letter widths of the headline font (Barlow Condensed 800 italic), as a share of the font size. */
const W: Record<string, number> = {
  "0": .443, "1": .285, "2": .438, "3": .432, "4": .493, "5": .436, "6": .437, "7": .409, "8": .433, "9": .433,
  A: .493, B: .463, C: .456, D: .465, E: .428, F: .414, G: .459, H: .469, I: .228, J: .448, K: .49, L: .423, M: .541,
  N: .506, O: .464, P: .459, Q: .453, R: .467, S: .441, T: .47, U: .466, V: .49, W: .685, X: .475, Y: .477, Z: .406,
  "&": .605, ".": .228, "'": .182, "-": .327, " ": .2, "/": .431,
};
export const width = (word: string) => [...word.toUpperCase()].reduce((n, ch) => n + (W[ch] ?? 1), 0);

/**
 * For names in headline type: how wide the widest word is. With the `fit` class inside
 * a `fit-box`, the text shrinks until that word fits, so a word is never split or cut off.
 * Set the normal size with --max. With `oneLine`, the whole name is kept on a single line.
 */
export const fit = (name: string, oneLine = false) =>
  ({ "--em": ((oneLine ? width(name) + name.split(" ").length * 0.02 : Math.max(...name.split(/\s+/).map(width))) + 0.12).toFixed(2) }) as React.CSSProperties;

/** Keeps scores and records like 11-1 or 165-82-17 on one line inside a sentence. */
export const glue = (text: string) => text.replace(/(\d)-(?=\d)/g, "$1\u2060-\u2060");
