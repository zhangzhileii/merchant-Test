import {readFile, writeFile, mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {randomBytes} from 'node:crypto';
import {createRequire} from 'node:module';
import {check, DB, object} from './lib/shared/core.js';
import {body, fetchBounded, jsonBody, listen, send, server, success, utf8} from './lib/shared/http.js';
import {readPostgresConfig} from './lib/shared/config/environment.js';
import {metadata, ensureSchema, verifySchema} from './lib/shared/database/runner.js';
import * as py from './lib/compat/runtime.js';
import {MockWallet} from './lib/migrated/py/merchant/mock_wallet.js';
import {walletMerchant, walletOrigin} from './wallet-settings.mjs';
import {onlineGateway} from './online-test.mjs';
import {gatewayPost} from './gateway-client.mjs';

const folder = process.env.MERCHANT_TEST_WALLET_DATA;
const profile = JSON.parse(await readFile(process.env.MERCHANT_TEST_WALLET_PROFILE,'utf8'));
check(profile.merchant === walletMerchant && profile.gateway === onlineGateway && profile.currency === 'USD' &&
  profile.minor_unit === 10000 && /^[a-f0-9]{64}$/i.test(profile.secret),'WALLET_CONFIG','需要测试商户的有效配置。');
const cfg = readPostgresConfig(process.env.MERCHANT_TEST_PG_SOURCE);
check(cfg.isolated && folder, 'WALLET_DB','需要独立测试钱包数据库。');
const schema = 'merchant_test_shared_wallet', path = join(folder,'wallet.sqlite3');
await mkdir(folder,{recursive:true, mode:0o700});
const {Client} = createRequire(import.meta.url)('pg');
const pg = new Client(cfg.connection);
await pg.connect();
try { await metadata(pg); await ensureSchema(pg,schema,'mock'); await verifySchema(pg,schema); }
finally { await pg.end(); }
process.env.GTT_PG_CONFIG = join(folder,'routes.json');
await writeFile(process.env.GTT_PG_CONFIG,JSON.stringify({isolated:true,connection:cfg.connection,sources:[{path,schema,kind:'mock'}]}),{mode:0o600});
const merchant = {id:walletMerchant,currency:profile.currency,minor_unit:profile.minor_unit,merchant_secret:profile.secret,enabled:true};
const db = new DB(path,'mock');
const wallet = py.call(MockWallet,[path,py.from({[merchant.id]:merchant})]);
wallet.snapshot = py.native(([row]) => py.from({player_id:py.item(row,'player_id'),currency:py.item(row,'currency'),
  balance_minor:py.item(row,'balance_minor'),minor_unit:merchant.minor_unit}));
const call = (name,...args) => py.call(py.attr(wallet,name),args);
const validId = id => typeof id === 'string' && /^[A-Za-z0-9_.:-]{1,128}$/.test(id);
const actions = new Set(['balance','debit','credit','refund','transactions/list','transactions/get']);
const prefix = '/test-wallet/', tickets = new Map();
setInterval(() => { for (const [id,t] of tickets) if (Date.now() >= t.until) tickets.delete(id); },60000).unref();
async function portalSession(cookie, write) {
  check(cookie,'QA_LOGIN','请先登录线上测试商户后台。',401);
  const response = await fetchBounded(walletOrigin + '/api/merchant/me',{headers:{Cookie:cookie},timeout:10000});
  check(response.status === 200,'QA_LOGIN','请登录线上测试商户后台后重试。',401);
  const s = JSON.parse(response.body).data;
  check(s?.user?.merchant_id === merchant.id && s.permissions?.includes('transactions.read'),'QA_SCOPE','该账号没有此测试商户的查询权限。',403);
  if (write) check(['merchant_admin','merchant_operator'].includes(s.user.role) && s.permissions.includes('games.read'),
    'QA_ROLE','游戏联调需要测试商户管理员或运营账号。',403);
}
function portalCookie(headers) {
  return (headers.cookie || '').split(';').map(v => v.trim()).find(v => /^__Host-gtt_merchant_session=[A-Za-z0-9_.-]+$/.test(v));
}
const assets = new Map([['',['wallet.html','text/html']],['wallet.js',['wallet.js','text/javascript']],
  ['history.js',['history.js','text/javascript']],['style.css',['style.css','text/css']]]);
const app = server(async (req,res) => {
  const pathname = req.url.split('?')[0];
  if (req.method === 'GET' && pathname.startsWith(prefix)) {
    const name = pathname.slice(prefix.length);
    if (name === 'health') return success(res,{service:'gtt-shared-test-wallet',merchant:merchant.id});
    check(assets.has(name),'NOT_FOUND','接口不存在。',404);
    const [file,type] = assets.get(name);
    return send(res,200,await readFile(new URL('./public/'+file,import.meta.url),'utf8'),{'Content-Type':type+'; charset=utf-8',
      'Content-Security-Policy':"default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"}); 
  }
  check(req.method === 'POST' && req.url === pathname,'NOT_FOUND','接口不存在。',404);
  if (pathname.startsWith('/wallet/v1/')) {
    const action = pathname.slice('/wallet/v1/'.length);
    check(actions.has(action),'NOT_FOUND','接口不存在。',404);
    check(req.headers['content-type']?.split(';')[0] === 'application/json','CONTENT_TYPE','请发送 JSON。',415);
    check(req.headers['x-gtt-merchant'] === merchant.id,'AUTH_INVALID','商户身份不匹配。',401);
    const raw = await body(req);
    db.authenticate(req.headers,pathname,raw,merchant);
    const q = object(utf8(raw));
    check(validId(q.player_id),'PLAYER_ID','玩家 ID 格式无效。');
    check(q.currency === merchant.currency && (q.minor_unit ?? merchant.minor_unit) === merchant.minor_unit,'CURRENCY_MISMATCH','币种或金额精度不匹配。',409);
    q.minor_unit = merchant.minor_unit;
    if (action === 'balance') call('seed',merchant.id,q.player_id,20000000);
    return success(res,py.plain(call('call',merchant.id,action,py.from(q))));
  }
  if (pathname === prefix+'api/games/list' || pathname === prefix+'api/games/launch') {
    const auth = req.headers.authorization || '';
    const ticket = tickets.get(auth.slice(7));
    check(auth.startsWith('Bearer ') && ticket && Date.now() < ticket.until,'QA_LOGIN','测试授权已过期，请重新连接。',401);
    await portalSession(ticket.cookie,true);
    const input = await jsonBody(req), launch = pathname.endsWith('/launch');
    const q = {};
    if (launch) {
      check(validId(input.player_id) && Number.isSafeInteger(input.game_id) && input.game_id > 0 &&
        ['en','zh'].includes(input.language),'LAUNCH_INPUT','玩家、游戏编号或语言无效。');
      Object.assign(q,{player_id:input.player_id,game_id:input.game_id,language:input.language});
      if (input.external_username) { check(typeof input.external_username === 'string' && input.external_username.length <= 128,'EXTERNAL_USERNAME','外部账号过长。'); q.external_username=input.external_username; }
    }
    return success(res,await gatewayPost(profile,launch?'launch':'list',q));
  }
  check([prefix+'api/authorize',prefix+'api/player'].includes(pathname),'NOT_FOUND','接口不存在。',404);
  check(req.headers.origin === walletOrigin,'ORIGIN','请从测试钱包页面操作。',403);
  const cookie = portalCookie(req.headers), authorize = pathname.endsWith('/authorize');
  await portalSession(cookie,authorize);
  const q = await jsonBody(req);
  if (authorize) {
    check(tickets.size < 2048,'QA_BUSY','测试连接已满，请稍后再试。',503);
    const ticket = randomBytes(32).toString('hex');
    tickets.set(ticket,{cookie,until:Date.now()+7200000});
    return success(res,{ticket});
  }
  check(validId(q.player_id),'PLAYER_ID','请填写有效的钱包玩家 ID。');
  const account = db.get('SELECT player_id,currency,balance_minor FROM accounts WHERE merchant_id=? AND player_id=?',merchant.id,q.player_id);
  check(account,'PLAYER_NOT_FOUND','尚无这个测试玩家。请先用该 ID 启动一次游戏。',404);
  const rows = db.all('SELECT transaction_id,kind,request_json,response_json,error_code,created_at FROM transactions WHERE merchant_id=? AND player_id=? ORDER BY seq DESC LIMIT 50',merchant.id,q.player_id);
  return success(res,{...account,minor_unit:merchant.minor_unit,transactions:rows.map(row=>{
    const request=JSON.parse(row.request_json),result=row.response_json && JSON.parse(row.response_json);
    return {id:row.transaction_id,kind:row.kind,time:row.created_at,round:request.round_id,
      amount:request.amount_minor,before:result?.balance_before_minor,after:result?.balance_minor,error:row.error_code};
  })});
});
await listen(app,Number(process.env.MERCHANT_TEST_SHARED_PORT || 18123));
