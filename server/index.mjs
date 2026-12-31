import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRoomService } from './rooms.mjs';
import { attachRoomSockets } from './socket.mjs';
import { createFeedbackHandler } from './feedback.mjs';
import { STEP } from '../public/engine.mjs';

// Analytics is an optional add-on. A missing/broken analytics module must
// never prevent the web server or Socket.IO room service from starting.
let createPlayerStatsHandler=null;
try { ({createPlayerStatsHandler}=await import('./player-stats.mjs')); }
catch { console.warn('Player stats module unavailable; game server will continue.'); }


const publicDir = fileURLToPath(new URL('../public/', import.meta.url));
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.txt': 'text/plain; charset=utf-8',
};

export function createApp({feedbackOptions,playerStatsOptions} = {}) {
  let playerStats=null;
  try { playerStats=createPlayerStatsHandler?.(playerStatsOptions); }
  catch { console.warn('Player stats initialization failed; game server will continue.'); }
  const feedback = createFeedbackHandler(feedbackOptions);
  const rooms = createRoomService();
  function json(res, status, body) {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(body));
  }
  const server=createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      if (await feedback(req,res,url,json)) return;
      if (url.pathname === '/api/player-stats' || url.pathname === '/api/player-stats/admin') {
        if (!playerStats) return json(res,503,{error:'Player stats unavailable. Gameplay is unaffected.'});
        await playerStats(req,res,url,json);
        return;
      }
      if (req.method === 'POST' && url.pathname === '/api/room') {
        if (!req.headers['content-type']?.includes('application/json')) {
          return json(res, 400, { error: 'Expected JSON' });
        }
        let body = '';
        for await (const chunk of req) {
          body += chunk.toString();
          if (body.length > 16384) {
            return json(res, 413, { error: 'Request too large' });
          }
        }
        let input;
        try { input = JSON.parse(body); }
        catch { return json(res, 400, { error: 'Invalid JSON' }); }
        const result = rooms.handle(input);
        return json(res, result.status, result.body);
      }

      if (req.method !== 'GET' && req.method !== 'HEAD') {
        return json(res, 405, { error: 'Method not allowed' });
      }
      const pathname = url.pathname === '/' ? '/play.html' : decodeURIComponent(url.pathname);
      const filename = path.resolve(publicDir, '.' + pathname);
      if (!filename.startsWith(publicDir) || !types[path.extname(filename)]) {
        return json(res, 404, { error: 'Not found' });
      }
      let info;
      try { info = await stat(filename); }
      catch { return json(res, 404, { error: 'Not found' }); }
      if (!info.isFile()) return json(res, 404, { error: 'Not found' });
      res.writeHead(200, {
        'Content-Type': types[path.extname(filename)],
        'Content-Length': info.size,
        'Cache-Control': ['/feedback-admin.html','/player-stats.html'].includes(pathname) ? 'no-store' : 'no-cache',
        ...(['/feedback-admin.html','/player-stats.html'].includes(pathname) ? {'Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'", 'Referrer-Policy':'no-referrer', 'X-Robots-Tag':'noindex, nofollow'} : {}),
        'X-Content-Type-Options': 'nosniff',
      });
      if (req.method === 'HEAD') return res.end();
      createReadStream(filename).on('error', () => res.destroy()).pipe(res);
    } catch (error) {
      if (!res.headersSent) json(res, 500, { error: 'Server error' });
      else res.destroy();
      console.error(error);
    }
  });
  // Same port for the website, the compatibility HTTP API, and Socket.IO.
  server.io=attachRoomSockets(server,rooms);
  // Rooms continue at 25 Hz independently of network messages.
  const timer=setInterval(()=>rooms.tick(),STEP);
  timer.unref();
  server.once('close',()=>clearInterval(timer));
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const host = process.env.HOST || (process.env.RENDER ? '0.0.0.0' : '127.0.0.1');
  const port = Number(process.env.PORT || 5173);
  createApp().listen(port, host, () => console.log('Maze Fuse is running at http://' + host + ':' + port));
}
