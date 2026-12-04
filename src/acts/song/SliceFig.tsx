/* The slice under the playhead passing through the transform: N samples, times the window, become N/2 pitches.
   Every curve is the data the scene is using right now; nothing here is drawn for effect. */
const W = 330, PW = 94, GAP = 24, H = 50, MID = H / 2;

/** A wave as one hairline: per pixel column, a stroke from its lowest to its highest sample. */
function wave(a: Float32Array, x0: number, scale: number) {
  const n = a.length, pts: string[] = [];
  for (let c = 0; c < PW; c++) {
    let lo = 1e9, hi = -1e9;
    for (let i = Math.floor((c * n) / PW), e = Math.max(i + 1, Math.floor(((c + 1) * n) / PW)); i < e; i++) { if (a[i] < lo) lo = a[i]; if (a[i] > hi) hi = a[i]; }
    const x = (x0 + c + 0.5).toFixed(1);
    pts.push(`${x},${(MID - hi * scale).toFixed(1)}`, `${x},${(MID - lo * scale).toFixed(1)}`);
  }
  return pts.join(' ');
}

export function SliceFig({ raw, win, w, spec, top, run }: { raw: Float32Array; win: Float32Array; w: Float32Array; spec: number[]; top: number; run: boolean }) {
  let mx = 1e-9; for (const v of raw) mx = Math.max(mx, Math.abs(v));
  const s = (MID - 2) / mx, N = raw.length, K = spec.length;
  const xb = PW + GAP, xc = 2 * (PW + GAP);
  const hann = (sign: number) => Array.from({ length: 48 }, (_, i) => `${(xb + (i / 47) * PW).toFixed(1)},${(MID - sign * w[Math.round((i / 47) * (N - 1))] * (MID - 2)).toFixed(1)}`).join(' ');
  const sx = (k: number) => xc + (k / (K - 1)) * PW, sy = (k: number) => H - 1 - spec[k] * (H - 6);
  return (
    <svg className={run ? 'sg-fig run' : 'sg-fig'} viewBox={`0 0 ${W} ${H + 18}`} role="img"
      aria-label={`The ${N} samples under the playhead, the same samples faded by the window, and the ${K} pitches they turn into`}>
      <line className="ax" x1={0} x2={PW} y1={MID} y2={MID} /><line className="ax" x1={xb} x2={xb + PW} y1={MID} y2={MID} /><line className="ax" x1={xc} x2={xc + PW} y1={H - 1} y2={H - 1} />
      <polyline className="raw" points={wave(raw, 0, s)} />
      <polyline className="env" points={hann(1)} /><polyline className="env" points={hann(-1)} />
      <polyline className="raw" points={wave(win, xb, s)} />
      <polyline className="sp" points={spec.map((_, k) => `${sx(k).toFixed(1)},${sy(k).toFixed(1)}`).join(' ')} />
      <circle className="top" cx={sx(top)} cy={sy(top)} r={2.6} />
      {[PW, xb + PW].map((x) => (
        <g key={x}><line className="flow" x1={x + 4} x2={x + GAP - 7} y1={MID} y2={MID} /><path className="tip" d={`M${x + GAP - 8},${MID - 3} L${x + GAP - 3},${MID} L${x + GAP - 8},${MID + 3}`} /></g>
      ))}
      <text x={0} y={H + 14}>{`${N} samples`}</text>
      <text x={xb} y={H + 14}>× window</text>
      <text x={xc} y={H + 14}>{`${K} pitches`}</text>
    </svg>
  );
}
