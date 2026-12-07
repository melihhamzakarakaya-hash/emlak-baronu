// Emlak Baronu sunucusu: Express + Socket.io
// Oyun durumu ve kurallar sunucuda; istemciler sadece hamle gönderir ve kendi görünümlerini alır.
import express from 'express';
import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { Server, type Socket } from 'socket.io';
import { RoomManager, type Room } from '../../shared/src/rooms';
import type { BotLevel, GameType } from '../../shared/src/index';

const PORT = Number(process.env.PORT) || 3001;
const ORIGINS = process.env.CLIENT_ORIGIN?.split(',').map((s) => s.trim()) ?? '*';

const app = express();
const http = createServer(app);
const io = new Server(http, { cors: { origin: ORIGINS }, pingInterval: 10000, pingTimeout: 8000 });
const rooms = new RoomManager();

app.get('/health', (_req, res) => res.json({ ok: true, rooms: rooms.rooms.size }));

// Derlenmiş istemci varsa aynı sunucudan servis et (Render'da tek servis yeterli)
const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../client/dist');
if (existsSync(dist)) {
  app.use(express.static(dist));
  app.get('*', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const GAMES: GameType[] = ['deal', 'board', 'ciz'];
const LEVELS: BotLevel[] = ['easy', 'medium', 'hard'];

type Ack = (res: any) => void;
const safeAck = (ack: unknown): Ack => (typeof ack === 'function' ? (ack as Ack) : () => {});

function broadcast(room: Room) {
  for (const [sid, seatId] of room.sockets) io.to(sid).emit('room:state', rooms.stateFor(room, seatId));
}

function attach(socket: Socket, room: Room, seatId: string) {
  // Eski bağlantıyı (aynı koltuk) kopar
  for (const [sid, sId] of room.sockets) if (sId === seatId && sid !== socket.id) room.sockets.delete(sid);
  room.sockets.set(socket.id, seatId);
  socket.data.code = room.code;
  socket.data.seatId = seatId;
  const seat = room.seats.find((s) => s.id === seatId)!;
  const wasDisconnected = !seat.connected;
  seat.connected = true;
  room.host?.setConnected(seatId, true);
  if (wasDisconnected && room.host) room.host.systemLog(`🔌 ${seat.name} geri döndü.`);
  socket.join(room.code);
}

function ctxOf(socket: Socket) {
  const room = rooms.rooms.get(socket.data.code);
  const seat = room?.seats.find((s) => s.id === socket.data.seatId);
  return room && seat ? { room, seat } : null;
}

io.on('connection', (socket) => {
  socket.on('room:create', (p: any, ack: unknown) => {
    const reply = safeAck(ack);
    const name = RoomManager.cleanName(p?.name);
    if (!name) return reply({ error: 'Geçerli bir takma ad gir.' });
    if (!GAMES.includes(p?.game)) return reply({ error: 'Geçersiz oyun.' });
    const { room, seat } = rooms.create(p.game, name);
    attach(socket, room, seat.id);
    reply({ ok: true, code: room.code, seatId: seat.id, token: seat.token });
    broadcast(room);
  });

  socket.on('room:join', (p: any, ack: unknown) => {
    const reply = safeAck(ack);
    const name = RoomManager.cleanName(p?.name);
    const code = String(p?.code ?? '').replace(/\D/g, '');
    if (code.length !== 6) return reply({ error: 'Oda kodu 6 haneli olmalı.' });
    if (!name) return reply({ error: 'Geçerli bir takma ad gir.' });
    const r = rooms.join(code, name, typeof p?.token === 'string' ? p.token : undefined);
    if ('error' in r) return reply({ error: r.error });
    attach(socket, r.room, r.seat.id);
    reply({ ok: true, code: r.room.code, seatId: r.seat.id, token: r.seat.token, game: r.room.game });
    broadcast(r.room);
  });

  socket.on('room:leave', () => {
    const c = ctxOf(socket);
    if (!c) return;
    c.room.sockets.delete(socket.id);
    socket.leave(c.room.code);
    if (c.room.status === 'lobby' && c.seat.id !== c.room.hostId) c.room.seats = c.room.seats.filter((s) => s.id !== c.seat.id);
    else {
      c.seat.connected = false;
      c.room.host?.setConnected(c.seat.id, false);
      // Oda sahibi lobide ayrılırsa sahipliği devret
      if (c.room.status === 'lobby' && c.seat.id === c.room.hostId) {
        const next = c.room.seats.find((s) => !s.bot && s.connected);
        if (next) {
          c.room.seats = c.room.seats.filter((s) => s.id !== c.seat.id);
          c.room.hostId = next.id;
        }
      }
    }
    socket.data.code = undefined;
    broadcast(c.room);
  });

  const hostOnly = (fn: (room: Room, p: any) => string | null | void) => (p: any, ack: unknown) => {
    const reply = safeAck(ack);
    const c = ctxOf(socket);
    if (!c) return reply({ error: 'Odada değilsin.' });
    if (c.room.hostId !== c.seat.id) return reply({ error: 'Bunu sadece oda sahibi yapabilir.' });
    const err = fn(c.room, p);
    reply(err ? { error: err } : { ok: true });
    broadcast(c.room);
  };

  socket.on('room:addBot', hostOnly((room, p) => rooms.addBot(room, LEVELS.includes(p?.level) ? p.level : 'easy')));
  socket.on('room:removeSeat', hostOnly((room, p) => rooms.removeSeat(room, String(p?.seatId))));
  socket.on('room:settings', hostOnly((room, p) => (room.status === 'lobby' ? rooms.setSettings(room, p ?? {}) : 'Oyun başladı.')));
  socket.on(
    'room:start',
    hostOnly((room, p) => {
      const err = rooms.start(room, LEVELS.includes(p?.fillBots) ? p.fillBots : undefined);
      if (!err) watchHost(room);
      return err;
    }),
  );
  socket.on('room:rematch', hostOnly((room) => (room.status === 'playing' && !room.host?.over ? 'Oyun sürüyor.' : rooms.backToLobby(room))));

  socket.on('game:action', (action: unknown, ack: unknown) => {
    const reply = safeAck(ack);
    const c = ctxOf(socket);
    if (!c || !c.room.host) return reply({ error: 'Oyun başlamadı.' });
    const err = c.room.host.act(c.seat.id, action);
    reply(err ? { error: err } : { ok: true });
    if (!err) {
      if (c.room.host.over) c.room.status = 'over';
      broadcast(c.room);
    }
  });

  // Çiz Bil: çizilmekte olan çizgiyi diğerlerine canlı aktar (bitince 'stroke' hamlesi ile kalıcı olur)
  socket.on('draw:live', (d: any) => {
    const c = ctxOf(socket);
    const st = c?.room.host?.state;
    if (!c || c.room.game !== 'ciz' || !st || st.phase !== 'draw') return;
    if (st.players[st.drawerIdx]?.id !== c.seat.id) return;
    if (!d || !Array.isArray(d.p) || d.p.length > 4000) return;
    const p = d.p.slice(0, 4000).map((n: unknown) => Math.round(Number(n)) || 0);
    socket.to(c.room.code).emit('draw:live', { id: Number(d.id) || 0, c: Number(d.c) || 0, w: Number(d.w) || 0, p });
  });

  socket.on('chat:send', (text: unknown) => {
    const c = ctxOf(socket);
    if (!c || typeof text !== 'string') return;
    rooms.chat(c.room, c.seat, text);
    broadcast(c.room);
  });

  socket.on('disconnect', () => {
    const c = ctxOf(socket);
    if (!c) return;
    if (c.room.sockets.get(socket.id) !== c.seat.id) return;
    c.room.sockets.delete(socket.id);
    const stillHere = [...c.room.sockets.values()].includes(c.seat.id);
    if (stillHere) return;
    c.seat.connected = false;
    if (c.room.host) {
      c.room.host.setConnected(c.seat.id, false);
      c.room.host.systemLog(`📴 ${c.seat.name} bağlantısı koptu. Aynı takma adla geri dönebilir (30 sn sonra yerine bot oynar).`);
    }
    broadcast(c.room);
  });
});

/** Oyun motorunun zamanlayıcıları ve botları için düzenli tick */
const watched = new Set<string>();
function watchHost(room: Room) {
  watched.add(room.code);
}
setInterval(() => {
  for (const code of watched) {
    const room = rooms.rooms.get(code);
    if (!room || !room.host) {
      watched.delete(code);
      continue;
    }
    if (room.host.tick()) {
      if (room.host.over) room.status = 'over';
      broadcast(room);
    }
  }
}, 250);
setInterval(() => rooms.sweep(), 60_000);

http.listen(PORT, () => console.log(`🎲 Emlak Baronu sunucusu: http://localhost:${PORT}`));
