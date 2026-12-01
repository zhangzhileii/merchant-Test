import {readFile, writeFile, rename} from 'node:fs/promises';
import {join} from 'node:path';
import {check, signedHeaders} from './lib/shared/core.js';
import {withOnlineMerchant} from './online-test.mjs';
import {walletMerchant, walletPlayer, walletPort, stateDir} from './wallet-settings.mjs';

const origin = new URL(process.argv[2]);
check(origin.protocol === 'https:' && origin.href === origin.origin + '/', 'WALLET_ORIGIN','请提供测试钱包的公网 HTTPS 根地址。');
const previousFile = join(stateDir,'registered-wallet.json');
let previous;
try { previous = JSON.parse(await readFile(previousFile,'utf8')); } catch (error) { if (error.code !== 'ENOENT') throw error; }
async function health(base) {
  const r = await fetch(base + '/health',{redirect:'error',signal:AbortSignal.timeout(15000)});
  const result = await r.json();
  check(r.ok && result.data?.service === 'gtt-merchant-test-wallet' && result.data.instance,'WALLET_HEALTH','钱包服务标识不匹配。');
  return result.data.instance;
}
const [local,remote] = await Promise.all([health('http://127.0.0.1:' + walletPort),health(origin.origin)]);
check(local === remote,'WALLET_INSTANCE','公网入口与本机实例不匹配。');
await withOnlineMerchant(async (m,request) => {
  check(m.id === walletMerchant && m.minor_unit === 10000 && !Object.values(m.wallet_endpoints || {}).some(Boolean),
    'WALLET_CONFLICT','商户或独立回调与本测试钱包配置不符。');
  check([origin.origin,'https://wallet.invalid',previous?.origin].includes(m.wallet_url),'WALLET_CONFLICT','已有其他钱包地址，请核实后切换。');
  const path = '/wallet/v1/balance';
  const {keys} = await request('merchants/signing/view',{id:m.id});
  const body = JSON.stringify({player_id:walletPlayer,currency:m.currency,minor_unit:m.minor_unit});
  const result = await fetch(origin.origin + path,{method:'POST',body,headers:signedHeaders(m.id,keys.merchant_secret,path,body),redirect:'error',signal:AbortSignal.timeout(20000)});
  const balance = (await result.json()).data;
  check(result.ok && balance?.player_id === walletPlayer && balance.currency === m.currency && balance.minor_unit === m.minor_unit,'WALLET_BALANCE','测试玩家签名余额查询失败。');
  if (m.wallet_url !== origin.origin) await request('merchants/profile',{id:m.id,version:m.version,wallet_url:origin.origin});
  const saved = (await request('merchants/list')).merchants[0];
  check(saved.id === m.id && saved.wallet_url === origin.origin,'WALLET_SAVE','商户后台回读的钱包地址不匹配。');
  const tmp = previousFile + '.' + process.pid;
  await writeFile(tmp,JSON.stringify({origin:origin.origin,merchant:m.id,player:walletPlayer},null,2),{mode:0o600});
  await rename(tmp,previousFile);
  console.log('已验证并登记 %s 的测试钱包 %s，玩家 %s。',m.id,origin.origin,walletPlayer);
});
