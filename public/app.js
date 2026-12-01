'use strict';
var byId = function (id) { return document.getElementById(id); };
var games = [], token = '', busy = false, activeId = 0, localDefaults;
var statusLine = byId('status');
function message(text, error) {
  statusLine.textContent = text;
  statusLine.className = error ? 'error' : '';
}
async function api(path, payload) {
  var options = payload === undefined ? {} : {
    method: 'POST', headers: {'Content-Type':'application/json', 'X-Test-Session': token},
    body: JSON.stringify(payload)
  };
  var response = await fetch('/api/' + path, options);
  var result = await response.json();
  if (!response.ok || result.error) {
    var issue = result.error || {};
    if (issue.code === 'TEST_SESSION_EXPIRED') reset();
    throw new Error([issue.code, issue.message || ('HTTP ' + response.status)].filter(Boolean).join(' · '));
  }
  return result.data;
}
function clearLink() {
  byId('result').hidden = true;
  byId('address').value = '';
  byId('open').removeAttribute('href');
  activeId = 0;
  var previous = byId('games').querySelector('[aria-pressed=true]');
  if (previous) previous.setAttribute('aria-pressed', 'false');
}
function controls() {
  byId('config').hidden = Boolean(token);
  byId('identity').hidden = !token;
  byId('disconnect').hidden = !token;
  byId('connection').textContent = token ? '已连接' : '未连接';
  ['refresh','brand','search'].forEach(function (id) { byId(id).disabled = !token || busy; });
  ['connect','online','local','disconnect','gateway','merchant','secret','player','language','external'].forEach(function (id) {
    byId(id).disabled = busy;
  });
  Array.prototype.forEach.call(byId('games').children, function (button) { button.disabled = busy; });
  inputHistory.sync();
}
async function run(action) {
  if (busy) return;
  busy = true;
  controls();
  try { await action(); } catch (error) {
    message(error.message, true);
    statusLine.focus();
  }
  finally { busy = false; controls(); }
}
function element(tag, text, className) {
  var node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}
