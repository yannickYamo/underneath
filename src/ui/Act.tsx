import { memo, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import katex from 'katex';
import NumberFlow from '@number-flow/react';
import DecryptedText from '../vendor/reactbits/DecryptedText';

/** An equation wider than its column first shrinks a little (to 78%), then scrolls. */
function useFit(ref: React.RefObject<HTMLElement | null>, key: unknown) {
  useLayoutEffect(() => {
    const el = ref.current; if (!el) return;
    let w = -1;
    const fit = () => {
      if (el.clientWidth === w) return; w = el.clientWidth;
      el.style.fontSize = '';
      const over = el.scrollWidth / Math.max(1, w);
      if (over > 1.01) el.style.fontSize = `${Math.max(0.78, 1 / over).toFixed(3)}em`;
    };
    fit();
    document.fonts?.ready.then(() => { w = -1; fit(); }, () => {}); // the maths faces widen the line once they arrive
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fit);
    ro?.observe(el);
    return () => ro?.disconnect();
  }, [ref, key]);
}
/** A derivation line set so it can wrap: in text style at display size, and a multi-line `aligned`
    block (with no block nested inside) split into its lines, each free to break after a relation. */
const wrapTex = (src: string, opts: katex.KatexOptions) => {
  const m = /^\s*\\begin\{aligned\}([\s\S]*)\\end\{aligned\}\s*$/.exec(src);
  const split = !!m && !/\\begin\{/.test(m[1]);
  const lines = split ? m[1].split(/\\\\(?:\[[^\]]*\])?/).map((l) => l.replace(/&/g, '')) : [src];
  return lines.map((l) => katex.renderToString(`\\displaystyle ${l}`, { ...opts, displayMode: false })).join('<br>');
};
/** A derivation sentence written as plain text: x_y, x_{yz} and x^k become real sub- and superscripts. */
const SUBSUP = /([A-Za-zΔθλσ\d)])([_^])(\{[^}]+\}|[A-Za-z0-9]+)/g;
function prose(s: ReactNode): ReactNode {
  if (typeof s !== 'string' || !/[_^]/.test(s)) return s;
  const out: ReactNode[] = []; let last = 0, k = 0;
  for (const m of s.matchAll(SUBSUP)) {
    const i = m.index! + m[1].length, t = m[3].replace(/^\{|\}$/g, '');
    out.push(s.slice(last, i), m[2] === '_' ? <sub key={k++}>{t}</sub> : <sup key={k++}>{t}</sup>);
    last = i + m[2].length + m[3].length;
  }
  out.push(s.slice(last));
  return out;
}
/** TeX rendered by KaTeX (display by default). `wrap` sets it in text style at display size, so a long
    line can break after a relation or an operator, as a derivation line should. */
