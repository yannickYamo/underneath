# Underneath

**The maths underneath the machines you use.** Five everyday machines, opened up so you can move their parts and watch the mathematics work.

**[Open it →](https://yannickyamo.github.io/underneath/)**

![The museum: a paper hall of iron and glass with paintings, banners and visitors, and five books on lecterns](docs/museum.webp)

## A museum you walk through

The site opens in a hall of iron and glass, made of paper: printed card walls, paintings in the gallery, bunting under the roof, and cut-out visitors strolling past. Round it, printed fainter on the same page, are a formal garden with a basin of toy boats, a street, and a row of Paris buildings; everything folds up off the page as you come level with it. There is a cat to stroke (it will follow you), pigeons that scatter, and a balloon that gets away if you tap it. You walk one of the visitors through the hall with the arrow keys, or by pressing on the floor. Each of the five machines is a book on a lectern. Stop in front of one and the book lifts, turns to you and opens: the machine is on the left page, its steps on the right, and everything on both pages can be moved.

![A book open in the hall: the machine on the left page, its steps on the right](docs/museum-book.webp)

Prefer to scroll? **Read it as a page** in the top corner shows the same five machines one under the other.

## Why I built this

This is a passion project. I like knowing how things work, and the ideas inside the machines we use every day are some of the most beautiful I know: a phone naming a song in a noisy bar, a search engine picking one page out of billions, a sensor keeping track of someone it can no longer see.

Most explanations of these ideas are either a wall of equations or a story with the maths taken out. I wanted the third thing: the real mathematics, drawn, with every number yours to change. Drag a value and the equation, the picture and the outcome move together.

Some of it comes from work I have done in the past, the rest from things I always wanted to understand properly.

## The five machines

| | Machine | The idea underneath |
|---|---|---|
| 01 | **Name a song from five seconds of noise** | The Fourier transform, spectral peaks, fingerprints and a vote |
| 02 | **Find the page that matters** | A random surfer, a Markov chain, and the shares it settles on |
| 03 | **Shrink a photo to a tenth** | The singular value decomposition: keep the heavy layers |
| 04 | **Follow someone you can't see** | A lidar's scan pattern and a Kalman filter that predicts, then corrects |
| 05 | **Teach a machine to tell apart** | A small neural network learning by gradient descent |

### 01 · The song
Scrub through the sound, keep its peaks, pair them into fingerprints, and watch the votes pile up on one song.

![The song: peaks kept on a landscape of sound](docs/song.webp)

### 02 · The rank
Tap two towers to add or cut a link. The city re-ranks at once.

![The rank: a city of pages, sized by their share of visitors](docs/rank.webp)

### 03 · The photo
Peel a photo into layers and choose how many to keep. Drop in a photo of your own.

![The photo: a picture rebuilt from its heaviest layers](docs/photo.webp)

### 04 · The track
Move the walker, raise the pole, park a bus in the way, and change how the laser rows are spaced.

![The track: a lidar on a pole, its rows matched to distance](docs/track.webp)

### 05 · The network
Plant examples of two kinds and watch a small network find the rule that separates them.

![The network: examples on a sheet above the landscape it rolls down](docs/learn.webp)

## What you can do in each one

- **Follow a few steps** beside a live scene. Each step is two or three sentences and one equation.
- **Drag the numbers.** Under every equation sits the same line with your own values; the underlined ones are yours to drag.
- **Go deeper.** Each step opens into its full derivation, one line at a time, still running on your numbers.
- **Read what your experiment came to.** Every machine closes with a plain account of the set-up you chose and what it did, which rewrites itself as you change things.

![The close of the song machine: your set-up, the figures it produced, and why](docs/conclusion.webp)

## How it is made

Everything is computed in your browser: the spectrograms, the ranking, the decomposition, the filter and the network all run live on the page. There is no server and no key, so it works anywhere a static page does.

- React and TypeScript, built with Vite
- three.js for the museum hall, and its own small isometric SVG engine for the scenes inside the books
- KaTeX for the equations
- The maths of every machine is checked by tests against values worked by hand

## Run it yourself

```bash
npm install
npm run dev      # the page, with live reload
npm test         # the maths checks
npm run build    # a static site in dist/
```

Pushing to `main` builds the site and publishes it with GitHub Pages.
