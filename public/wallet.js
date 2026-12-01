'use strict';
var el = function(id) { return document.getElementById(id); };
var params = new URLSearchParams(location.hash.slice(1));
var state = params.get('authorize'), origin = params.get('client');
var clientValid = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/.test(origin || '') && /^[a-f0-9]{48}$/.test(state || '') && window.opener;
function message(s) { el('summary').textContent=s; }
async function post(name,payload) {
  var r=await fetch('/test-wallet/api/'+name,{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
  var result=await r.json();
  el('login').hidden=r.status!==401;
  if (!r.ok || !result.data) throw Error(result.error && result.error.message || '共享钱包暂时不可用。');
  return result.data;
}
if (state) {
  el('lookup').hidden=true;
  if (clientValid) {
    el('authorize').hidden=false;
    el('client').textContent='允许 '+origin+' 使用当前测试商户读取游戏目录并为测试玩家启动游戏。';
  } else message('授权请求已失效，请从本机工作台重新接入。');
}
el('approve').onclick=async function() {
  this.disabled=true;
  try {
    var result=await post('authorize',{});
    window.opener.postMessage({ticket:result.ticket,state:state},origin);
    message('已授权，可返回本机工作台。'); window.close();
  } catch (err) { message(err.message); this.disabled=false; }
};
function format(value) { return Number.isSafeInteger(value) ? (value/10000).toFixed(4) : '—'; }
async function lookup() {
  var id=el('player').value.trim();
  el('results').hidden=true; el('rows').textContent='';
  if (!id || !el('lookup-form').reportValidity()) return;
  var submit=el('lookup-form').querySelector('button.primary');
  submit.disabled=true; message('正在查询…');
  try {
    var data=await post('player',{player_id:id});
    if (el('player').value.trim()!==id) {message('玩家 ID 已变更，请重新查询。');return;}
    inputHistory.remember('player',id); el('balance').textContent=id+' · '+format(data.balance_minor)+' '+data.currency;
    el('asof').textContent='查询时间 '+new Date().toLocaleString();
    data.transactions.forEach(function(t) {
      var row=document.createElement('tr'), kind={debit:'投注扣款',credit:'派彩入账',refund:'退款'};
      [new Date(t.time*1000).toLocaleString(),kind[t.kind] || t.kind, format(t.amount),format(t.before),format(t.after),t.error || '已处理',t.id+' / '+(t.round || '—')].forEach(function(v){
        var cell=document.createElement('td'); cell.textContent=v; row.appendChild(cell);
      });
      el('rows').appendChild(row);
    });
    el('results').hidden=false; message(data.transactions.length ? '' : '该玩家暂无钱包交易。');
  } catch(err) {message(err.message);} finally {submit.disabled=false;}
}
el('lookup-form').onsubmit=function(e){e.preventDefault();lookup();};
el('player').addEventListener('input',function(){el('results').hidden=true;message('');});
if (!state) {
  el('player').value=params.get('player') || inputHistory.entries('player')[0] || '';
  if(el('player').value) lookup();
}