export function Tex({ children, inline = false, wrap = false }: { children: string; inline?: boolean; wrap?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const html = useMemo(() => {
    const src = children.replace(/−/g, '-').replace(/(\d),(\d{3})/g, '$1{,}$2');
    const o = { displayMode: !inline, throwOnError: false, output: 'html' as const };
    return wrap ? wrapTex(src, o) : katex.renderToString(src, o);
  }, [children, inline, wrap]);
  useFit(ref, html);
  return inline ? <span dangerouslySetInnerHTML={{ __html: html }} /> : <div ref={ref} className={wrap ? 'eq eq-wrap' : 'eq'} dangerouslySetInnerHTML={{ __html: html }} />;
}

const NUM = /(?<![_^\\a-zA-Z\d.]|[_^]\{)\d+(?:\{,\}\d{3})*(?:\.\d+)?/g;
const TOKEN = /⟦([^|⟧]+)\|([^⟧]*)⟧/g;
/** A number the reader can change: drag it sideways (or focus it and use the arrow keys). */
export type ParamDef = { label: string; value: number; set: (v: number) => void; min?: number; max?: number; step?: number; values?: number[] };
/** Mark a number in a `live` line as bound to the parameter `key` of the step's `params`. */
export const P = (key: string, text: string | number) => `⟦${key}|${text}⟧`;
const wrapNums = (t: string) => t.replace(NUM, (m) => `\\htmlClass{v}{${m}}`);
const KOPT = { displayMode: true, throwOnError: false, output: 'html' as const, strict: false, trust: (c: { command: string }) => c.command === '\\htmlClass' || c.command === '\\htmlData' };

/** The step with the reader's numbers: set in ink like the equation above it, with only the numbers
    in cobalt. Underlined numbers are handles: dragging one changes the parameter, the scene and every
    number that depends on it. A number that changes ticks once. */
const nudge = (d: ParamDef, n: number) => {
  if (d.values) { const i = Math.max(0, d.values.indexOf(d.value)); d.set(d.values[Math.max(0, Math.min(d.values.length - 1, i + n))]); return; }
  const st = d.step ?? 1, lo = d.min ?? 0, hi = d.max ?? 1;
  d.set(Math.max(lo, Math.min(hi, Math.round((d.value + n * st) / st) * st)));
};
const atEnd = (d: ParamDef, n: number) => d.values ? d.values.indexOf(d.value) === (n < 0 ? 0 : d.values.length - 1) : n < 0 ? d.value <= (d.min ?? 0) + 1e-9 : d.value >= (d.max ?? 1) - 1e-9;

export function Live({ children, params, bare }: { children: string; params?: Record<string, ParamDef>; bare?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const prev = useRef<{ t: string[]; at: number[] }>({ t: [], at: [] });
  const drag = useRef<{ key: string; x: number; v0: number } | null>(null);
  const focus = useRef<string | null>(null);
  const html = useMemo(() => {
    const src = children.replace(/−/g, '-').replace(/(\d),(\d{3})/g, '$1{,}$2');
    let out = '', last = 0;
    for (const m of src.matchAll(TOKEN)) {
      out += wrapNums(src.slice(last, m.index)) + `\\htmlClass{v s}{\\htmlData{p=${m[1]}}{${m[2]}}}`;
      last = m.index + m[0].length;
    }
    const tex = out + wrapNums(src.slice(last));
    return bare ? wrapTex(tex, KOPT) : katex.renderToString(tex, KOPT);
  }, [children, bare]);
  useFit(ref, html);
  useLayoutEffect(() => {
    const host = ref.current; if (!host) return;
    const els = host.querySelectorAll<HTMLElement>('.v');
    const Q = prev.current, now = performance.now(), t: string[] = [];
    els.forEach((el, i) => {
      t[i] = el.textContent ?? '';
      // tick on change, at most once every 700 ms so a running value stays calm; never the one being dragged
      if (Q.t.length === els.length && Q.t[i] !== t[i] && now - (Q.at[i] ?? 0) > 700 && !el.querySelector('[data-p]')) { el.classList.add('tick'); Q.at[i] = now; }
    });
    Q.t = t;
    host.querySelectorAll<HTMLElement>('[data-p]').forEach((el) => {
      const d = params?.[el.dataset.p ?? '']; if (!d) return;
      el.tabIndex = 0; el.setAttribute('role', 'slider'); el.setAttribute('aria-label', d.label);
      el.setAttribute('aria-valuenow', String(d.value));
      el.setAttribute('aria-valuemin', String(d.values ? d.values[0] : d.min ?? 0));
      el.setAttribute('aria-valuemax', String(d.values ? d.values[d.values.length - 1] : d.max ?? 1));
      if (drag.current?.key === el.dataset.p) el.classList.add('held');
      if (focus.current === el.dataset.p && !host.contains(document.activeElement)) el.focus({ preventScroll: true });
    });
  }, [html, params]);
  const keyOf = (t: EventTarget) => (t as Element).closest?.('[data-p]')?.getAttribute('data-p') ?? null;
  const has = !!params && /⟦/.test(children);
  return (
    <div className={bare ? 'live bare' : 'live'}>
      {!bare && <div className="live-rule"><span>yours</span>{has && <em>drag a number</em>}</div>}
      <div ref={ref} className={bare ? 'eq eq-wrap' : 'eq'} dangerouslySetInnerHTML={{ __html: html }}
        onPointerDown={(e) => { const k = keyOf(e.target), d = k ? params?.[k] : undefined; if (!k || !d) return; e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); drag.current = { key: k, x: e.clientX, v0: d.values ? Math.max(0, d.values.indexOf(d.value)) : d.value }; focus.current = k; }}
        onPointerMove={(e) => {
          const g = drag.current, d = g ? params?.[g.key] : undefined; if (!g || !d) return;
          const dx = e.clientX - g.x;
          if (d.values) { const v = d.values[Math.max(0, Math.min(d.values.length - 1, g.v0 + Math.round(dx / 30)))]; if (v !== d.value) d.set(v); return; }
          const st = d.step ?? 1, lo = d.min ?? 0, hi = d.max ?? 1;
          const v = Math.max(lo, Math.min(hi, Math.round((g.v0 + (dx * (hi - lo)) / 200) / st) * st));
          if (v !== d.value) d.set(v);
        }}
        onPointerUp={() => { drag.current = null; ref.current?.querySelector('.held')?.classList.remove('held'); }}
        onPointerCancel={() => { drag.current = null; }}
        onFocus={(e) => { focus.current = keyOf(e.target); }} onBlur={() => { focus.current = null; }}
        onKeyDown={(e) => {
          const k = keyOf(e.target), d = k ? params?.[k] : undefined; if (!d) return;
          const n = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1 : 0;
          if (n) { e.preventDefault(); nudge(d, n * (e.shiftKey ? 10 : 1)); }
        }} />
    </div>
  );
}

/** The act's title decodes once when it scrolls into view (React Bits). Memoised: scenes re-render every frame. */
const Title = memo(function Title({ text }: { text: string }) {
  return <DecryptedText text={text} animateOn="view" sequential speed={32} revealDirection="start" characters="abcdefghijklmnopqrstuvwxyz" />;
});

/** One step of the flow: what happens (body), the step in general symbols (sym), the same step
    with the reader's numbers (live), and the parameters that act on it (controls). */
export type Deep = { say: ReactNode; tex?: string; live?: string };
export type Step = {
  title: string; body: ReactNode; sym?: string; live?: string; controls?: ReactNode;
  /** the numbers in `live` (and in `deep`) the reader can drag, by the key used in P(key, …) */
  params?: Record<string, ParamDef>;
  /** a small live figure for this step: a matrix, a signal passing through */
  figure?: ReactNode;
  /** the full derivation, opened on demand: one short sentence and one line of maths at a time */
  deep?: Deep[];
};
/** The close of an act: what the reader's own experiment came to. A headline in a plain sentence, the
    set-up they chose (still adjustable, right here), then the experiment as a chain of figures, each
    with one sentence, and the reason underneath. Everything is computed in the page from the act's state. */
export type Dial = { k: string; v: string; param?: ParamDef; opts?: { t: string; on: boolean; pick: () => void }[] };
export type Mark = { fig: number | string; digits?: number; suffix?: string; unit: string; say: ReactNode; share?: number; answer?: boolean };
export type Outcome = { tone: 'good' | 'mid' | 'bad'; head: string; chose: Dial[]; trail: Mark[]; why?: ReactNode; next?: ReactNode };
export type Readout = { label: string; value: number | string; digits?: number; suffix?: string; answer?: boolean };

function OutcomeView({ o }: { o: Outcome }) {
  return (
    <section className={`outcome ${o.tone}`} aria-label="What your experiment came to">
      <h3 key={o.head.replace(/[\d.,]+/g, '#')}>{o.head}</h3>
      <div className="dials" role="group" aria-label="Your set-up">
        {o.chose.map((c) => (
          <div key={c.k} className="dial">
            <span className="dial-k">{c.k}</span>
            {c.opts ? (
              <span className="dial-o">{c.opts.map((x) => <button key={x.t} type="button" aria-pressed={x.on} onClick={x.pick}>{x.t}</button>)}</span>
            ) : c.param ? (
              <span className="dial-s">
                <button type="button" aria-label={`less: ${c.k}`} disabled={atEnd(c.param, -1)} onClick={() => nudge(c.param!, -1)}>−</button>
                <output aria-live="off">{c.v}</output>
                <button type="button" aria-label={`more: ${c.k}`} disabled={atEnd(c.param, 1)} onClick={() => nudge(c.param!, 1)}>+</button>
              </span>
            ) : <span className="dial-v">{c.v}</span>}
          </div>
        ))}
      </div>
      {o.trail.length > 0 && (
        <ol className="trail" style={{ ['--n' as string]: o.trail.length }}>
          {o.trail.map((t, i) => (
            <li key={i} className={t.answer ? 'answer' : undefined}>
              <span className="trail-i">{String(i + 1).padStart(2, '0')}</span>
              <b className="trail-f">
                {typeof t.fig === 'number' && Number.isFinite(t.fig)
                  ? <NumberFlow value={t.fig} format={{ maximumFractionDigits: t.digits ?? 0, minimumFractionDigits: t.digits ?? 0 }} suffix={t.suffix} />
                  : <>{t.fig}{t.suffix}</>}
              </b>
              <span className="trail-u">{t.unit}</span>
              {t.share !== undefined && <i className="trail-b" aria-hidden="true"><i style={{ transform: `scaleX(${Math.max(0, Math.min(1, t.share))})` }} /></i>}
              <p>{t.say}</p>
            </li>
          ))}
        </ol>
      )}
      {(o.why || o.next) && (
        <div className="outcome-w">
          {o.why && <p>{o.why}</p>}
          {o.next && <p className="outcome-n">{o.next}</p>}
        </div>
      )}
    </section>
  );
}

function ReadoutView({ r }: { r: Readout }) {
  return (
    <div>
      <span>{r.label}</span>
      <b className={r.answer ? 'answer' : undefined}>
        {typeof r.value === 'number' && Number.isFinite(r.value)
          ? <NumberFlow value={r.value} format={{ maximumFractionDigits: r.digits ?? 0, minimumFractionDigits: r.digits ?? 0 }} suffix={r.suffix} />
          : r.value}
      </b>
    </div>
  );
}

/** One experiment: a few steps beside a live scene. Moving through the steps, or a parameter inside one,
    changes the scene and the maths together. */
export function Act(p: {
  id: string; n: number; title: string; lede: string; flow: React.ReactNode;
  steps: Step[]; step: number; setStep: (i: number) => void;
  scene: ReactNode; hint?: string; sceneRef?: React.Ref<HTMLDivElement>; free?: boolean;
  readouts?: Readout[]; outcome?: Outcome; where: ReactNode;
}) {
  const [all, setAll] = useState(false);
  const [deep, setDeep] = useState<number | null>(null);
  return (
    <section className="act" id={p.id} aria-labelledby={`${p.id}-t`}>
      <div className="wrap">
        <header className="act-head">
          <div className="kick">{String(p.n).padStart(2, '0')} / 05</div>
          <h2 id={`${p.id}-t`}><Title text={p.title} /></h2>
          <div className="act-intro">
            <p className="act-lede">{p.lede}</p>
            <p>{p.flow}</p>
            <p className="act-go">Your turn to explore how it works.</p>
          </div>
        </header>
        <div className="flow">
          <div className="flow-steps">
            <ol className="steps">
              {p.steps.map((s, i) => {
                const on = i === p.step;
                return (
                  <li key={i} className={on ? 'on' : undefined}>
                    <button type="button" aria-expanded={on} onClick={() => p.setStep(i)}>
                      <span className="sn">{String(i + 1).padStart(2, '0')}</span>{s.title}
                    </button>
                    {(on || all) && (
                      <div className="step-in">
                        {(on || all) && <div className="step-body">{s.body}</div>}
                        {s.sym && <Tex>{s.sym}</Tex>}
                        {s.live && <Live params={s.params}>{s.live}</Live>}
                        {on && s.figure && <div className="step-figure">{s.figure}</div>}
                        {on && s.controls && <div className="step-controls">{s.controls}</div>}
                        {(on || all) && s.deep && (
                          <div className="deep">
                            {!all && <button type="button" className="deep-t" aria-expanded={deep === i} onClick={() => setDeep(deep === i ? null : i)}>
                              <span aria-hidden="true">{deep === i ? '−' : '+'}</span>{deep === i ? 'Close the derivation' : 'Go deeper'}
                            </button>}
                            {(all || deep === i) && (
                              <ol>
                                {s.deep.map((d, k) => (
                                  <li key={k} style={{ animationDelay: `${Math.min(k, 8) * 45}ms` }}>
                                    <p>{prose(d.say)}</p>
                                    {d.tex && <Tex wrap>{d.tex}</Tex>}
                                    {d.live && <Live bare params={s.params}>{d.live}</Live>}
                                  </li>
                                ))}
                              </ol>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>
            <button type="button" className="link" aria-pressed={all} onClick={() => setAll(!all)}>
              {all ? 'One step at a time' : 'In-depth exploration'}
            </button>
          </div>
          <div className="flow-stage">
            <div ref={p.sceneRef} className={`scene${p.free ? ' free' : ''}`}>
              {p.scene}
              {p.hint && <span className="hint">{p.hint}</span>}
            </div>
            {p.readouts && <div className="readouts">{p.readouts.map((r) => <ReadoutView key={r.label} r={r} />)}</div>}
          </div>
        </div>
        {p.outcome && <OutcomeView o={p.outcome} />}
        <p className="where"><span>Where else it runs</span>{p.where}</p>
      </div>
    </section>
  );
}
