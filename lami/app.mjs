import {tiles, names, meld, newGame, play, view} from './rules.mjs';

const app = document.querySelector('#app');
const notice = document.querySelector('#notice');
const invite = new URL(location.href).searchParams.get('room')?.toUpperCase() || '';
const selected = new Set();
let session;
let state;
let local;
let curtain = false;
let draft;
let stream;
let busy = false;
let noticeTimer;
let sortBy = 'color';

function message(text) {
  clearTimeout(noticeTimer);
  notice.textContent = text;
  if (text) noticeTimer = setTimeout(() => notice.textContent = '', 5500);
}

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function button(text, onClick, {primary = false, disabled = false} = {}) {
  const node = element('button', text, primary ? 'primary' : '');
  node.type = 'button';
  node.disabled = disabled;
  node.addEventListener('click', onClick);
  return node;
}

function apply(next) {
  if (state?.game && next.game && state.game.version > next.game.version) return;
  if (state?.game?.version !== next.game?.version || !draft) {
    draft = next.game?.board.map(group => [...group]);
    selected.clear();
  }
  state = next;
  render();
}

async function action(type, fields = {}) {
  if (busy) return;
  busy = true;
  try {
    if (local) {
      play(local, local.turn, {type, ...fields});
      curtain = !local.result;
      apply({seat: local.turn, game: view(local, local.turn)});
    } else {
      const response = await fetch('./api/action', {
        method: 'POST',
        headers: {'Content-Type': 'application/json', Authorization: session?.token || ''},
        body: JSON.stringify({type, code: session?.code, ...fields}),
      });
      let result;
      try { result = await response.json(); }
      catch { throw Error('線上房間需要 Node 伺服器。你仍可使用同機輪流。'); }
      if (!response.ok) throw Error(result.error);
      if (result.token) {
        session = {code: result.state.code, token: result.token};
        sessionStorage.setItem('lami-' + session.code, JSON.stringify(session));
        const url = new URL(location.href);
        url.searchParams.set('room', session.code);
        history.replaceState(null, '', url);
        void connect();
      }
      apply(result.state);
    }
    message('');
  } catch (error) {
    message(error.message);
  } finally {
    busy = false;
  }
}

async function connect() {
  stream?.abort();
  stream = new AbortController();
  const signal = stream.signal;
  while (!signal.aborted) {
    try {
      const response = await fetch('./api/events', {
        headers: {'X-Room': session.code, Authorization: session.token}, signal,
      });
      if (response.status === 404) {
        sessionStorage.removeItem('lami-' + session.code);
        state = session = undefined;
        render();
        message('房間已關閉，請重新加入或建立房間。');
        return;
      }
      if (!response.ok || !response.body) throw Error();
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = '';
      while (true) {
        const {value, done} = await reader.read();
        if (done) break;
        buffer += value;
        let end;
        while ((end = buffer.indexOf('\n\n')) !== -1) {
          const frame = buffer.slice(0, end);
          buffer = buffer.slice(end + 2);
          if (frame.startsWith('data: ')) apply(JSON.parse(frame.slice(6)));
        }
      }
    } catch {
      if (signal.aborted) return;
    }
    if (signal.aborted) return;
    message('連線中斷，正在重新連線…');
    await new Promise(resolve => setTimeout(resolve, 1500));
  }
}

function renderHome() {
  app.replaceChildren(document.querySelector('#home').content.cloneNode(true));
  const input = app.querySelector('#room');
  input.value = new URL(location.href).searchParams.get('room')?.toUpperCase() || '';
  app.querySelector('#entry-form').onsubmit = event => {
    event.preventDefault();
    const type = event.submitter?.value || 'create';
    const code = input.value.trim().toUpperCase();
    if (type === 'join' && !/^[A-F0-9]{8}$/.test(code)) return message('請輸入八碼房間代碼。');
    void action(type, {name: app.querySelector('#name').value, code});
  };
  app.querySelector('#local').onsubmit = event => {
    event.preventDefault();
    stream?.abort();
    session = undefined;
    local = newGame(Array.from({length: Number(app.querySelector('#seats').value)}, (_, i) => `玩家 ${i + 1}`));
    curtain = true;
    apply({seat: 0, game: view(local, 0)});
  };
}

