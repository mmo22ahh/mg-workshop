const path = require('path');
const server = require('./server.js');

const dataDir = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.resolve(__dirname, 'server-data');

const envPort = parseInt(process.env.PORT || '', 10);
const startPort = Number.isFinite(envPort) && envPort > 0 ? envPort : 3000;
const endPort = Number.isFinite(envPort) && envPort > 0 ? envPort : 3010;

server.start(
  dataDir,
  (port, persistNow, srv) => {
    console.log(`المتخصص cloud server listening on port ${port}`);
    console.log(`Data directory: ${dataDir}`);
    const shutdown = () => {
      try { persistNow(); } catch (_) {}
      try { srv.close(); } catch (_) {}
      process.exit(0);
    };
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
  },
  startPort,
  {
    allowLocalhostBypass: process.env.ALLOW_LOCALHOST_BYPASS === 'true',
    host: process.env.HOST || null,
    endPort,
    defaultPin: process.env.WORKSHOP_PIN || '',
  }
);
