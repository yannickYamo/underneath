import ElasticSlider from '../vendor/reactbits/ElasticSlider';
import '../vendor/reactbits/ElasticSlider.css';

/** One parameter the reader can move: its name, its value, and an elastic slider (React Bits). */
export function Param({ label, value, min, max, step = 0, onChange, format }: {
  label: string; value: number; min: number; max: number; step?: number;
  onChange: (v: number) => void; format?: (v: number) => string;
}) {
  return (
    <div className="param">
      <div className="param-h"><span>{label}</span><output>{format ? format(value) : String(value)}</output></div>
      <ElasticSlider
        value={value} startingValue={min} maxValue={max} isStepped={step > 0} stepSize={step}
        onChange={onChange} valuePosition="none" thickness={3} activeThickness={7} maxStretch={14} bounce={0.2}
        rangeColor="var(--accent)" trackColor="var(--line)" thumb thumbColor="var(--raised)"
        ariaLabel={label} style={{ width: '100%' }}
      />
    </div>
  );
}

/** A small set of named choices, as one segmented row. */
export function Choice<T extends string | number>({ label, value, options, onChange }: {
  label: string; value: T; options: { v: T; t: string }[]; onChange: (v: T) => void;
}) {
  return (
    <div className="param">
      <div className="param-h"><span>{label}</span></div>
      <div className="seg" role="radiogroup" aria-label={label}>
        {options.map((o) => (
          <button key={String(o.v)} type="button" role="radio" aria-checked={o.v === value} onClick={() => onChange(o.v)}>{o.t}</button>
        ))}
      </div>
    </div>
  );
}
