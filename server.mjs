import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { check, ServiceError } from './lib/shared/core.js';
import { fetchBounded, jsonBody, listen, send, server, success } from './lib/shared/http.js';
import { presentCatalog, serveCover } from './catalog.mjs';
import { onlineGateway, onlineProfile } from './online-test.mjs';
import { openSecret, sealSecret } from './secret-history.mjs';
import {walletOrigin, walletHome, walletMerchant, walletPlayer} from './wallet-settings.mjs';
import {gatewayPost as signedGatewayPost} from './gateway-client.mjs';

const loopback = host => ['127.0.0.1', 'localhost', '[::1]'].includes(host);
const sessions = new Map();
const lifetime = 2 * 60 * 60 * 1000;
setInterval(() => {
  for (const [token, item] of sessions) if (item.until <= Date.now()) sessions.delete(token);
}, 60_000).unref();

function connection(input) {
  let url;
  try { url = new URL(input.gateway); } catch { /* 统一返回配置错误。 */ }
  check(url && (url.protocol === 'https:' || url.protocol === 'http:' && loopback(url.hostname))
    && !url.username && !url.password && !url.search && !url.hash
    && ['/', '/gtt/v1', '/gtt/v1/'].includes(url.pathname),
    'GATEWAY_URL', '请填写 GTT 网关 origin，本机可用 HTTP，远程网关须用 HTTPS。');
  check(/^GTT[0-9]{6}$/.test(input.merchant), 'MERCHANT_ID', '商户号格式为 GTT 加六位数字。');
  check(typeof input.secret === 'string' && /^[a-f0-9]{64}$/i.test(input.secret),
    'MERCHANT_SECRET', '请填写后台发放的 64 位十六进制商户密钥。');
  return { gateway: url.origin, merchant: input.merchant, secret: input.secret };
}

async function localProfile() {
  if (!process.env.MERCHANT_TEST_LOCAL_CONFIG) return null;
  try {
    const file = process.env.MERCHANT_TEST_LOCAL_CONFIG;
    const config = JSON.parse(await readFile(file, 'utf8'));
    if (config.environment !== 'development' || !loopback(new URL(config.gateway_origin).hostname)) return null;
    const demo = JSON.parse(await readFile(join(dirname(file), 'merchant-demo-bootstrap.json'), 'utf8'));
    if (config.sandbox_merchant !== demo.merchant.id) return null;
    return { ...connection({ gateway: config.gateway_origin, merchant: config.sandbox_merchant, secret: demo.keys.merchant_secret }),
      player: config.sandbox_player, external: config.sandbox_external_username || '' };
  } catch { return null; }
}

async function catalog(config) {
  const { games } = await gatewayPost(config, 'list', {});
  check(Array.isArray(games) && games.every(g => g && Number.isSafeInteger(g.id) && g.id > 0),
    'GATEWAY_RESPONSE', '网关返回的游戏目录格式无效。', 502);
  return presentCatalog(games);
}

