# Underneath

**The maths underneath the apps you use every day.** Five everyday apps, opened up so you can play with the idea inside each one.

**[Launch the live Underneath experiments →](https://yannickyamo.github.io/underneath/)**

[Jump straight to the lidar tracking experiment →](https://yannickyamo.github.io/underneath/#track)

![The museum: a paper hall of iron and glass with paintings, banners and visitors, and five books on lecterns](docs/museum.webp)

## A museum you walk through

You start in a paper hall of iron and glass. Walk with the arrow keys, or press on the floor. Each experiment is a book on a lectern: stop in front of one and it opens. The scene is on the left page, the steps on the right, and you can move everything. There is a cat to stroke, too, and a few other surprises.

![A book open in the hall: the scene on the left page, its steps on the right](docs/museum-book.webp)

Prefer to scroll? **Read it as a page** in the top corner.

## The five experiments

| | Everyday app | The idea underneath |
|---|---|---|
| 01 | **How your phone recognises a song** | Spectrogram peaks hashed into fingerprints, then a vote |
| 02 | **How PageRank scores web pages** | A random surfer whose time on each page settles into a rank |
| 03 | **How to shrink a photo** | The singular value decomposition: keep the heavy layers |
| 04 | **How lidar tracks pedestrians through occlusion** | A lidar's scan pattern, a Kalman filter, and a Mahalanobis test that keeps the ID |
| 05 | **How a neural network learns to tell two groups apart** | A small neural network trained by gradient descent |

![The song: peaks kept on a landscape of sound](docs/song.webp)

Each one starts with what the app does, explains how it works in a few lines, then lets you try it. Every step has one equation, with your own numbers under it to drag. **Go deeper** opens the full derivation, and **In-depth exploration** opens every step at once, as one flow. At the end, a short summary of your experiment updates as you change things.

![The close of the song experiment: your set-up, the figures it produced, and why](docs/conclusion.webp)

## Why I built this

A passion project. Some of it comes from work I have done in the past, the rest from things I always wanted to understand properly. Most explanations are either a wall of equations or a story with the maths taken out; this is the real maths, drawn, with every number yours to change.

## How it is made

Everything runs in your browser, with no server and no key. It uses React, TypeScript and Vite, three.js for the hall, a small isometric SVG engine for the scenes, and KaTeX for the equations. The maths is checked by tests against values worked out by hand.

```bash
npm install
npm run dev      # live reload
npm test         # the maths checks
npm run build    # a static site in dist/
```

## Licence

MIT. See [LICENSE](LICENSE).
