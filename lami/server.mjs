import {createServer} from 'node:http';
import {randomBytes, randomInt} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {newGame, play, view} from './rules.mjs';

const assets = new Map([
  ['index.html', 'text/html'], ['styles.css', 'text/css'],
  ['app.mjs', 'text/javascript'], ['rules.mjs', 'text/javascript'],
]);

function snapshot(room, seat) {
  return {code: room.code, seat, players: room.players.map(p => p.name), game: room.game && view(room.game, seat)};
}

function send(res, status, payload) {
  res.writeHead(status, {'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store'});
  res.end(JSON.stringify(payload));
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size <= 16_384) chunks.push(chunk);
    else throw Error('請求過大。');
  }
  const body = JSON.parse(Buffer.concat(chunks).toString());
  if (!body || typeof body !== 'object') throw Error('請求格式有誤。');
  return body;
}

export function createApp() {
  const rooms = new Map();
  const publish = room => {
    for (const [res, seat] of room.listeners) {
      if (res.writableLength > 64_000) res.destroy();
      else res.write(`data: ${JSON.stringify(snapshot(room, seat))}\n\n`);
    }
  };
  return createServer(async (req, res) => {
    const path = (req.url || '/').split('?')[0];
    const route = path.replace(/^\/lami(?=\/)/, '');
    if (req.method === 'GET' && path === '/lami') {
      res.writeHead(308, {Location: '/lami/'}).end();
      return;
    }
    try {
      if (req.method === 'GET' && route === '/api/events') {
        const room = rooms.get(req.headers['x-room']);
        const seat = room?.players.findIndex(p => p.token === req.headers.authorization) ?? -1;
        if (seat < 0) return send(res, 404, {error: '找不到房間或座位。'});
        res.writeHead(200, {
          'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform',
          'X-Accel-Buffering': 'no',
        });
        res.write(`data: ${JSON.stringify(snapshot(room, seat))}\n\n`);
        room.listeners.set(res, seat);
        const heartbeat = setInterval(() => res.write(': ping\n\n'), 15_000);
        res.on('close', () => {
          clearInterval(heartbeat);
          room.listeners.delete(res);
          room.touched = Date.now();
        });
        return;
      }
      if (req.method === 'POST' && route === '/api/action') {
        const body = await readBody(req);
        const {type, code} = body;
        let room = rooms.get(code);
        if (type === 'create' || type === 'join') {
          const name = typeof body.name === 'string' && body.name.trim().slice(0, 24);
          if (!name) throw Error('請輸入暱稱。');
          if (type === 'create') {
            for (const [key, old] of rooms) {
              if (!old.listeners.size && Date.now() - old.touched > 86_400_000) rooms.delete(key);
            }
            if (rooms.size >= 1000) throw Error('目前房間已滿。');
            let roomCode;
            do { roomCode = randomBytes(4).toString('hex').toUpperCase(); } while (rooms.has(roomCode));
            room = {code: roomCode, players: [], game: null, listeners: new Map(), touched: Date.now()};
            rooms.set(roomCode, room);
          }
          if (!room) throw Error('找不到這個房間。');
          if (room.game || room.players.length >= 4) throw Error('房間已滿或遊戲已開始。');
          const token = randomBytes(24).toString('hex');
          room.players.push({name, token});
          room.touched = Date.now();
          publish(room);
          return send(res, 200, {token, state: snapshot(room, room.players.length - 1)});
        }
        const seat = room?.players.findIndex(p => p.token === req.headers.authorization) ?? -1;
        if (seat < 0) throw Error('找不到房間或座位。');
        if (type === 'start') {
          if (seat !== 0 || room.game || room.players.length < 2) throw Error('需要房主和至少兩位玩家才可開始。');
          room.game = newGame(room.players.map(p => p.name), () => randomInt(2 ** 32) / 2 ** 32);
        } else {
          if (!room.game) throw Error('請等待房主開始。');
          play(room.game, seat, body);
        }
        room.touched = Date.now();
        publish(room);
        return send(res, 200, {state: snapshot(room, seat)});
      }
      const file = route === '/' ? 'index.html' : route.slice(1);
      if (req.method === 'GET' && assets.has(file)) {
        const data = await readFile(new URL(file, import.meta.url));
        res.writeHead(200, {'Content-Type': `${assets.get(file)}; charset=utf-8`, 'X-Content-Type-Options': 'nosniff'});
        return res.end(data);
      }
      send(res, 404, {error: '找不到此頁。'});
    } catch (error) {
      send(res, 400, {error: error instanceof SyntaxError ? '請求格式有誤。' : error.message});
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT || 3000);
  createApp().listen(port, process.env.HOST || '127.0.0.1', () => console.log(`http://localhost:${port}/lami/`));
}
