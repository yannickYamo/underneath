/* The bundled picture: a procedural landscape (sky, sun, three ridges, a lake, a tree, birds),
   drawn large and read back small. Greys only: the page reads brightness, not colour. */
export const M = 72, N = 96;
const grey = (v: number, a = 1) => `rgba(${v},${v},${v},${a})`;

export function samplePixels(): Float64Array {
  const W = 384, H = 288, c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d')!;
  let gr = g.createLinearGradient(0, 0, 0, 200); gr.addColorStop(0, grey(236)); gr.addColorStop(1, grey(149));
  g.fillStyle = gr; g.fillRect(0, 0, W, H);
  gr = g.createRadialGradient(272, 104, 4, 272, 104, 70);
  gr.addColorStop(0, grey(255)); gr.addColorStop(0.45, grey(255)); gr.addColorStop(0.5, grey(244)); gr.addColorStop(1, grey(255, 0));
  g.fillStyle = gr; g.beginPath(); g.arc(272, 104, 70, 0, 7); g.fill();
  const ridge = (base: number, amp: number, f1: number, f2: number, ph: number, v: number) => {
    g.fillStyle = grey(v); g.beginPath(); g.moveTo(0, H);
    for (let x = 0; x <= W; x += 4) g.lineTo(x, base - amp * (0.6 * Math.sin(x * f1 + ph) + 0.4 * Math.sin(x * f2 + 2 * ph)));
    g.lineTo(W, H); g.closePath(); g.fill();
  };
  ridge(150, 34, 0.018, 0.041, 0.5, 130); ridge(178, 26, 0.024, 0.06, 2.1, 90); ridge(204, 18, 0.03, 0.08, 4.0, 57);
  gr = g.createLinearGradient(0, 214, 0, H); gr.addColorStop(0, grey(117)); gr.addColorStop(1, grey(35));
  g.fillStyle = gr; g.fillRect(0, 214, W, H - 214);
  g.fillStyle = grey(242);
  for (let i = 0; i < 9; i++) { const y = 222 + i * 7, w = 54 - i * 5; g.globalAlpha = 0.9 - i * 0.08; g.fillRect(272 - w / 2, y, w, 2.5); }
  g.globalAlpha = 1; g.fillStyle = grey(18);
  g.fillRect(74, 120, 9, 100);
  for (const [x, y, r] of [[78, 112, 30], [56, 132, 22], [100, 130, 24], [70, 88, 22], [92, 96, 20], [78, 70, 16]]) { g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); }
  g.strokeStyle = grey(45); g.lineWidth = 2.2;
  for (const [x, y, s] of [[170, 60, 9], [192, 72, 7], [150, 82, 6]]) { g.beginPath(); g.moveTo(x - s, y - s * 0.4); g.quadraticCurveTo(x - s * 0.4, y - s * 0.6, x, y); g.quadraticCurveTo(x + s * 0.4, y - s * 0.6, x + s, y - s * 0.4); g.stroke(); }
  return readSmall(c, W, H);
}

/** cover-fit any source into N×M, greyscale in [0,1] (1 = white), contrast stretched */
export function readSmall(src: CanvasImageSource, sw: number, sh: number): Float64Array {
  const c = document.createElement('canvas'); c.width = N; c.height = M;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  const s = Math.max(N / sw, M / sh), dw = sw * s, dh = sh * s;
  g.imageSmoothingQuality = 'high'; g.drawImage(src, (N - dw) / 2, (M - dh) / 2, dw, dh);
  const d = g.getImageData(0, 0, N, M).data, A = new Float64Array(M * N);
  let lo = 1, hi = 0;
  for (let p = 0; p < M * N; p++) { const v = (0.2126 * d[4 * p] + 0.7152 * d[4 * p + 1] + 0.0722 * d[4 * p + 2]) / 255; A[p] = v; lo = Math.min(lo, v); hi = Math.max(hi, v); }
  // a near-flat picture keeps its raw brightness: stretching it would turn it into all zeros
  if (hi - lo < 0.02) return A;
  const span = hi - lo;
  for (let p = 0; p < M * N; p++) A[p] = (A[p] - lo) / span;
  return A;
}

/** the most detailed PS×PS patch (largest variance), on a 2-pixel grid */
export function busiestPatch(A: ArrayLike<number>, PS = 12): [number, number] {
  let best = -1, at: [number, number] = [0, 0];
  for (let i = 0; i + PS <= M; i += 2) for (let j = 0; j + PS <= N; j += 2) {
    let a = 0, b = 0;
    for (let y = 0; y < PS; y++) for (let x = 0; x < PS; x++) { const v = A[(i + y) * N + j + x]; a += v; b += v * v; }
    const vr = b / (PS * PS) - (a / (PS * PS)) ** 2;
    if (vr > best) { best = vr; at = [i, j]; }
  }
  return at;
}