function draw() {
  var grid = byId('games'), brand = byId('brand').value;
  var query = byId('search').value.trim().toLowerCase();
  var matches = games.filter(function (g) {
    return (!brand || g.brand === brand) && [g.id,g.code,g.title,g.en,g.zh].join(' ').toLowerCase().indexOf(query) >= 0;
  });
  grid.textContent = '';
  byId('count').hidden = !token;
  byId('count').textContent = matches.length ? '显示 ' + matches.length + ' / ' + games.length + ' 款游戏'
    : games.length ? '没有匹配的游戏，请调整厂牌或搜索词。' : '该商户目录为空，请核对授权、游戏开放状态和钱包精度。';
  matches.forEach(function (g) {
    var button = element('button', '', 'tile');
    button.type = 'button';
    button.dataset.gameId = g.id;
    button.disabled = busy;
    button.setAttribute('aria-pressed', String(activeId === g.id));
    var art = element('span', '', 'art');
    if (g.cover) {
      var img = document.createElement('img');
      img.alt = ''; img.loading = 'lazy';
      img.onerror = function () { art.textContent = '封面加载失败'; };
      art.appendChild(img); img.src = g.cover;
    } else art.textContent = '暂无封面';
    var caption = element('span', '', 'caption');
    caption.appendChild(element('span', g.brand + ' · #' + g.id, 'tag'));
    var title = g.zh || g.title;
    caption.appendChild(element('strong', title));
    if (g.en && g.en !== title) caption.appendChild(element('small', g.en));
    button.appendChild(art); button.appendChild(caption);
    button.onclick = function () { launch(g, button); };
    grid.appendChild(button);
  });
}
function setCatalog(list) {
  games = list;
  var filter = byId('brand'), previous = inputHistory.entries('brand')[0] || '';
  filter.length = 1;
  Array.from(new Set(list.map(function (g) { return g.brand; }))).sort().forEach(function (name) {
    filter.add(new Option(name, name));
  });
  filter.value = previous;
  if (filter.selectedIndex < 0) filter.selectedIndex = 0;
  draw();
}
function reset() {
  token = '';
  inputHistory.identity('','');
  byId('player').value = ''; byId('external').value = '';
  clearLink();
  byId('identity').textContent = '';
  byId('search').value = '';
  setCatalog([]);
  controls();
}
function connect(mode, qaTicket) {
  run(async function () {
    message('正在验证商户签名并读取目录…');
    var profile = {local: {local:true}, online: qaTicket ? {qaTicket:qaTicket} : {online:true}};
    var data = await api('connect', profile[mode] || {
      gateway: byId('gateway').value.trim(), merchant: byId('merchant').value.trim(), secret: byId('secret').value.trim(),
      sealed:inputHistory.sealed(), remember:true
    });
    token = data.token;
    byId('gateway').value = data.gateway; byId('merchant').value = data.merchant;
    inputHistory.identity(data.gateway, data.merchant);
    inputHistory.remember('gateway',data.gateway); inputHistory.remember('merchant',data.merchant);
    if (data.saved) { data.saved.time = Date.now(); inputHistory.remember('secret',data.saved); }
    if (mode === 'local') {
      byId('player').value = localDefaults.player;
      byId('external').value = localDefaults.external;
    } else if (mode === 'online') {
      byId('external').value = '';
    }
    var players = inputHistory.entries('player'), external = inputHistory.entries('external');
    if (players.length && !byId('player').value) byId('player').value = players[0];
    if (external.length && (mode !== 'manual' || !byId('external').value)) byId('external').value = external[0];
    byId('secret').value = '';
    byId('identity').textContent = data.merchant + '  ·  ' + data.gateway;
    setCatalog(data.games);
    message(data.games.length ? '目录已加载，点击游戏即可获取地址。' : '签名验证成功，网关返回 0 款游戏。');
  });
}
function launch(game, button) {
  clearLink();
  if (!byId('playerForm').reportValidity()) {
    message('请先填写有效的钱包玩家 ID。', true);
    return;
  }
  run(async function () {
    ['player','external','language'].forEach(function(id) { inputHistory.remember(id,byId(id).value.trim()); });
    message('正在为 ' + (game.zh || game.title) + ' 获取游戏地址…');
    var data = await api('launch', {
      game_id:game.id, player_id:byId('player').value.trim(),
      language:byId('language').value, external_username:byId('external').value.trim()
    });
    var info = ['玩家 ' + byId('player').value.trim()];
    if (Number.isSafeInteger(data.balance_minor) && data.minor_unit === 10000) {
      var amount = String(data.balance_minor).padStart(5, '0');
      info.push('钱包余额 ' + amount.slice(0,-4) + '.' + amount.slice(-4) + ' ' + data.currency);
    }
    if (data.expires_at) info.push('到期 ' + new Date(data.expires_at * 1000).toLocaleString());
    byId('selected').textContent = (game.zh || game.title) + ' · #' + game.id;
    byId('address').value = data.launch_url;
    byId('open').href = data.launch_url;
    byId('details').textContent = info.join('　');
    byId('result').hidden = false;
    activeId = game.id;
    button.setAttribute('aria-pressed','true');
    message('已取得游戏会话。');
    byId('open').focus();
  });
}
byId('config').onsubmit = function (e) { e.preventDefault(); connect('manual'); };
byId('playerForm').onsubmit = function (e) { e.preventDefault(); };
byId('local').onclick = function () { connect('local'); };
var pendingWallet;
byId('online').onclick = function () {
  if (localDefaults.managedLogin) { connect('online'); return; }
  var bytes = new Uint8Array(24);
  window.crypto.getRandomValues(bytes);
  var state = Array.prototype.map.call(bytes,function(v) { return ('0'+v.toString(16)).slice(-2); }).join('');
  var url = localDefaults.walletHome + '#authorize=' + state + '&client=' + encodeURIComponent(location.origin);
  var popup = window.open(url,'gttMerchantTestAuth');
  if (!popup) { message('请允许此站点打开测试商户登录窗口，再次点击接入。',true); return; }
  pendingWallet = {popup:popup,state:state};
  message('请在测试钱包窗口确认连接本机工作台。');
};
window.addEventListener('message',function(e) {
  if (!pendingWallet || e.source !== pendingWallet.popup || e.origin !== localDefaults.walletOrigin || !e.data ||
    e.data.state !== pendingWallet.state || !/^[a-f0-9]{64}$/.test(e.data.ticket)) return;
  pendingWallet = null; connect('online',e.data.ticket);
});
function clearDefaultPlayer() {
  if (!localDefaults) return;
  if (byId('player').value === localDefaults.player) byId('player').value = '';
  if (byId('external').value === localDefaults.external) byId('external').value = '';
}
byId('merchant').oninput = clearDefaultPlayer;
byId('gateway').oninput = clearDefaultPlayer;
byId('disconnect').onclick = function () { run(async function () {
  await api('disconnect', {}); reset(); message('请连接商户。');
}); };
byId('refresh').onclick = function () { run(async function () {
  clearLink();
  games = [];
  byId('games').textContent = '';
  byId('count').hidden = true;
  message('正在刷新目录…');
  setCatalog((await api('catalog', {})).games); message('目录已刷新。');
}); };
byId('brand').onchange = function () { inputHistory.remember('brand',this.value); draw(); };
byId('language').addEventListener('change',function () { inputHistory.remember('language',this.value); });
byId('search').oninput = draw;
function playerChanged() {
  if (activeId) { clearLink(); message('玩家或语言已变更，请重新选择游戏。'); }
}
byId('playerForm').oninput = playerChanged;
byId('playerForm').onchange = playerChanged;
byId('copy').onclick = async function () {
  var field = byId('address');
  if (navigator.clipboard && navigator.clipboard.writeText) {
    try { await navigator.clipboard.writeText(field.value); message('游戏地址已复制。'); return; } catch (_) {}
  }
  field.select();
  var copied = false;
  try { copied = document.execCommand('copy'); } catch (_) {}
  message(copied ? '游戏地址已复制。' : '已选中游戏地址，请使用系统复制命令。');
};
run(async function () {
  var defaults = await api('defaults');
  localDefaults = defaults;
  function walletLink() {
    var id = byId('player').value.trim();
    byId('wallet-origin').href = defaults.walletHome + (id ? '#player=' + encodeURIComponent(id) : '');
  }
  byId('wallet-origin').addEventListener('click',walletLink);
  byId('player').addEventListener('input',walletLink);
  byId('gateway').value = defaults.online ? defaults.onlineGateway : defaults.gateway;
  byId('merchant').value = defaults.online ? defaults.onlineMerchant : defaults.merchant;
  byId('player').value = defaults.online ? '' : defaults.player;
  byId('external').value = defaults.online ? '' : defaults.external;
  byId('online').hidden = !defaults.online;
  byId('local').hidden = !defaults.local;
  var language = inputHistory.entries('language')[0];
  if (language === 'en' || language === 'zh') byId('language').value = language;
  byId('gateway').value = inputHistory.entries('gateway')[0] || byId('gateway').value;
  byId('merchant').value = inputHistory.entries('merchant')[0] || byId('merchant').value;
});
