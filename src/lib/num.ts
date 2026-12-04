/** Seeded random numbers, so every visitor sees the same first scene. */
export function rng(seed = 7) {
  let s = seed;
  const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  return Object.assign(r, { gauss: () => Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(2 * Math.PI * r()) });
}
export const fmt = (x: number, d = 2) => (Math.abs(x) < 0.5 * 10 ** -d ? 0 : x).toFixed(d).replace('-', '−');
export const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
