#!/usr/bin/env node
/**
 * PatronWall v1.2.0 Server Entrypoint.
 * Voluntary Pi-Only Creator Tips, Open-Source Sponsorship & OBS Broadcast Studio
 * (Zero-Secret, Non-Custodial, 0% Platform Fee).
 */
import path from 'node:path';
import { loadConfig } from './config.mjs';
import { PatronWallDb } from './storage/db.mjs';
import { createPatronWallApp } from './server/app.mjs';

const config = loadConfig(process.env);
const dbPath = path.join(config.dataDir, 'patronwall.sqlite');
const db = new PatronWallDb(dbPath);

if (config.creatorAddressError) {
  console.warn(`[PatronWall] Ignoring invalid CREATOR_ADDRESS from environment: ${config.creatorAddressError}`);
}

const app = createPatronWallApp({ config, db, autoStartStream: true });

app.server.listen(config.port, config.host, () => {
  console.log(
    `[PatronWall v1.2.0] Broadcast Studio listening on http://${config.host}:${config.port} (previewMode=${config.previewMode}, dataDir=${config.dataDir})`,
  );
});

let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[PatronWall] Received ${signal}, shutting down cleanly...`);
  try {
    await app.close();
    db.close();
  } finally {
    process.exit(0);
  }
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
