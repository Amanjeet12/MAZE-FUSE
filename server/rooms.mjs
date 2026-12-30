import { normalizeLayout, normalizeTheme } from '../public/arena-config.mjs';
import { characterId, freeVariant } from '../public/characters.mjs';
import { createGame, controls, advance } from '../public/engine.mjs';
import { randomUUID, randomInt } from 'node:crypto';

const CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const TTL = 30 * 60 * 1000;
const error = (message, status = 400) => ({
  status, body: { error: message }
});

// In-memory rooms for local development. Restarting the server clears rooms.
export function createRoomService({ now = Date.now } = {}) {
  const rooms = new Map();

  function present(r, me, time) {
    return {
      status: 200,
      body: {
        code: r.code,
        rev: r.rev,
        now: time,
        me: me.id,
        players: r.players.map(({ id, name, skin, characterId, variant }) => ({ id, name, skin, characterId, variant })),
        layout: r.layout,
        theme: r.theme,
        bots: r.bots,
        game: r.game,
      },
    };
  }

  // Advance using the controls already received, before reading new input.
  // Otherwise newly arrived input is incorrectly applied to past ticks.
  function tickGame(r,time) {
    const g=r.game;
    if (!g || g.winner!==null) return;
    for (const p of g.players) {
      if (p.bot) continue;
      const member=r.players.find(m=>m.id===p.id);
      if (!member || time-member.seen>=25000) p.alive=false;
      else if (time-member.seen>2000) {p.mx=p.mz=0;p.drop=false;}
    }
    advance(g,time);
  }
  function tick() {
    const time=now();
    for(const [code,r] of rooms){
      if(time-r.updated>TTL){rooms.delete(code);continue;}
      if(r.game&&r.game.winner===null){tickGame(r,time);r.rev++;}
      const count=r.players.length;
      r.players=r.players.filter(p=>time-p.seen<25000);
      if(r.players.length!==count)r.rev++;
      if(!r.players.length)rooms.delete(code);
    }
  }
  function handle(d) {
    if (!d || typeof d !== 'object') return error('Invalid request');
    const { action, token } = d;
    if (typeof token !== 'string' || !/^[-a-f0-9]{36}$/.test(token)) {
      return error('Invalid session');
    }
    const time = now();
    for (const [code, room] of rooms) {
      if (time - room.updated > TTL) rooms.delete(code);
    }
    const fresh = {
      id: randomUUID().slice(0, 8),
      token,
      name: String(d.name || 'Explorer').trim().slice(0, 14) || 'Explorer',
      skin: 0,
      characterId: characterId(d.characterId),
      variant: 0,
      bot: false,
      seen: time,
    };
    if (action === 'create') {
      let code;
      do {
        code = Array.from({ length: 6 }, () => CHARS[randomInt(CHARS.length)]).join('');
      } while (rooms.has(code));
      const r = {
        code, rev: 0, updated: time, players: [fresh], game: null,
        layout: normalizeLayout(d.layout),
        theme: normalizeTheme(d.theme),
        bots: true,
      };
      rooms.set(code, r);
      return present(r, fresh, time);
    }

    const r = rooms.get(String(d.code || '').toUpperCase());
    if (!r) return error('Room expired or missing.');
    let me = r.players.find(p => p.token === token);
    if(me && time-me.seen>=25000) return error('Room session expired.');
    r.players = r.players.filter(p => time - p.seen < 25000);
    const g = r.game;
    if (!me) {
      if (action !== 'join') return error('Room session expired.');
      if (g && g.winner === null) return error('Battle in progress. Try again next round.');
      if (r.players.length >= 4) return error('This room is full.');
      me = fresh;
      while (r.players.some(p => p.skin === me.skin)) me.skin++;
      me.variant=freeVariant(me.characterId,r.players);
      r.players.push(me);
    }
    const host = r.players[0] === me;
    if(['start','bots','lobby'].includes(action)&&!host)return error('Only the host can do that.',403);
    me.seen = time;
    r.updated = time;
    if (action === 'leave') r.players = r.players.filter(p => p !== me);

    if (g && g.winner === null) {
      tickGame(r,time);
      if (g.winner===null && action === 'sync' && d.round === g.start) controls(g, me.id, d);
    } else if (host && action === 'start') {
      const players = r.players.map(({ id, name, skin, characterId, variant }) => ({ id, name, skin, characterId, variant, bot: false }));
      if (r.bots) {
        for (let skin = 0; skin < 4; skin++) {
          if (!players.some(p => p.skin === skin)) {
            players.push({
              id: 'bot' + skin,
              name: ['Scout', 'Spark', 'Bolt', 'Echo'][skin],
              skin,
              bot: true,
            });
          }
        }
      }
      if (players.length < 2) return error('Invite another player or enable bots.');
      r.game = createGame(players, r.layout, r.theme, 'battle', time);
    } else if (host && action === 'bots') {
      r.bots = !r.bots;
    } else if (host && action === 'lobby') {
      r.game = null;
    }

    r.rev++;
    if (!r.players.length) rooms.delete(r.code);
    return present(r, me, time);
  }

  // Read-only personalized snapshot. Inputs refresh membership; pushing a
  // snapshot does not extend a disconnected player's lifetime.
  function snapshot(code,token){
    const r=rooms.get(code), time=now();
    if(!r||time-r.updated>TTL)return error('Room expired or missing.');
    const me=r.players.find(p=>p.token===token);
    if(!me||time-me.seen>=25000)return error('Room session expired.');
    return present(r,me,time);
  }
  function disconnect(code,token){
    const r=rooms.get(code),member=r?.players.find(p=>p.token===token);
    if(!member)return;
    tickGame(r,now());
    const p=r.game?.players.find(p=>p.id===member.id);
    if(p){p.mx=p.mz=0;}
    r.rev++;
  }
  return { handle, tick, snapshot, disconnect };
}
