import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createStore } from './src/db.js';
import { createAppHandler } from './src/app.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3456);
const HOST = process.env.HOST || '127.0.0.1';
const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'data', 'kala_art_space.db');

const store = createStore(DB_PATH);
const handler = createAppHandler(store);
const server = http.createServer(handler);

server.listen(PORT, HOST, () => {
  console.log(`Kala Art Space Kakkur is running at http://${HOST}:${PORT}`);
  console.log(`Database file: ${DB_PATH}`);
});

function shutdown() {
  server.close(() => {
    store.close();
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
