import assert from 'node:assert/strict';
import {test} from 'node:test';
import {meld, newGame, play} from './rules.mjs';
import {createApp} from './server.mjs';

test('runs, sets, joker points and boundaries', () => {
  assert.deepEqual(meld(['blue-9', 'joker-0', 'blue-11']), {type: 'run', score: 33});
  assert.deepEqual(meld(['red-9', 'blue-9', 'joker-1']), {type: 'set', score: 30});
  for (const group of [
    ['red-0', 'red-13', 'joker-0'],
    ['red-11', 'red-12', 'joker-0'],
    ['red-0', 'blue-1', 'red-2'],
    ['red-9', 'red-9', 'joker-0'],
  ]) assert.equal(meld(group), null);
});

test('first meld validation is atomic and a legal empty rack wins', () => {
  const game = newGame(['A', 'B']);
  const first = ['red-0', 'red-1', 'red-2'];
  const second = ['blue-9', 'blue-10', 'blue-11'];
  game.players[0].rack = [...first, ...second];
  const before = structuredClone(game);
  assert.throws(() => play(game, 0, {type: 'play', version: 0, board: [first]}), /30/);
  assert.deepEqual(game, before);
  play(game, 0, {type: 'play', version: 0, board: [first, second]});
  assert.deepEqual(game.result.winners, [0]);
});

test('after opening, a joker can be moved with a rack tile while conserving the board', () => {
  const game = newGame(['A', 'B']);
  const original = ['red-9', 'joker-0', 'red-11'];
  const other = ['blue-3', 'red-3', 'gold-3'];
  game.board = [original, other];
  const rack = ['red-10', 'gold-4', 'gold-5'];
  Object.assign(game.players[0], {rack, opened: true});
  const replace = ['red-9', 'red-10', 'red-11'];
  assert.throws(() => play(game, 0, {type: 'play', version: 0, board: [replace, other]}), /桌牌/);
  assert.throws(() => play(game, 0, {type: 'play', version: 0, board: [replace, [...other, 'joker-0']]}), /百搭/);
  play(game, 0, {type: 'play', version: 0, board: [replace, other, ['joker-0', 'gold-4', 'gold-5']]});
  assert.deepEqual(game.result.winners, [0]);
});

test('empty pool ends the game after consecutive passes', () => {
  const game = newGame(['A', 'B']);
  game.pool = [];
  game.players[0].rack = ['joker-0'];
  game.players[1].rack = ['red-0'];
  play(game, 0, {type: 'draw', version: 0});
  assert.equal(game.turn, 1);
  play(game, 1, {type: 'draw', version: 1});
  assert.deepEqual(game.result, {winners: [1], scores: [30, 1]});
});

test('room API streams per-seat state, handles 2–4 seats and rejects stale turns', async () => {
  const server = createApp();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}/lami/`;
  const abort = new AbortController();
  try {
    assert.equal((await fetch(base)).status, 200);
    const post = async (body, token = '') => {
      const response = await fetch(base + 'api/action', {
        method: 'POST', headers: {'Content-Type': 'application/json', Authorization: token},
        body: JSON.stringify(body),
      });
      return {status: response.status, ...await response.json()};
    };
    const host = await post({type: 'create', name: 'Host'});
    const code = host.state.code;
    assert.equal((await post({type: 'start', code}, host.token)).status, 400);
    const guest = await post({type: 'join', name: 'Guest', code});
    const connect = async player => {
      const response = await fetch(base + 'api/events', {
        headers: {'X-Room': code, Authorization: player.token}, signal: abort.signal,
      });
      const frames = response.body.pipeThrough(new TextDecoderStream()).getReader();
      let pending = '';
      return async () => {
        while (!pending.includes('\n\n')) {
          const {value, done} = await frames.read();
          if (done) throw Error('stream closed');
          pending += value;
        }
        const end = pending.indexOf('\n\n');
        const frame = pending.slice(0, end);
        pending = pending.slice(end + 2);
        return JSON.parse(frame.slice(6));
      };
    };
    const guestEvent = await connect(guest);
    assert.deepEqual((await guestEvent()).players, ['Host', 'Guest']);
    for (const name of ['Third', 'Fourth']) {
      assert.equal((await post({type: 'join', name, code})).status, 200);
      assert.equal((await guestEvent()).players.at(-1), name);
    }
    assert.equal((await post({type: 'join', name: 'Fifth', code})).status, 400);
    assert.equal((await post({type: 'start', code}, guest.token)).status, 400);
    assert.equal((await post({type: 'start', code})).status, 400);
    const start = await post({type: 'start', code}, host.token);
    const received = (await guestEvent()).game;
    assert.equal(received.remaining, 50);
    assert.equal(received.rack.length, 14);
    assert.ok(received.rack.every(id => !start.state.game.rack.includes(id)));
    assert.ok(received.players.every(player => !Object.hasOwn(player, 'rack')));
    assert.equal((await post({type: 'draw', code, version: 0}, guest.token)).status, 400);
    assert.equal((await post({type: 'draw', code, version: 0}, host.token)).status, 200);
    assert.equal((await guestEvent()).game.turn, 1);
    assert.equal((await post({type: 'draw', code, version: 0}, guest.token)).status, 400);
    assert.equal((await post({type: 'draw', code, version: 1}, guest.token)).status, 200);
    assert.equal((await guestEvent()).game.version, 2);
  } finally {
    abort.abort();
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
});
