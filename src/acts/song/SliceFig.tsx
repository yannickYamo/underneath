/* The slice under the playhead passing through the transform: N samples, times the window, become N/2 frequency bins.
   Every curve is the data the scene is using right now; nothing here is drawn for effect. */
import { smooth } from '../../lib/curve';

const PW = 104, GAP = 24, W = 3 * PW + 2 * GAP, T = 14, H = 60, MID = T + H / 2;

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
  const s = (H / 2 - 3) / mx, N = raw.length, K = spec.length;
  const xb = PW + GAP, xc = 2 * (PW + GAP);
  const hann = (sign: number) => smooth(Array.from({ length: 48 }, (_, i) => [xb + (i / 47) * PW, MID - sign * w[Math.round((i / 47) * (N - 1))] * (H / 2 - 3)] as const));
  const sx = (k: number) => xc + (k / (K - 1)) * PW, sy = (k: number) => T + H - spec[k] * (H - 5);
  const sp = smooth(spec.map((_, k) => [sx(k), sy(k)] as const));
  const panel = (x: number, name: string, mid: boolean) => (
    <g key={x}>
      <text className="name" x={x} y={9}>{name}</text>
      <rect className="frame" x={x} y={T} width={PW} height={H} />
      {[0.25, 0.5, 0.75].map((q) => <line key={q} className="grid" x1={x + q * PW} x2={x + q * PW} y1={T} y2={T + H} />)}
      <line className={mid ? 'base' : 'grid'} x1={x} x2={x + PW} y1={MID} y2={MID} />
      {!mid && <line className="base" x1={x} x2={x + PW} y1={T + H} y2={T + H} />}
    </g>
  );
  return (
    <svg className={run ? 'plot sg-fig run' : 'plot sg-fig'} viewBox={`0 0 ${W} ${T + H + 4}`} role="img"
      aria-label={`The ${N} samples under the playhead, the same samples faded by the window, and the ${K} frequency bins they turn into`}>
      {panel(0, `${N} samples`, true)}{panel(xb, '× window', true)}{panel(xc, `${K} bins`, false)}
      <polyline className="raw" points={wave(raw, 0, s)} />
      <path className="quiet" d={hann(1)} /><path className="quiet" d={hann(-1)} />
      <polyline className="raw" points={wave(win, xb, s)} />
      <path className="area" d={`${sp}L${xc + PW},${T + H}L${xc},${T + H}Z`} /><path className="line" d={sp} />
      <line className="cursor" x1={sx(top)} x2={sx(top)} y1={sy(top)} y2={T + H} /><circle className="dot" cx={sx(top)} cy={sy(top)} r={3} />
      {[PW, xb + PW].map((x) => (
        <g key={x}><line className="flow" x1={x + 4} x2={x + GAP - 7} y1={MID} y2={MID} /><path className="tip" d={`M${x + GAP - 8},${MID - 3} L${x + GAP - 3},${MID} L${x + GAP - 8},${MID + 3}`} /></g>
      ))}
    </svg>
  );
}
