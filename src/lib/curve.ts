/** A smooth line through points, as an SVG path. Each bend is held inside the two points it joins,
    so the curve never rises above a peak or dips below a valley that the data does not have. */
export function smooth(pts: readonly (readonly [number, number])[]): string {
  const n = pts.length;
  if (!n) return '';
  let d = `M${pts[0][0].toFixed(2)},${pts[0][1].toFixed(2)}`;
  const hold = (v: number, a: number, b: number) => Math.max(Math.min(a, b), Math.min(Math.max(a, b), v));
  for (let i = 0; i < n - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(n - 1, i + 2)];
    const c1x = hold(p1[0] + (p2[0] - p0[0]) / 6, p1[0], p2[0]), c1y = hold(p1[1] + (p2[1] - p0[1]) / 6, p1[1], p2[1]);
    const c2x = hold(p2[0] - (p3[0] - p1[0]) / 6, p1[0], p2[0]), c2y = hold(p2[1] - (p3[1] - p1[1]) / 6, p1[1], p2[1]);
    d += `C${c1x.toFixed(2)},${c1y.toFixed(2)} ${c2x.toFixed(2)},${c2y.toFixed(2)} ${p2[0].toFixed(2)},${p2[1].toFixed(2)}`;
  }
  return d;
}
