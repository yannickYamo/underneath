import { Hero, MACHINES } from './ui/Hero';
import { Boundary } from './ui/Boundary';
import Song from './acts/Song';
import Rank from './acts/Rank';
import Photo from './acts/Photo';
import Track from './acts/Track';
import Learn from './acts/Learn';

const acts = [Song, Rank, Photo, Track, Learn];

function Brand() {
  return (
    <svg width="22" height="22" viewBox="0 0 32 32" aria-hidden="true">
      <path d="M16 5l11 6-11 6-11-6z" fill="var(--accent)" />
      <path d="M5 11v10l11 6V17z" fill="var(--slab-left)" />
      <path d="M27 11v10l-11 6V17z" fill="var(--slab-right)" />
    </svg>
  );
}

export default function App() {
  return (
    <>
      <nav className="nav" aria-label="Machines">
        <div className="wrap">
          <a className="brand" href="#top"><Brand />Underneath</a>
          {MACHINES.map((m) => <a key={m.id} className="l" href={`#${m.id}`}>{String(m.n).padStart(2, '0')} {['The song', 'The rank', 'The photo', 'The track', 'The network'][m.n - 1]}</a>)}
        </div>
      </nav>
      <main id="top">
        <Hero />
        {acts.map((A, i) => (
          <Boundary key={i} name={MACHINES[i].title}><A /></Boundary>
        ))}
      </main>
    </>
  );
}
