import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import type { ClientMessage } from '@samrajya/shared';
import { RoomManager } from './roomManager.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';

function getLanIPv4Addresses(): string[] {
  const interfaces = os.networkInterfaces();
  const out: string[] = [];
  for (const entries of Object.values(interfaces)) {
    if (!entries) continue;
    for (const entry of entries) {
      if (entry.family === 'IPv4' && !entry.internal) {
        out.push(entry.address);
      }
    }
  }
  return out;
}

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

export function createSamrajyaServer(port = PORT, host = HOST) {
  const lanAddresses = getLanIPv4Addresses();
  const rooms = new RoomManager(lanAddresses, port);
  const clientDistDir = path.resolve(__dirname, '../../client/dist');

  const httpServer = http.createServer((req, res) => {
    const urlPath = (req.url || '/').split('?')[0];

    // CORS headers for dev flexibility
    res.setHeader('Access-Control-Allow-Origin', '*');

    if (urlPath === '/api/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, rooms: rooms.getRoomCount() }));
      return;
    }

    if (urlPath === '/api/info') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ lanAddresses, port }));
      return;
    }

    // Serve built production client on the same port
    if (fs.existsSync(clientDistDir)) {
      let target = path.join(clientDistDir, urlPath === '/' ? 'index.html' : urlPath);
      if (!target.startsWith(clientDistDir) || !fs.existsSync(target) || fs.statSync(target).isDirectory()) {
        target = path.join(clientDistDir, 'index.html');
      }
      const ext = path.extname(target);
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
      fs.createReadStream(target).pipe(res);
      return;
    }

    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Samrajya Game Server running. Run Vite client in dev mode or build client/dist.');
  });

  const wss = new WebSocketServer({
    server: httpServer,
    path: '/ws',
    perMessageDeflate: {
      zlibDeflateOptions: { level: 1, memLevel: 7 },
      zlibInflateOptions: { chunkSize: 16 * 1024 },
      clientNoContextTakeover: true,
      serverNoContextTakeover: true,
      threshold: 1024,
    },
  });

  wss.on('connection', (ws) => {
    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as ClientMessage;
        rooms.handleMessage(ws, msg);
      } catch {
        if (ws.readyState === 1) {
          ws.send(JSON.stringify({ type: 'error', message: 'Malformed client message.' }));
        }
      }
    });

    ws.on('close', () => {
      rooms.handleDisconnect(ws, false);
    });
  });

  const start = () =>
    new Promise<number>((resolve) => {
      httpServer.listen(port, host, () => {
        const addr = httpServer.address();
        const actualPort = typeof addr === 'object' && addr ? addr.port : port;
        resolve(actualPort);
      });
    });

  const close = () =>
    new Promise<void>((resolve) => {
      rooms.dispose();
      wss.close(() => {
        httpServer.close(() => resolve());
      });
    });

  return { httpServer, wss, rooms, start, close, lanAddresses };
}

// Direct CLI entry point (when run via `tsx src/index.ts` or `node dist/index.js`)
const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMain) {
  const srv = createSamrajyaServer(PORT, HOST);
  srv.start().then((actualPort) => {
    console.log(`\n  Samrajya Authoritative Server listening on port ${actualPort}`);
    console.log(`  Local: http://localhost:${actualPort}`);
    for (const ip of srv.lanAddresses) {
      console.log(`  LAN:   http://${ip}:${actualPort}`);
    }
    console.log('');
  });
}