const assets = new Map([['/', ['index.html', 'text/html']], ['/history.js', ['history.js','text/javascript']], ['/app.js', ['app.js', 'text/javascript']], ['/style.css', ['style.css', 'text/css']]]);
async function gatewayPost(config, operation, payload) {
  if (!config.qaTicket) return signedGatewayPost(config, operation, payload);
  const response = await fetchBounded(walletHome + 'api/games/' + operation, {
    method:'POST', headers:{'Content-Type':'application/json', Authorization:'Bearer ' + config.qaTicket},
    body:JSON.stringify(payload), timeout:20000
  }, 2*1024*1024);
  let result;
  try { result = JSON.parse(response.body); } catch {}
  check(result?.data && response.status < 300, response.status === 401 ? 'TEST_SESSION_EXPIRED' : (result?.error?.code || 'QA_SERVICE'),
    result?.error?.message || '请检查共享测试钱包服务状态。', response.status >= 400 ? response.status : 502);
  return result.data;
}
const app = server(async (req, res) => {
  const host = req.headers.host;
  check([ '127.0.0.1', 'localhost' ].some(h => host === h + ':' + req.socket.localPort),
    'HOST_REJECTED', '请通过本机地址访问。', 403);
  res.setHeader('Content-Security-Policy', "default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  const path = req.url;
  if (req.method === 'GET') {
    if (path === '/health') return success(res, { service: 'merchant-Test' });
    if (path === '/wallet') {
      res.writeHead(302,{Location:walletHome,'Cache-Control':'no-store'}); return res.end();
    }
    if (path === '/api/defaults') {
      const p = await localProfile();
      return success(res, { online:true, managedLogin:Boolean(process.env.MERCHANT_TEST_ONLINE_LOGIN), onlineGateway,
        onlinePlayer:walletPlayer, onlineMerchant:walletMerchant, walletOrigin, walletHome,
        local: Boolean(p), gateway: p?.gateway || 'http://127.0.0.1:8110',
        merchant: p?.merchant || '', player: p?.player || '', external: p?.external || '' });
    }
    if (await serveCover(req, res, path)) return;
    if (assets.has(path)) {
      const [file, type] = assets.get(path);
      return send(res, 200, await readFile(new URL('./public/' + file, import.meta.url), 'utf8'), { 'Content-Type': type + '; charset=utf-8' });
    }
  }
  check(req.method === 'POST' && ['/api/connect', '/api/catalog', '/api/launch', '/api/disconnect'].includes(path),
    'NOT_FOUND', '接口不存在。', 404);
  check(!req.headers.origin || req.headers.origin === 'http://' + host, 'ORIGIN_REJECTED', '请求来源无效。', 403);
  const input = await jsonBody(req);
  if (path === '/api/connect') {
    let config;
    if (input.qaTicket) {
      check(/^[a-f0-9]{64}$/.test(input.qaTicket), 'QA_TICKET','测试授权无效。');
      config = {gateway:onlineGateway, merchant:walletMerchant, qaTicket:input.qaTicket};
    } else if (input.online === true) config = connection(await onlineProfile());
    else if (input.local === true) config = await localProfile();
    else {
      if (input.sealed) input.secret = await openSecret(input.gateway, input.merchant, input.sealed);
      config = connection(input);
    }
    check(config, 'LOCAL_PROFILE', '本机测试配置不可用，请手动填写商户资料。');
    const games = await catalog(config);
    const token = randomBytes(32).toString('hex');
    sessions.set(token, { config, ids: new Set(games.map(g => g.id)), until: Date.now() + lifetime });
    const saved = input.remember === true && !input.online && !input.local && !input.qaTicket ? await sealSecret(config).catch(() => null) : null;
    return success(res, { token, games, merchant: config.merchant, gateway: config.gateway, saved });
  }
  const token = req.headers['x-test-session'];
  const session = sessions.get(token);
  check(session && session.until > Date.now(), 'TEST_SESSION_EXPIRED', '联调连接已失效，请重新连接。', 401);
  session.until = Date.now() + lifetime;
  if (path === '/api/disconnect') {
    sessions.delete(token);
    return success(res, {});
  }
  if (path === '/api/catalog') {
    const games = await catalog(session.config);
    session.ids = new Set(games.map(g => g.id));
    return success(res, { games });
  }
  check(session.ids.has(input.game_id), 'GAME_NOT_LISTED', '游戏不在该商户的已加载目录中，请刷新目录。', 403);
  check(typeof input.player_id === 'string' && /^[A-Za-z0-9_.:-]{1,128}$/.test(input.player_id),
    'PLAYER_ID', '玩家 ID 须为 1 至 128 位字母、数字或 _.:-。');
  check(['en', 'zh'].includes(input.language), 'LANGUAGE', '请选择中文或英文。');
  const payload = { game_id: input.game_id, player_id: input.player_id, language: input.language };
  if (input.external_username) {
    check(typeof input.external_username === 'string' && input.external_username.length <= 128, 'EXTERNAL_USERNAME', '外部账号最多 128 个字符。');
    payload.external_username = input.external_username;
  }
  const data = await gatewayPost(session.config, 'launch', payload);
  let url;
  if (typeof data.launch_url === 'string' && data.launch_url.trim()) {
    try { url = new URL(data.launch_url, session.config.gateway); } catch { /* 返回具体的协议错误。 */ }
  }
  check(data.game_id === input.game_id && url && ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password,
    'GATEWAY_RESPONSE', '启动响应的游戏编号或游戏地址无效。', 502);
  return success(res, { launch_url: url.href, expires_at: data.expires_at, balance_minor: data.balance_minor,
    minor_unit: data.minor_unit, currency: data.currency }, 201);
});

const port = Number(process.env.MERCHANT_TEST_PORT || 18120);
check(Number.isInteger(port) && port > 0 && port < 65536, 'PORT', '监听端口无效。');
await listen(app, port);
console.log('商户接入测试服务 http://127.0.0.1:' + port);
