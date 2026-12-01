import pg from 'pg';
import {mkdir, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {readPostgresConfig} from './lib/shared/config/environment.js';
import {ensureSchema, metadata, verifySchema} from './lib/shared/database/runner.js';
import {platformServer} from './lib/services/platform.js';
import {body, fetchBounded, listen, send, server, success} from './lib/shared/http.js';
import {check} from './lib/shared/core.js';
import {onlineGateway, onlineProfile} from './online-test.mjs';
import {privatePort, stateDir, walletMerchant, walletPlayer, walletPort} from './wallet-settings.mjs';

const config = readPostgresConfig(process.env.MERCHANT_TEST_PG_SOURCE);
check(config.isolated && ['127.0.0.1','localhost','::1'].includes(config.connection.host), 'TEST_DATABASE', '请指定本机隔离测试数据库。');
const profile = await onlineProfile();
check(profile.merchant === walletMerchant && profile.minor_unit === 10000, 'WALLET_MERCHANT', '商户身份或金额精度不匹配。');
const {Client} = pg;
const client = new Client(config.connection);
const schema = 'merchant_test_online_wallet', path = join(stateDir,'wallet.sqlite3');
await client.connect();
try { await metadata(client); await ensureSchema(client,schema,'mock'); await verifySchema(client,schema); }
finally { await client.end(); }
await mkdir(stateDir,{recursive:true, mode:0o700});
process.env.GTT_PG_CONFIG = join(stateDir,'wallet-postgres.json');
await writeFile(process.env.GTT_PG_CONFIG, JSON.stringify({isolated:true, connection:config.connection, sources:[{path,kind:'mock',schema}]}), {mode:0o600});
const merchant = {id:profile.merchant, currency:profile.currency, minor_unit:profile.minor_unit, merchant_secret:profile.secret, enabled:true};
const control = {path, merchants:() => [merchant], merchant:id => id === merchant.id ? merchant : null};
const wallet = platformServer({environment:'development', platform_database:path, sandbox_merchant:merchant.id,
  sandbox_player:walletPlayer, sandbox_balance_minor:20_000_000, gateway_origin:onlineGateway}, control);
await listen(wallet.server,privatePort);
const instance = randomUUID();
const callbacks = new Set(['balance','debit','credit','refund','transactions/get','transactions/list'].map(action => '/wallet/v1/' + action));
const access = server(async (req,res) => {
  if (req.method === 'GET' && (req.url === '/' || req.url === '/health')) return success(res,{service:'gtt-merchant-test-wallet',instance});
  check(req.method === 'POST' && callbacks.has(req.url),'NOT_FOUND','接口不存在。',404);
  const headers = {};
  for (const name of ['content-type','x-gtt-merchant','x-gtt-timestamp','x-gtt-nonce','x-gtt-signature']) {
    if (typeof req.headers[name] === 'string') headers[name] = req.headers[name];
  }
  const result = await fetchBounded('http://127.0.0.1:' + privatePort + req.url, {method:'POST',headers,body:await body(req),timeout:12000}, 2*1024*1024);
  return send(res,result.status,JSON.parse(result.body));
});
await listen(access,walletPort);
console.log('模拟钱包已启动，签名回调端口 %d，本机钱包端口 %d。',walletPort,privatePort);
