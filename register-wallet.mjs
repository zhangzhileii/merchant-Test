// 由测试环境维护者在服务器健康检查及旧账本迁移完成后运行一次。
import {readFile} from 'node:fs/promises';
import {check,signedHeaders} from './lib/shared/core.js';
import {withOnlineMerchant} from './online-test.mjs';
import {walletOrigin,walletMerchant,walletHome} from './wallet-settings.mjs';
const [previous, snapshotFile] = process.argv.slice(2);
const snapshot = snapshotFile ? JSON.parse(await readFile(snapshotFile,'utf8')) : null;
const r=await fetch(walletHome+'health',{redirect:'error',signal:AbortSignal.timeout(12000)});
check(r.ok && (await r.json()).data?.service === 'gtt-shared-test-wallet','WALLET_HEALTH','固定地址未返回共享测试钱包身份。');
await withOnlineMerchant(async(m,request)=>{
  check(m.id===walletMerchant && m.currency==='USD' && m.minor_unit===10000 && !Object.values(m.wallet_endpoints || {}).some(Boolean),'WALLET_CONFLICT','商户或独立钱包接口与预期不符。');
  check(m.wallet_url === walletOrigin || m.wallet_url === previous,'WALLET_CONFLICT','现有回调已变更。');
  if (m.wallet_url!==walletOrigin && previous!=='https://wallet.invalid') {
    check(snapshot?.merchant===m.id && snapshot.data?.accounts?.length,'WALLET_SNAPSHOT','从已有钱包迁移时需要旧账本快照。');
    const {keys}=await request('merchants/signing/view',{id:m.id});
    const path='/wallet/v1/transactions/list';
    for(const a of snapshot.data.accounts) {
      const body=JSON.stringify({player_id:a.player_id,currency:a.currency,minor_unit:m.minor_unit,limit:50});
      const res=await fetch(walletOrigin+path,{method:'POST',body,headers:signedHeaders(m.id,keys.merchant_secret,path,body),redirect:'error',signal:AbortSignal.timeout(15000)});
      const data=(await res.json()).data;
      const recent=snapshot.data.transactions.filter(t=>t.player_id===a.player_id).slice(-50).reverse();
      check(res.ok && data?.balance_minor===Number(a.balance_minor) && data.transactions.length===recent.length &&
        recent.every((t,i)=>t.transaction_id===data.transactions[i].transaction_id && t.kind===data.transactions[i].kind),
        'WALLET_MISMATCH','云端玩家余额或流水与旧账本不匹配。');
    }
  }
  if(m.wallet_url!==walletOrigin) await request('merchants/profile',{id:m.id,version:m.version,wallet_url:walletOrigin});
  const saved=(await request('merchants/list')).merchants[0];
  check(saved.id===m.id && saved.wallet_url===walletOrigin,'WALLET_SAVE','商户回调回读失败。');
  console.log('已核对测试商户 '+m.id+' 的固定钱包回调 '+walletOrigin);
});
