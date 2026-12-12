/**
 * Maths for the productivity dial: a ring that runs clockwise from 12 o'clock, 0 → 100.
 * Everything here is a worklet, so it runs on the UI thread while a finger is dragging.
 */

export const TAU = Math.PI * 2;

/** Point on a circle (centre cx,cy, radius r) at `value` 0–100. */
export function pointAt(cx: number, cy: number, r: number, value: number) {
  'worklet';
  const a = (value / 100) * TAU - Math.PI / 2;
  return { x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) };
}

/** 0–100 for a touch at x,y: the angle from 12 o'clock, clockwise. */
export function valueAtPoint(cx: number, cy: number, x: number, y: number): number {
  'worklet';
  let a = Math.atan2(x - cx, -(y - cy)); // 0 at the top, grows clockwise, range (-π, π]
  if (a < 0) a += TAU;
  return (a / TAU) * 100;
}

/**
 * The next value while a finger drags around the ring. The raw angle jumps from 100 to 0 at the top;
 * a drag that crosses that seam stops at the end instead (100 stays 100, 0 stays 0), so a slip past
 * the top can't throw a great day back to zero.
 */
export function followDial(prev: number, angleValue: number): number {
  'worklet';
  if (angleValue - prev > 50) return 0; // came over the top, going backwards
  if (prev - angleValue > 50) return 100; // went over the top, going forwards
  return angleValue;
}

/** One short word for how the day went. */
export function verdict(value: number): string {
  if (value < 15) return 'WRITE-OFF';
  if (value < 35) return 'ROUGH';
  if (value < 55) return 'AVERAGE';
  if (value < 75) return 'SOLID';
  if (value < 90) return 'STRONG';
  return 'PEAK DAY';
}

/** Blend two #RRGGBB colours (t = 0 gives a, t = 1 gives b). */
export function mixHex(a: string, b: string, t: number): string {
  const ch = (h: string, i: number) => parseInt(h.slice(1 + i * 2, 3 + i * 2), 16);
  return (
    '#' +
    [0, 1, 2]
      .map((i) => Math.round(ch(a, i) + (ch(b, i) - ch(a, i)) * t).toString(16).padStart(2, '0'))
      .join('')
  );
}
