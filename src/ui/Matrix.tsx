import { fmt } from '../lib/num';

/** A small live matrix: every entry is a number, shaded by its size, so the reader sees the
    matrix move as the scene runs. `hot` marks the entries the step is talking about. */
export function Matrix({ name, rows, digits = 2, hot, caption, cols, heads }: {
  name?: React.ReactNode; rows: number[][]; digits?: number; caption?: string;
  hot?: (i: number, j: number) => boolean; cols?: string[]; heads?: string[];
}) {
  const max = Math.max(1e-12, ...rows.flat().map((v) => Math.abs(v)));
  return (
    <figure className="mx">
      {name && <span className="mx-name">{name}&nbsp;=</span>}
      <div className="mx-body" role="table" aria-label={caption}>
        {cols && <div className="mx-row mx-cols" aria-hidden="true">{heads && <i />}{cols.map((c, j) => <i key={j}>{c}</i>)}</div>}
        {rows.map((r, i) => (
          <div className="mx-row" role="row" key={i}>
            {heads && <i aria-hidden="true">{heads[i]}</i>}
            {r.map((v, j) => (
              <span role="cell" key={j} className={hot?.(i, j) ? 'hot' : undefined}
                style={{ backgroundColor: `color-mix(in srgb, var(--accent) ${Math.round((Math.abs(v) / max) * 26)}%, transparent)` }}>
                {fmt(v, digits)}
              </span>
            ))}
          </div>
        ))}
      </div>
      {caption && <figcaption>{caption}</figcaption>}
    </figure>
  );
}
