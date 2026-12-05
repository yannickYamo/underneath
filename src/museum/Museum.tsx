import { useCallback, useEffect, useRef, useState, type ComponentType } from 'react';
import { useReducedMotion } from 'motion/react';
import { MACHINES } from '../ui/Hero';
import { Boundary } from '../ui/Boundary';
import { token } from '../lib/dither';
import { World, type Palette } from './world';
import '../styles/museum.css';

const SHORT = ['The song', 'The rank', 'The photo', 'The track', 'The network'];

/** The front door: a hall to walk through. Each of the five machines is a book on a lectern. */
export default function Museum({ acts, brand }: { acts: ComponentType[]; brand: React.ReactNode }) {
  const reduce = !!useReducedMotion();
  const canvas = useRef<HTMLCanvasElement>(null);
  const world = useRef<World | null>(null);
  const book = useRef<HTMLDivElement>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);
  const back = useRef<HTMLElement | null>(null);
  const [near, setNear] = useState<number | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [shown, setShown] = useState(false);
  const [moved, setMoved] = useState(false);

  useEffect(() => {
    const c: Palette = {
      ground: token('--concrete-100'), paper: token('--concrete-50'), bone: token('--bone-50'), c200: token('--concrete-200'), c300: token('--concrete-300'), c500: token('--concrete-500'),
      g500: token('--graphite-500'), g600: token('--graphite-600'), g700: token('--graphite-700'), g800: token('--graphite-800'), ink: token('--ink-900'), cobalt: token('--cobalt-500'), cobaltLight: token('--cobalt-300'),
    };
    let w: World | null = null, dead = false;
    const start = () => {
      if (dead || !canvas.current) return;
      try { w = new World(canvas.current, c, {
        near: setNear,
        open: (i) => { back.current = document.activeElement as HTMLElement | null; setLeaving(false); setShown(false); setOpen(i); },
        shown: () => setShown(true),
        closed: () => { setOpen(null); setLeaving(false); },
        moved: () => setMoved(true),
      }, () => { const b = book.current?.getBoundingClientRect(); return b && b.width ? { cx: b.left + b.width / 2, cy: b.top + b.height / 2, w: b.width, h: b.height } : null; }, reduce, SHORT); } catch { location.hash = '#page'; return; } // no 3D after all: the page has the same five machines
      world.current = w;
    };
    // the covers and plinths are lettered in the page's own faces: wait for them
    (document.fonts?.ready ?? Promise.resolve()).then(start, start);
    return () => { dead = true; w?.dispose(); world.current = null; };
  }, [reduce]);

  const close = useCallback(() => { setLeaving(true); world.current?.close(); }, []);
  useEffect(() => {
    if (open === null || !shown) return;
    const t = setTimeout(() => closeBtn.current?.focus(), 60);
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', key);
    return () => { clearTimeout(t); window.removeEventListener('keydown', key); };
  }, [open, shown, close]);

  // the book is shut: hand the keyboard back to where it was
  useEffect(() => { if (open === null && back.current) { back.current.focus?.(); back.current = null; } }, [open]);

  const A = open !== null ? acts[open] : null;
  const busy = open !== null;
  return (
    <div className="museum">
      <canvas ref={canvas} className="museum-c" aria-label="A museum hall seen from above. Five lecterns each hold a book; a visitor walks between them." role="img" />
      <header className="museum-top" inert={busy}>
        <a className="brand" href="#museum">{brand}Underneath</a>
        <a className="museum-page" href="#page">Read it as a page</a>
      </header>
      <div className={`museum-intro${moved || busy ? ' gone' : ''}`} aria-hidden={moved || busy}>
        <h1>Five everyday machines, opened up.</h1>
        <p>Walk with the arrow keys, or press on the floor. Stop at a book and it opens.</p>
      </div>
      <nav className="museum-rail" aria-label="The five books" inert={busy}>
        <p className="museum-near" aria-live="polite">{near !== null && !busy ? <><b>{String(near + 1).padStart(2, '0')}</b> {MACHINES[near].title}<span> · stop here, or press Enter</span></> : ' '}</p>
        <ol>
          {MACHINES.map((m, i) => (
            <li key={m.id}><button type="button" aria-current={near === i} onClick={() => world.current?.goTo(i)}><span>{String(m.n).padStart(2, '0')}</span>{SHORT[i]}</button></li>
          ))}
        </ol>
      </nav>
      {A && open !== null && (
        <div ref={book} className={`book${shown && !leaving ? ' shown' : ''}`} role="dialog" aria-modal="true" aria-label={MACHINES[open].title}>
          <button ref={closeBtn} type="button" className="book-x" onClick={close}>Close the book<kbd>Esc</kbd></button>
          <div className="book-pages"><Boundary name={MACHINES[open].title}><A /></Boundary></div>
        </div>
      )}
    </div>
  );
}
