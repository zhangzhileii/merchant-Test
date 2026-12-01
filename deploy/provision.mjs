import {readFile, writeFile, mkdtemp, rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {onlineProfile} from '../online-test.mjs';
import {walletOrigin, walletMerchant} from '../wallet-settings.mjs';
const [loginFile,out] = process.argv.slice(2);
const tmp = await mkdtemp(join(tmpdir(),'gtt-wallet-login-'));
try {
  const login=JSON.parse(await readFile(loginFile,'utf8'));
  process.env.MERCHANT_TEST_ONLINE_LOGIN=join(tmp,'login.json');
  await writeFile(process.env.MERCHANT_TEST_ONLINE_LOGIN,JSON.stringify({...login,url:walletOrigin}),{mode:0o600});
  const profile=await onlineProfile();
  if (profile.merchant !== walletMerchant || profile.currency !== 'USD' || profile.minor_unit !== 10000) throw Error('测试商户不符');
  await writeFile(out,JSON.stringify(profile),{mode:0o600});
} finally { await rm(tmp,{recursive:true,force:true}); }