function renderLobby() {
  const panel = element('section', null, 'panel lobby');
  panel.append(element('h2', '房間 ' + state.code), element('p', `${state.players.length} / 4 位玩家`));
  const list = element('ul');
  state.players.forEach((name, i) => list.append(element('li', name + (i === 0 ? '（房主）' : ''))));
  const url = new URL(location.href);
  url.searchParams.set('room', state.code);
  const links = element('div', null, 'actions');
  links.append(button('複製邀請連結', async () => {
    try {
      await navigator.clipboard.writeText(url.href);
      message('已複製邀請連結。');
    } catch {
      const field = element('input');
      field.value = url.href;
      field.readOnly = true;
      field.setAttribute('aria-label', '邀請連結');
      links.replaceChildren(field);
      field.select();
    }
  }));
  panel.append(list, links, element('hr'));
  panel.append(state.seat === 0
    ? button('開始遊戲', () => action('start'), {primary: true, disabled: state.players.length < 2})
    : element('p', '等待房主開始。'));
  app.replaceChildren(panel);
}

function tileButton(id, editable) {
  const {color, value} = tiles[id];
  const node = button(value || '✦', () => {
    if (selected.has(id)) selected.delete(id);
    else selected.add(id);
    const position = [...app.querySelectorAll('[data-tile]')].findIndex(el => el.dataset.tile === id);
    render();
    app.querySelectorAll('[data-tile]')[position]?.focus({preventScroll: true});
  }, {disabled: !editable});
  node.dataset.tile = id;
  node.className = 'tile ' + color + (selected.has(id) ? ' chosen' : '');
  node.setAttribute('aria-label', value ? names[color] + value : '百搭牌');
  node.setAttribute('aria-pressed', String(selected.has(id)));
  if (value) node.append(element('small', names[color]));
  return node;
}

function move(target, position) {
  const ids = [...selected];
  const targetGroup = draft[target];
  // Preserve the insertion point even when selected tiles came from that group.
  const index = targetGroup?.slice(0, position).filter(id => !selected.has(id)).length;
  draft = draft.map(group => group.filter(id => !selected.has(id)));
  if (target < 0) draft.push(ids);
  else draft[target].splice(index, 0, ...ids);
  draft = draft.filter(group => group.length);
  selected.clear();
  render();
}

