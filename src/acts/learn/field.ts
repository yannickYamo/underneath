/** The network's answer as a print halftone, as two SVG paths in sheet units: on the 'solid' side
    filled dots, on the 'ring' side rings, each sized by how sure the network is, so the ½ line reads
    as a seam where the dots vanish. P is an n×n corner grid of p(ring) over [0, size]². No image is
    encoded, so redrawing it costs only the path strings. */
export function halftonePaths(P: ArrayLike<number>, n: number, size: number) {
  const cell = size / (n - 1);
  let solid = '', ring = '';
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const p = P[j * n + i], conf = Math.abs(p - 0.5) * 2, r = (0.18 + 0.82 * Math.sqrt(conf)) * cell * 0.4;
    if (r < cell * 0.08) continue;
    const x = i * cell, y = j * cell, c = `M${(x + r).toFixed(3)} ${y.toFixed(3)}a${r.toFixed(3)} ${r.toFixed(3)} 0 1 0 ${(-2 * r).toFixed(3)} 0a${r.toFixed(3)} ${r.toFixed(3)} 0 1 0 ${(2 * r).toFixed(3)} 0`;
    if (p > 0.5) ring += c; else solid += c;
  }
  return { solid, ring, stroke: cell * 0.13 };
}
