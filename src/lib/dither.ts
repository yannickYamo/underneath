/* Ordered dithering and halftone, drawn to an offscreen canvas and returned as an image URL
   so a scene can lay it on any isometric face with <Plane>. */

export const B8: number[][] = (() => {
  const m = [[0, 2], [3, 1]];
  let b = m;
  for (let n = 2; n < 8; n *= 2) {
    const nb: number[][] = [];
    for (let y = 0; y < 2 * n; y++) { nb.push([]); for (let x = 0; x < 2 * n; x++) nb[y].push(4 * b[y % n][x % n] + m[(y / n) | 0][(x / n) | 0]); }
    b = nb;
  }
  return b.map((r) => r.map((v) => (v + 0.5) / 64));
})();

/** values in [0,1] (1 = ink), W×H → a 1-bit image; scale = output pixels per value. */
export function ditherURL(vals: ArrayLike<number>, W: number, H: number, ink: string, paper: string | null = null, scale = 4): string {
  const c = document.createElement('canvas');
  c.width = W * scale; c.height = H * scale;
  const g = c.getContext('2d')!;
  if (paper) { g.fillStyle = paper; g.fillRect(0, 0, c.width, c.height); }
  g.fillStyle = ink;
  for (let j = 0; j < H * scale; j++) for (let i = 0; i < W * scale; i++) {
    const v = vals[((j / scale) | 0) * W + ((i / scale) | 0)];
    if (v > B8[j & 7][i & 7]) g.fillRect(i, j, 1, 1);
  }
  return c.toDataURL();
}

/** values in [0,1] → dots whose area follows the value (print halftone). */
export function halftoneURL(vals: ArrayLike<number>, W: number, H: number, ink: string, cell = 10): string {
  const c = document.createElement('canvas');
  c.width = W * cell; c.height = H * cell;
  const g = c.getContext('2d')!;
  g.fillStyle = ink;
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const v = Math.min(1, Math.max(0, vals[j * W + i]));
    if (v < 0.02) continue;
    g.beginPath(); g.arc((i + 0.5) * cell, (j + 0.5) * cell, Math.sqrt(v) * cell * 0.56, 0, 7); g.fill();
  }
  return c.toDataURL();
}

/** Read a token colour (e.g. '--graphite-800') as a CSS colour string. */
export function token(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || '#000';
}
