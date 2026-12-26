# Arrow over Black Sand

**[Play with it live](https://arrow.relate.design)** (desktop Chrome or Edge)

A real-time 3D scene that runs in the browser: a glowing arrow flies over black Icelandic sand, bends, slows time and heads out to sea. Built with Three.js and custom shaders, with no 3D models and no game engine.

## What you need

A desktop computer with a recent Chrome or Edge, hardware acceleration on and a decent graphics card. It was tuned on an Apple M1 Max. The first load is large (the air simulation alone is about 160 MB), so give it a moment.

## Controls

| Key | Action |
|---|---|
| Space | play, pause |
| 5 – 9 | camera takes |
| Drag | look around |
| V | free camera (W A S D, Q E, mouse, scroll) |
| P | settings and weather |
| E | render to file |
| H | hide panels |

## How we made it

We started with frames in Figma, turned them into test videos with Seedance, and used those as the reference for Claude to rebuild the scene in code. We art-directed the build until it felt real. Art direction: [@artemhertz](https://x.com/artemhertz).

## What is inside

2,097,152 grains of dust, carried by an air flow precalculated on roughly 19 million cells. 170,000 water drops. Sky, clouds and sand texture sampled from our references. Motion blur, depth of field, bloom and grain.

## Run it

Open `index.html` to view it. Keep the `air` folder next to it.

To change the code (Node.js 22 or newer):

```
cd source
npm install
npm run dev
```

Then open http://localhost:5187.

## Folders

`index.html` and `air/` are the ready-to-view build. `source/src` is the scene, `source/sim` is the offline dust simulation (Metal, macOS), and `source/render` and `source/tools` handle video export and packaging.

## Continue with Claude

Open this folder in Claude Code. It reads `CLAUDE.md`, which records what was decided, what was rejected and how to check changes. The project notes are written in Russian.

## Licence

MIT. See `LICENSE`.
