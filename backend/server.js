
import dns from 'node:dns';

dns.setServers(['8.8.8.8', '1.1.1.1']);

import http from 'node:http';
import app from './src/app.js';
import { connectDB } from './src/config/db.js';
import { env } from './src/config/env.js';
import { logger } from './src/config/logger.js';
import { ensureDefaultCatalog } from './src/config/seedDefaults.js';
import { initSocket } from './src/socket/index.js';
import { startJobWorker, stopJobWorker } from './src/services/jobQueue.service.js';

async function bootstrap() {
  await connectDB();
  await ensureDefaultCatalog();

  const server = http.createServer(app);
  initSocket(server);
  startJobWorker(30000);

  server.listen(env.port, () => {
    logger.info('Marketplace Backend running', {
      port: env.port,
      env: env.nodeEnv,
    });
  });

  const shutdown = (signal) => {
    logger.info('Shutdown signal received', { signal });
    stopJobWorker();
    server.close(() => {
      process.exit(0);
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

bootstrap().catch((err) => {
  logger.error('Failed to start server', { error: err.message });
  process.exit(1);
});

