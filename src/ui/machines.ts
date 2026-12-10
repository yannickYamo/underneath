/* The five experiments: what each is called, and the heights of the cabinet cells that stand for it. */
export const MACHINES = [
  { id: 'song', n: 1, title: 'How your phone recognises a song', name: 'song recognition',
    h: [0.3, 1.1, 0.5, 0.2, 0.6, 1.9, 0.9, 0.3, 0.4, 1.2, 2.6, 0.8, 0.2, 0.5, 1.0, 0.4], answer: 10 },
  { id: 'rank', n: 2, title: 'How PageRank scores web pages', name: 'web search',
    h: [0.8, 0.2, 1.4, 0.3, 0.2, 2.8, 0.2, 0.9, 1.1, 0.2, 0.6, 0.2, 0.3, 1.6, 0.2, 0.5], answer: 5 },
  { id: 'photo', n: 3, title: 'How to shrink a photo', name: 'photo compression',
    h: [2.4, 1.5, 0.9, 0.5, 1.5, 0.9, 0.5, 0.3, 0.9, 0.5, 0.3, 0.2, 0.5, 0.3, 0.2, 0.12], answer: 0 },
  { id: 'track', n: 4, title: 'How lidar tracks pedestrians through occlusion', name: 'people counting',
    h: [0.12, 0.12, 1.6, 1.6, 0.12, 0.12, 0.12, 0.12, 0.12, 0.5, 0.12, 0.12, 1.1, 0.12, 0.12, 1.3], answer: 9 },
  { id: 'learn', n: 5, title: 'How a neural network learns to tell two groups apart', name: 'spam filter',
    h: [2.2, 1.6, 1.3, 1.6, 1.6, 0.8, 0.5, 1.0, 1.3, 0.5, 0.15, 0.7, 1.7, 1.1, 0.8, 1.3], answer: 10 },
] as const;
