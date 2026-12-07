/* The five experiments: what each is called, and the heights of the cabinet cells that stand for it. */
export const MACHINES = [
  { id: 'song', n: 1, title: 'Name a song from five seconds of noise', name: 'song recognition',
    h: [0.3, 1.1, 0.5, 0.2, 0.6, 1.9, 0.9, 0.3, 0.4, 1.2, 2.6, 0.8, 0.2, 0.5, 1.0, 0.4], answer: 10 },
  { id: 'rank', n: 2, title: 'Find the page that matters', name: 'web search',
    h: [0.8, 0.2, 1.4, 0.3, 0.2, 2.8, 0.2, 0.9, 1.1, 0.2, 0.6, 0.2, 0.3, 1.6, 0.2, 0.5], answer: 5 },
  { id: 'photo', n: 3, title: 'Shrink a photo to a tenth', name: 'photo compression',
    h: [2.4, 1.5, 0.9, 0.5, 1.5, 0.9, 0.5, 0.3, 0.9, 0.5, 0.3, 0.2, 0.5, 0.3, 0.2, 0.12], answer: 0 },
  { id: 'track', n: 4, title: "Know it's the same person after a bus", name: 'people counting',
    h: [0.12, 0.12, 1.6, 1.6, 0.12, 0.12, 0.12, 0.12, 0.12, 0.5, 0.12, 0.12, 1.1, 0.12, 0.12, 1.3], answer: 9 },
  { id: 'learn', n: 5, title: 'Teach a computer to tell things apart', name: 'spam filter',
    h: [2.2, 1.6, 1.3, 1.6, 1.6, 0.8, 0.5, 1.0, 1.3, 0.5, 0.15, 0.7, 1.7, 1.1, 0.8, 1.3], answer: 10 },
] as const;
