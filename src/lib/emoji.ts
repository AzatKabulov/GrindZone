/*
 * Pull one emoji out of whatever was typed or pasted (from the system emoji keyboard).
 * Works on code points, so it needs no Intl.Segmenter or Unicode regex (Hermes has neither everywhere).
 */

const VS16 = 0xfe0f; // "show as emoji"
const ZWJ = 0x200d; // joins people, hearts, flags into one emoji
const KEYCAP = 0x20e3;

/** Where emoji live. Plain letters, digits and punctuation are not in here, so they are rejected. */
const PICTOGRAPHS: [number, number][] = [
  [0x1f000, 0x1faff], // faces, people, animals, food, objects, flags…
  [0x2190, 0x21ff], // arrows
  [0x2300, 0x23ff], // ⌚ ⏰ ⏳ …
  [0x25a0, 0x25ff], // ▶ ◀ ◼ …
  [0x2600, 0x27bf], // ☀ ☕ ✅ ❤ ✨ …
  [0x2900, 0x297f], // ⤴ ⤵
  [0x2b00, 0x2bff], // ⭐ ⬆ ⬛ …
  [0x3030, 0x3030],
  [0x303d, 0x303d],
  [0x3297, 0x3297],
  [0x3299, 0x3299],
];

const isPictograph = (cp: number) => PICTOGRAPHS.some(([lo, hi]) => cp >= lo && cp <= hi);
const isRegional = (cp: number) => cp >= 0x1f1e6 && cp <= 0x1f1ff; // flags are two of these
const isSkinTone = (cp: number) => cp >= 0x1f3fb && cp <= 0x1f3ff;
const isTag = (cp: number) => cp >= 0xe0020 && cp <= 0xe007f; // 🏴󠁧󠁢󠁥󠁮󠁧󠁿 (England, Scotland…)

/** The first whole emoji in `text` (skin tone, family, flag and keycap included), or '' if there is none. */
export function firstEmoji(text: string): string {
  const chars = Array.from(text);
  const cp = (i: number) => chars[i]?.codePointAt(0) ?? -1;

  for (let i = 0; i < chars.length; i++) {
    const c = cp(i);

    // 1️⃣ #️⃣ *️⃣
    if (/^[0-9#*]$/.test(chars[i])) {
      const k = cp(i + 1) === VS16 ? i + 2 : i + 1;
      if (cp(k) === KEYCAP) return chars.slice(i, k + 1).join('');
      continue;
    }
    if (!isPictograph(c)) continue;

    let end = i + 1;
    if (isRegional(c) && isRegional(cp(end))) return chars.slice(i, end + 1).join('');
    for (;;) {
      const n = cp(end);
      if (n === VS16 || n === KEYCAP || isSkinTone(n) || isTag(n)) end += 1;
      else if (n === ZWJ && isPictograph(cp(end + 1))) end += 2;
      else break;
    }
    return chars.slice(i, end).join('');
  }
  return '';
}
