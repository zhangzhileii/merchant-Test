'use strict';
var inputHistory = (function () {
  var prefix = 'gtt.merchant-test.history.v1.', session = '', selected = null, closeMenu;
  function scope(gateway, merchant) {
    try {
      var addr = new URL(gateway);
      if (!/^https?:$/.test(addr.protocol) || addr.username || addr.password || !/^GTT\d{6}$/.test(merchant)) return '';
      return addr.origin + '|' + merchant;
    } catch (_) { return ''; }
  }
  function key(id) {
    if (id === 'player' && !document.getElementById('gateway')) return prefix + 'shared-wallet.player.GTT000001';
    if (id === 'gateway' || id === 'language') return prefix + id;
    if (id === 'merchant') {
      try { return prefix + id + '.' + new URL(document.getElementById('gateway').value).origin; } catch (_) { return ''; }
    }
    var identity = session || scope(document.getElementById('gateway').value, document.getElementById('merchant').value);
    return identity ? prefix + id + '.' + identity : '';
  }
  function entries(id) {
    try {
      var values = JSON.parse(localStorage.getItem(key(id)));
      if (!Array.isArray(values)) return [];
      return values.filter(function (v) {
        return id === 'secret' ? v && typeof v.sealed === 'string' && typeof v.id === 'string' && Number.isFinite(v.time) : typeof v === 'string';
      }).slice(0,12);
    } catch (_) { return []; }
  }
  function remember(id, value) {
    var name = key(id);
    if (!name || (!value && id !== 'brand' && id !== 'external')) return;
    if (id === 'gateway') {
      try {
        var addr = new URL(value);
        if (addr.search || addr.hash || addr.username || addr.password || !/^https?:$/.test(addr.protocol) ||
          ['/', '/gtt/v1','/gtt/v1/'].indexOf(addr.pathname) < 0) return;
      } catch (_) { return; }
    }
    if (id === 'merchant' && !/^GTT\d{6}$/.test(value)) return;
    var values = entries(id).filter(function (v) { return id === 'secret' ? v.id !== value.id : v !== value; });
    values.unshift(value);
    try { localStorage.setItem(name, JSON.stringify(values.slice(0,12))); } catch (_) {}
  }
  function attach(id) {
    var input = document.getElementById(id), label = input.parentNode, secret = id === 'secret';
    var box = document.createElement('div'), line = document.createElement('div');
    var toggle = document.createElement('button'), menu = document.createElement('ul');
    var labelText = label.textContent.trim(), visible = [], active = -1;
    box.className = 'history-field'; line.className = 'history-line'; label.htmlFor = id;
    label.parentNode.insertBefore(box, label); box.appendChild(label); box.appendChild(line);
    line.appendChild(input); line.appendChild(toggle); line.appendChild(menu);
    toggle.type = 'button'; toggle.className = 'history-toggle'; toggle.textContent = '▾';
    toggle.setAttribute('aria-label', labelText + '输入历史');
    menu.id = id + '-history'; menu.className = 'history-list'; menu.hidden = true; menu.setAttribute('role','listbox');
    menu.setAttribute('aria-label', labelText + '输入历史');
    input.setAttribute('autocomplete','off'); input.setAttribute('role','combobox');
    input.setAttribute('aria-autocomplete','list'); input.setAttribute('aria-controls',menu.id);
    input.setAttribute('aria-expanded','false'); toggle.setAttribute('aria-controls',menu.id);
    function close() {
      menu.hidden = true; active = -1; input.setAttribute('aria-expanded','false');
      input.removeAttribute('aria-activedescendant');
      if (closeMenu === close) closeMenu = null;
    }
    function choose(i) {
      var row = visible[i];
      if (row === undefined) return;
      close(); input.focus();
      input.value = secret ? '••••••••' : row;
      input.dispatchEvent(new Event('input', {bubbles:true}));
      if (secret) selected = { key:key(id), sealed:row.sealed };
      input.dispatchEvent(new Event('change', {bubbles:true})); close();
    }
    function open(query) {
      if (input.disabled) return;
      if (closeMenu && closeMenu !== close) closeMenu();
      visible = entries(id).filter(function (v) { return secret || (v && (!query || v.toLowerCase().indexOf(query.toLowerCase()) >= 0)); });
      if (query && !visible.length) { close(); return; }
      menu.textContent = ''; active = -1;
      input.removeAttribute('aria-activedescendant');
      visible.forEach(function (v,i) {
        var item = document.createElement('li'); item.setAttribute('role','option'); item.setAttribute('aria-selected','false');
        item.id = menu.id + '-' + i;
        item.textContent = secret ? '•••••••• · ' + new Date(v.time).toLocaleString() : v;
        item.onmousedown = function (e) { e.preventDefault(); };
        item.onclick = function () { choose(i); }; menu.appendChild(item);
      });
      if (!visible.length) {
        var empty = document.createElement('li'); empty.textContent = query ? '没有匹配的记录' : '暂无输入历史';
        empty.setAttribute('role','option'); empty.setAttribute('aria-disabled','true'); menu.appendChild(empty);
      }
      menu.hidden = false; input.setAttribute('aria-expanded','true'); closeMenu = close;
    }
    input.addEventListener('focus', function () { open(''); });
    input.addEventListener('input', function () { if (secret) { selected = null; close(); } else open(input.value.trim()); });
    function commit() {
      if (!secret && input.validity.valid) remember(id, input.value.trim());
    }
    input.addEventListener('change',commit);
    window.addEventListener('pagehide',function () { if (document.activeElement === input) commit(); });
    input.addEventListener('blur', function () { setTimeout(function () { if (!box.contains(document.activeElement)) close(); },0); });
    toggle.addEventListener('blur', function () { setTimeout(function () { if (!box.contains(document.activeElement)) close(); },0); });
    toggle.onclick = function () { if (menu.hidden) { input.focus(); open(''); } else close(); };
    input.addEventListener('keydown', function (e) {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === 'Escape' && !menu.hidden) { close(); e.preventDefault(); }
      else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault(); if (menu.hidden) open(''); if (!visible.length) return;
        if (active >= 0) menu.children[active].setAttribute('aria-selected','false');
        active = active < 0 ? (e.key === 'ArrowDown' ? 0 : visible.length - 1) : (active + (e.key === 'ArrowDown' ? 1 : -1) + visible.length) % visible.length;
        var option = menu.children[active]; option.setAttribute('aria-selected','true'); input.setAttribute('aria-activedescendant', option.id);
        if (option.offsetTop < menu.scrollTop) menu.scrollTop = option.offsetTop;
        if (option.offsetTop + option.offsetHeight > menu.scrollTop + menu.clientHeight) menu.scrollTop = option.offsetTop + option.offsetHeight - menu.clientHeight;
      } else if (e.key === 'Enter') {
        if (!menu.hidden && active >= 0) { e.preventDefault(); choose(active); } else { commit(); close(); }
      }
    });
  }
  ['gateway','merchant','secret','player','external','search'].forEach(function(id) { if (document.getElementById(id)) attach(id); });
  ['gateway','merchant'].forEach(function (id) {
    if (!document.getElementById(id)) return;
    document.getElementById(id).addEventListener('input', function () {
      selected = null; document.getElementById('secret').value = '';
    });
  });
  return {
    entries:entries, remember:remember,
    identity:function (gateway, merchant) { session = scope(gateway,merchant); selected = null; if (closeMenu) closeMenu(); },
    sealed:function () { return selected && selected.key === key('secret') ? selected.sealed : undefined; },
    sync:function () {
      document.querySelectorAll('.history-line').forEach(function (line) { line.querySelector('button').disabled = line.querySelector('input').disabled; });
      if (closeMenu && document.querySelector('input[aria-expanded=true]:disabled')) closeMenu();
    }
  };
})();