function renderGame() {
  const {game, seat} = state;
  if (local && curtain) {
    const panel = element('section', null, 'panel pass-screen');
    panel.append(element('h2', `請將裝置交給 ${game.players[game.turn].name}`),
      button('顯示我的手牌', () => { curtain = false; render(); }, {primary: true}));
    app.replaceChildren(panel);
    return;
  }
  const canPlay = !game.result && game.turn === seat;
  const opened = game.players[seat].opened;
  const players = element('section', null, 'players');
  players.setAttribute('aria-label', '玩家');
  game.players.forEach((player, i) => {
    const chip = element('div', null, 'player' + (i === game.turn && !game.result ? ' active' : ''));
    chip.append(element('strong', player.name + (i === seat ? '（你）' : '')),
      element('small', `${player.count} 張${player.opened ? ' · 已完成首出' : ''}`));
    players.append(chip);
  });
  const table = element('section', null, 'panel board');
  const header = element('div', null, 'line');
  header.append(element('h2', '桌面'), element('span', `牌庫 ${game.remaining} 張`, 'pool'));
  table.append(header);
  const result = game.result;
  const status = result
    ? `${result.winners.map(i => game.players[i].name).join('、')} 獲勝`
    : canPlay ? (opened ? '輪到你了' : '輪到你了 · 首次出牌至少 30 點') : `等待 ${game.players[game.turn].name} 出牌`;
  table.append(element('p', status));
  if (result) {
    table.append(element('p', game.players.map((player, i) => `${player.name} ${result.scores[i]} 點`).join(' · ')));
    table.append(element('a', '回到首頁'));
    table.lastChild.href = './';
  }
  const groups = element('div', null, 'groups');
  const originals = new Set(game.board.flat());
  const staged = new Set(draft.flat());
  draft.forEach((group, i) => {
    const locked = !opened && group.some(id => originals.has(id));
    const box = element('div', null, 'group');
    const row = element('div', null, 'tiles');
    group.forEach(id => row.append(tileButton(id, canPlay && !locked)));
    box.append(row);
    if (canPlay && !locked && selected.size) {
      const controls = element('div', null, 'actions');
      const valid = meld(group);
      controls.append(button('前插', () => move(i, 0)), button('後接', () => move(i, group.length)));
      if (!valid) box.setAttribute('aria-label', '尚未完成的牌組');
      box.append(controls);
    }
    groups.append(box);
  });
  table.append(groups);
  if (!draft.length && !result) table.append(element('p', '按出牌順序選牌，再點「組成新牌組」。'));
  const controls = element('div', null, 'actions');
  if (canPlay) {
    controls.append(button('組成新牌組', () => move(-1, 0), {disabled: !selected.size}));
    if ([...selected].some(id => game.rack.includes(id) && staged.has(id))) {
      controls.append(button('收回所選手牌', () => {
        draft = draft.map(group => group.filter(id => !(selected.has(id) && game.rack.includes(id)))).filter(group => group.length);
        selected.clear();
        render();
      }));
    }
    controls.append(button('重置草稿', () => {
      draft = game.board.map(group => [...group]);
      selected.clear();
      render();
    }, {disabled: !selected.size && JSON.stringify(draft) === JSON.stringify(game.board)}));
    table.append(controls);
  }
  const rack = element('section', null, 'panel');
  const rackHeading = element('div', null, 'line');
  const remaining = game.rack.filter(id => !staged.has(id));
  rackHeading.append(element('h2', `我的手牌 · ${remaining.length} 張`),
    button(sortBy === 'color' ? '改按點數排序' : '改按顏色排序', () => {
      sortBy = sortBy === 'color' ? 'value' : 'color'; render();
    }));
  const rackTiles = element('div', null, 'rack');
  const byColor = (a, b) => tiles[a].color.localeCompare(tiles[b].color);
  const byValue = (a, b) => (tiles[a].value || 14) - (tiles[b].value || 14);
  remaining.sort((a, b) => sortBy === 'color' ? byColor(a, b) || byValue(a, b) : byValue(a, b) || byColor(a, b));
  remaining.forEach(id => rackTiles.append(tileButton(id, canPlay)));
  rack.append(rackHeading, rackTiles);
  if (!result) {
    const turnActions = element('div', null, 'actions');
    const fields = {version: game.version};
    turnActions.append(button('確認出牌', () => action('play', {...fields, board: draft}),
      {primary: true, disabled: !canPlay || !game.rack.some(id => staged.has(id))}),
    button(game.remaining ? '摸牌並結束回合' : '跳過回合', () => action('draw', fields), {disabled: !canPlay}));
    rack.append(turnActions);
  }
  app.replaceChildren(players, table, rack);
}

function render() {
  if (state?.game) renderGame();
  else if (state) renderLobby();
  else renderHome();
}

document.querySelector('#help').onclick = () => document.querySelector('#rules').showModal();
render();
if (invite && /^[A-F0-9]{8}$/.test(invite)) {
  const saved = sessionStorage.getItem('lami-' + invite);
  if (saved) {
    session = JSON.parse(saved);
    void connect();
  }
}
