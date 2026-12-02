import { defineConfig } from 'vite';

// `base: './'` makes the build work from any sub-path (GitHub Pages, a folder on
// shared hosting, etc.) as well as from a domain root.
// BB_API=http://localhost:8787 (with `npm run preview:cf` running) sends the dev server's
// /api/* (and /media/*, uploaded files) to the Worker, to play as a member with the dev
// hooks; without it, as a guest.
export default defineConfig({
  base: './',
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1200,
  },
  server: {
    // (ws: the presence room's WebSocket, /api/presence)
    proxy: process.env.BB_API ? { '/api': { target: process.env.BB_API, ws: true }, '/media': process.env.BB_API } : undefined,
  },
});
