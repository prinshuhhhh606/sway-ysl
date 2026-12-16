import dns from 'node:dns';
import http from 'node:http';
import { connectDB, disconnectDB } from './src/config/db.js';
import { env } from './src/config/env.js';
import { logger } from './src/config/logger.js';

if (process.env.NODE_ENV !== 'production' || process.env.FORCE_PUBLIC_DNS === 'true') {
  try {
    dns.setServers(['8.8.8.8', '1.1.1.1']);
  } catch {
    // Fall back to system DNS if custom resolvers are unavailable
  }
}

// @desc    Bootstrap HTTP server, connect MongoDB, warm default catalog/GridFS media, init Socket.IO & job worker
// @layer   Server Entry
// @access  Internal
// Ye function server module ke 'bootstrap' operation se related hai — MongoDB connect karke Express app, Socket.IO gateway aur background job worker start karta hai.
async function bootstrap() {
  const bootStart = performance.now();
  logger.info('Bootstrapping SWAYYSL backend...', {
    port: env.port,
    env: env.nodeEnv,
  });

  // Connect to MongoDB in parallel with importing Express routes & services
  const [
    ,
    { default: app },
    { ensureDefaultCatalog },
    { PRIVATE_UPLOADS_DIR, UPLOADS_DIR },
    {
      PRIVATE_UPLOAD_BUCKET,
      PUBLIC_UPLOAD_BUCKET,
      syncLocalDirectoryToGridFS,
    },
    { initSocket, closeSocket },
    { startJobWorker, stopJobWorker },
  ] = await Promise.all([
    connectDB(),
    import('./src/app.js'),
    import('./src/config/seedDefaults.js'),
    import('./src/middleware/upload.middleware.js'),
    import('./src/utils/mediaStorage.js'),
    import('./src/socket/index.js'),
    import('./src/services/jobQueue.service.js'),
  ]);

  await Promise.all([
    ensureDefaultCatalog(),
    syncLocalDirectoryToGridFS(UPLOADS_DIR, PUBLIC_UPLOAD_BUCKET).catch(() => 0),
    syncLocalDirectoryToGridFS(PRIVATE_UPLOADS_DIR, PRIVATE_UPLOAD_BUCKET).catch(() => 0),
  ]);

  const server = http.createServer(app);
  // Keep alive longer than Render/reverse-proxy 60s idle timeout to prevent intermittent 502s
  server.keepAliveTimeout = 65000;
  server.headersTimeout = 66000;

  initSocket(server);
  startJobWorker(30000);

  server.on('error', (err) => {
    logger.error('HTTP server failed to bind port', {
      port: env.port,
      code: err?.code,
      error: err?.message || String(err),
    });
    process.exit(1);
  });

  // @desc    Bind HTTP server to configured port on 0.0.0.0 and log startup latency
  // @layer   Server Lifecycle
  // @access  Internal
  // Ye callback Express/HTTP server ko configured port par listen karwata hai aur boot timing log karta hai.
  server.listen(env.port, '0.0.0.0', () => {
    logger.info('Marketplace Backend running', {
      port: env.port,
      env: env.nodeEnv,
      startupMs: Math.round(performance.now() - bootStart),
    });
  });

  let shuttingDown = false;
  // @desc    Gracefully drain HTTP server, stop background jobs, close Socket.IO, and disconnect MongoDB on OS signals
  // @layer   Server Lifecycle
  // @access  Internal
  // Ye function server module ke 'shutdown' operation se related hai — SIGINT/SIGTERM aane par active jobs/sockets/DB safely band karta hai.
  const shutdown = async (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info('Shutdown signal received', { signal });

    const forceTimer = setTimeout(() => {
      logger.error('Forced shutdown after timeout', { signal });
      process.exit(1);
    }, 10000);
    forceTimer.unref();

    stopJobWorker();
    await closeSocket();

    // @desc    Close HTTP keep-alive connections cleanly before disconnecting MongoDB
    // @layer   Server Lifecycle
    // @access  Internal
    // Ye callback HTTP server close hone par MongoDB disconnect karke process cleanly exit karta hai.
    server.close(async () => {
      await disconnectDB().catch(() => {});
      clearTimeout(forceTimer);
      process.exit(0);
    });
  };

  // @desc    Handle Ctrl+C interrupt signal for graceful shutdown
  // @layer   Process Signal Handler
  // @access  Internal
  // Ye handler SIGINT receive hone par graceful shutdown sequence run karta hai.
  process.on('SIGINT', () => void shutdown('SIGINT'));

  // @desc    Handle orchestrator termination signal (Docker/Render/PM2) for graceful shutdown
  // @layer   Process Signal Handler
  // @access  Internal
  // Ye handler SIGTERM receive hone par graceful shutdown sequence run karta hai.
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

// @desc    Log unhandled Promise rejections safely without crashing live requests blindly
// @layer   Process Guard
// @access  Internal
// Ye handler unhandledRejection promises ke error message ko structured logger mein record karta hai.
process.on('unhandledRejection', (reason) => {
  logger.error('Unhandled promise rejection', {
    error: reason instanceof Error ? reason.message : String(reason),
  });
});

// @desc    Log fatal synchronous uncaught exceptions and exit fast
// @layer   Process Guard
// @access  Internal
// Ye handler uncaughtException error log karke process ko safely fail-fast exit karta hai.
process.on('uncaughtException', (err) => {
  logger.error('Uncaught exception', { error: err.message });
  process.exit(1);
});

// @desc    Launch server bootstrap sequence and abort on startup failure
// @layer   Server Entry
// @access  Internal
// Ye startup call bootstrap run karta hai aur agar DB ya server init fail ho toh error log karke process exit karta hai.
bootstrap().catch((err) => {
  logger.error('Failed to start server', { error: err.message });
  process.exit(1);
});
