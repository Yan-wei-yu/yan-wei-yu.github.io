export const colors = ['red', 'blue', 'gold', 'ink'];
export const names = {red: '紅', blue: '藍', gold: '橙', ink: '黑', joker: '百搭'};
export const tiles = Object.fromEntries([
  ...colors.flatMap(color => Array.from({length: 26}, (_, i) => {
    const value = i % 13 + 1;
    return [`${color}-${i}`, {color, value}];
  })),
  ['joker-0', {color: 'joker', value: 0}],
  ['joker-1', {color: 'joker', value: 0}],
]);

export function meld(ids) {
  if (!Array.isArray(ids) || ids.length < 3 || ids.length > 13) return null;
  const hand = ids.map(id => typeof id === 'string' && Object.hasOwn(tiles, id) ? tiles[id] : null);
  if (hand.includes(null) || new Set(ids).size !== ids.length) return null;
  const natural = hand.filter(tile => tile.value);
  if (!natural.length) return null;
  const {color, value} = natural[0];
  if (hand.length <= 4 && natural.every(tile => tile.value === value) &&
      new Set(natural.map(tile => tile.color)).size === natural.length) {
    return {type: 'set', score: value * hand.length};
  }
  const firstIndex = hand.findIndex(tile => tile.value);
  const start = value - firstIndex;
  if (start >= 1 && start + hand.length - 1 <= 13 &&
      hand.every((tile, i) => !tile.value || (tile.color === color && tile.value === start + i))) {
    return {type: 'run', score: hand.length * (2 * start + hand.length - 1) / 2};
  }
  return null;
}

export function newGame(players, random = Math.random) {
  const pool = Object.keys(tiles);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return {
    players: players.map(name => ({name, rack: pool.splice(-14), opened: false})),
    pool, board: [], turn: 0, version: 0, passes: 0, result: null,
  };
}

const handScore = rack => rack.reduce((sum, id) => sum + (tiles[id].value || 30), 0);
const sameGroup = (left, right) => left.length === right.length && left.every((id, i) => id === right[i]);

export function play(game, seat, {type, version, board}) {
  if (game.result || seat !== game.turn || version !== game.version) throw Error('回合已更新，請重新操作。');
  const player = game.players[seat];
  if (type === 'draw') {
    if (game.pool.length) {
      player.rack.push(game.pool.pop());
    } else if (++game.passes === game.players.length) {
      const scores = game.players.map(p => handScore(p.rack));
      game.result = {winners: scores.flatMap((score, i) => score === Math.min(...scores) ? [i] : []), scores};
    }
  } else if (type === 'play') {
    if (!Array.isArray(board) || board.length > 35) throw Error('桌面格式有誤。');
    const groups = board.map(meld);
    if (groups.includes(null)) throw Error('每組須為至少三張的同色連號或同點異色牌。');
    const previous = game.board.flat();
    const available = new Set([...previous, ...player.rack]);
    const submitted = board.flat();
    const used = new Set(submitted);
    if (used.size !== submitted.length || submitted.some(id => !available.has(id)) ||
        previous.some(id => !used.has(id))) throw Error('桌牌必須全數留在桌上，且每張牌只能用一次。');
    const played = player.rack.filter(id => used.has(id));
    if (!played.length) throw Error('請至少打出一張手牌。');
    if (!player.opened) {
      let score = 0;
      for (const [i, group] of board.entries()) {
        if (game.board.some(old => sameGroup(old, group))) continue;
        if (group.some(id => !player.rack.includes(id))) throw Error('首次出牌只能用自己的手牌組成新牌組。');
        score += groups[i].score;
      }
      if (score < 30) throw Error(`首次出牌需要 30 點，目前 ${score} 點。`);
    }
    // A table joker moved away from its original group must share its new meld with a rack tile.
    for (const oldGroup of game.board) {
      for (const joker of oldGroup.filter(id => tiles[id].color === 'joker')) {
        const destination = board.find(group => group.includes(joker));
        const companions = oldGroup.filter(id => tiles[id].value);
        if (!companions.every(id => destination.includes(id)) &&
            !destination.some(id => player.rack.includes(id))) {
          throw Error('重新組合桌上的百搭牌時，新牌組須包含至少一張手牌。');
        }
      }
    }
    player.opened = true;
    player.rack = player.rack.filter(id => !used.has(id));
    game.board = board.map(group => [...group]);
    game.passes = 0;
    if (!player.rack.length) game.result = {winners: [seat], scores: game.players.map(p => handScore(p.rack))};
  } else {
    throw Error('未知的遊戲操作。');
  }
  game.version++;
  if (!game.result) game.turn = (seat + 1) % game.players.length;
}

export function view(game, seat) {
  return {
    players: game.players.map(({name, rack, opened}) => ({name, count: rack.length, opened})),
    rack: game.players[seat].rack, board: game.board,
    remaining: game.pool.length, turn: game.turn, version: game.version, result: game.result,
  };
}
