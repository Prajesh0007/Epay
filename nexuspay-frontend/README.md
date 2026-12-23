# NexusPay website

React 19, Vite and TypeScript. `src/app` holds the dashboard pages, `src/pages` the public ones and `src/ui` the shared parts.

The 3D scenes live in `src/three`. One worker draws all of them, so the page stays responsive. Scenes start when they come near the screen, stand still for people who prefer reduced motion, and become a flat drawing where 3D would be slow. `src/reactbits` contains small effects based on [React Bits](https://reactbits.dev).

Run `npm run dev` with the API on port 4100. `smoke.py` checks the whole product in a browser.
