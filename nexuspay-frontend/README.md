# NexusPay frontend

Use Node 22 and run `npm ci`, then `npm run dev -- --port 3000 --strictPort`. Start the Python API on port 4100 as described in the [project setup](../README.md). Vite proxies /api. Production Nginx expects the backend at backend:8001.

Run `npm run lint`, `npm test` and `npm run build` to verify a change. Artwork uses CSS perspective and SVG paths. Pointer and scroll effects respect reduced-motion preferences.
