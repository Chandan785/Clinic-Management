const { config, validateRuntimeConfig } = require('./config/env');
const { pool } = require('./config/database');
const { createApp } = require('./app');

async function start() {
  validateRuntimeConfig(config);

  const app = createApp();
  const server = app.listen(config.port, () => {
    console.log(`Clinic Management API listening on port ${config.port} (${config.nodeEnv})`);
  });

  const shutdown = async (signal) => {
    console.log(`Received ${signal}. Shutting down gracefully...`);
    server.close(async () => {
      try {
        await pool.end();
      } catch (err) {
        console.error('Error closing database pool:', err.message);
      }
      process.exit(0);
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

start().catch((err) => {
  console.error('Failed to start server:', err.message);
  process.exit(1);
});
