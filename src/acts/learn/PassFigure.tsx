import { fmt } from '../../lib/num';
import type { Pass } from './pass';

const W = 38, CH = 18, YF = 40, YB = 62, TOP = 18, BLOCK = 66, VW = 296;
const num = (v: number) => fmt(v, Math.abs(v) >= 10 ? 1 : 2);
const ease = (t: number) => 1 - (1 - t) ** 3;

/** One example passing through the network: forward along the top row to p, then its error
    p − y back along the bottom row. `phase` runs 0..1 forward, 1..2 back; null draws it at rest. */
export function PassFigure({ q, x, y, c, phase }: { q: Pass; x: number; y: number; c: number; phase: number | null }) {
  const H = q.h.length;
  // columns: x, [h, δh], f (with δ under it), p (with the label y under it)
  const xH = 74, xD = 114, xF = H ? 188 : 129, xP = 258;
  const fwd = phase !== null && phase < 1 ? W + (xP - W) * ease(phase) : null;
  const back = phase !== null && phase >= 1 && phase < 2 ? xP - (xP - (H ? xD + W : xF + W)) * ease(phase - 1) : null;
  const lit = (x0: number, at: number | null) => at !== null && at >= x0 - 3 && at <= x0 + W + 3;
  const reached = (x0: number) => fwd !== null && fwd >= x0 - 3;
  const cell = (x0: number, yc: number, v: string, o: { on?: boolean; back?: boolean; answer?: boolean } = {}) => (
    <g className={`lp-cell${o.on ? ' on' : ''}${o.back ? ' back' : ''}${o.answer ? ' answer' : ''}`}>
      <rect x={x0} y={yc - CH / 2} width={W} height={CH} />
      <text x={x0 + W - 4} y={yc} textAnchor="end" dominantBaseline="central">{v}</text>
    </g>
  );
  const arrow = (x0: number, x1: number, yy: number, dashed = false) => {
    const s = x1 > x0 ? 1 : -1;
    return <path className={dashed ? 'lp-wire back' : 'lp-wire'} d={`M${x0} ${yy}H${x1}M${x1 - 4 * s} ${yy - 2.5}L${x1} ${yy}L${x1 - 4 * s} ${yy + 2.5}`} />;
  };
  const rowH = H ? BLOCK / H : 0, hmax = Math.max(1e-9, ...q.h.map(Math.abs)), dmax = Math.max(1e-9, ...q.dh.map(Math.abs));
  const column = (x0: number, vals: number[], max: number, on: boolean, backCol: boolean) => (
    <g className={`lp-col${on ? ' on' : ''}${backCol ? ' back' : ''}`}>
      <rect className="lp-under" x={x0} y={TOP} width={W} height={BLOCK} />
      {vals.map((v, k) => (
        <g key={k}>
          <rect x={x0} y={TOP + k * rowH} width={W} height={rowH} style={{ fill: `color-mix(in srgb, var(--accent) ${Math.round((Math.abs(v) / max) * 26)}%, transparent)` }} />
          {H <= 4 && <text x={x0 + W - 4} y={TOP + (k + 0.5) * rowH} textAnchor="end" dominantBaseline="central">{num(v)}</text>}
        </g>
      ))}
      <rect className="lp-frame" x={x0} y={TOP} width={W} height={BLOCK} />
    </g>
  );
  return (
    <figure className="learn-pass">
      <svg viewBox={`-1 0 ${VW + 2} 90`} role="img"
        aria-label={`The last pin planted, at ${num(x)}, ${num(y)}, passes forward through the network to p = ${num(q.p)}; its error p minus y = ${num(q.d)} passes back.`}>
        {/* wires first: the pulse rides them and slips under the cells */}
        {H ? <>{arrow(W, xH, YF)}{arrow(xD + W, xF, YF)}{arrow(xF, xD + W, YB, true)}</> : arrow(W, xF, YF)}
        {arrow(xF + W, xP, YF)}{arrow(xP, xF + W, YB, true)}
        {fwd !== null && <circle className="lp-pulse" cx={fwd} cy={YF} r={3.2} />}
        {back !== null && <circle className="lp-pulse back" cx={back} cy={YB} r={3.2} />}

        <text className="lp-h" x={W / 2} y={11} textAnchor="middle">x</text>
        {cell(0, YF, num(x), { on: phase !== null && phase < 0.12 })}
        {cell(0, YB, num(y), { on: phase !== null && phase < 0.12 })}
        {H > 0 && <>
          <text className="lp-h" x={xH + W / 2} y={11} textAnchor="middle">h</text>
          <text className="lp-h" x={xD + W / 2} y={11} textAnchor="middle">δ<tspan dy={2} fontSize={7}>h</tspan></text>
          <text className="lp-op" x={(W + xH) / 2} y={YF - 7} textAnchor="middle">tanh</text>
          <text className="lp-op" x={(xD + W + xF) / 2} y={YF - 7} textAnchor="middle">w₂·h</text>
          {column(xH, q.h, hmax, lit(xH, fwd), false)}
          {column(xD, q.dh, dmax, lit(xD, back), true)}
        </>}
        {!H && <text className="lp-op" x={(W + xF) / 2} y={YF - 7} textAnchor="middle">w·x + b</text>}
        <text className="lp-h" x={xF + W / 2} y={11} textAnchor="middle">f</text>
        {cell(xF, YF, num(q.f), { on: lit(xF, fwd) })}
        {cell(xF, YB, num(q.d), { on: lit(xF, back), back: true })}
        <text className="lp-op" x={xF + W / 2} y={YB + 20} textAnchor="middle">δ = p − y</text>
        <text className="lp-op" x={(xF + W + xP) / 2} y={YF - 7} textAnchor="middle">σ</text>
        <text className="lp-h" x={xP + W / 2} y={11} textAnchor="middle">p</text>
        {cell(xP, YF, num(q.p), { on: reached(xP) || lit(xP, back), answer: true })}
        {cell(xP, YB, String(c), { on: lit(xP, back) })}
        <text className="lp-op" x={xP + W / 2} y={YB + 20} textAnchor="middle">label y</text>
      </svg>
      <figcaption>The circled pin goes forward to p, then its error goes back. Each step does this for every example.</figcaption>
    </figure>
  );
}
