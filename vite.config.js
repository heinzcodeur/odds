import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { createApiMiddleware, startDailyFootballRefresh, startLocalKickoffs } from './database.js';

function configureOddsServer(server) {
  server.middlewares.use(createApiMiddleware({ localKickoffs: true }));
  const stopRefresh = startDailyFootballRefresh();
  const stopKickoffs = startLocalKickoffs();
  server.httpServer?.once('close', () => { stopRefresh(); stopKickoffs(); });
}

export default defineConfig({
  plugins: [react(), {
    name: 'odds-mysql-api',
    configureServer: configureOddsServer,
    configurePreviewServer: configureOddsServer,
  }],
});
