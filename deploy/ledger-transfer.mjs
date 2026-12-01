// 仅在旧钱包迁入 AWS 时使用。保留原交易 ID、冲正关系和幂等结果。
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
const [mode,config,file] = process.argv.slice(2);
if (!['export','check','import'].includes(mode) || !file) throw Error('需要 export/check/import、专用数据库配置和快照路径');
const {Client} = createRequire(import.meta.url)('pg');
const client = new Client(JSON.parse(await readFile(config,'utf8')).connection);
const tables=['accounts','transactions','canceled_debits','prebet_players','prebet_policies','prebet_decisions','request_nonces'];
const merchant='GTT000001', schema=mode==='import'?'merchant_test_shared_wallet':'merchant_test_online_wallet';
await client.connect();
try {
  await client.query(mode==='import'?'BEGIN':'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  const expected=mode==='export'?null:JSON.parse(await readFile(file,'utf8'));
  if (expected && (expected.version!==1 || expected.merchant!==merchant)) throw Error('钱包快照标识不符');
  const data={};
  for (const table of tables) {
    const full=schema+'.'+table;
    if (mode==='import') {
      const rows=expected.data[table];
      if (!Array.isArray(rows) || rows.some(r=>r.merchant_id!==merchant)) throw Error('快照商户不匹配');
      if (!rows.length) continue;
      const cols=(await client.query('SELECT column_name FROM information_schema.columns WHERE table_schema=$1 AND table_name=$2 ORDER BY ordinal_position',[schema,table])).rows.map(r=>r.column_name).filter(c=>c!=='seq');
      if (cols.some(c=>!/^\w+$/.test(c))) throw Error('字段异常');
      const columns=cols.join(',');
      const source='SELECT '+columns+' FROM jsonb_populate_recordset(NULL::'+full+',$1::jsonb)';
      const values=[JSON.stringify(rows)];
      await client.query('INSERT INTO '+full+' ('+columns+') '+source+' ON CONFLICT DO NOTHING',values);
      const diff=await client.query(source+' EXCEPT SELECT '+columns+' FROM '+full,values);
      if(diff.rowCount)throw Error('目标存在冲突，整批导入已回滚：'+table);
    } else {
      data[table]=(await client.query('SELECT * FROM '+full+' WHERE merchant_id=$1 ORDER BY '+(table==='transactions'?'seq':'to_jsonb('+table+')::text'),[merchant])).rows;
    }
  }
  if (mode!=='import') {
    const {request_nonces,...financial}=data;
    const digest=createHash('sha256').update(JSON.stringify(financial)).digest('hex');
    if (mode==='export') await writeFile(file,JSON.stringify({version:1,merchant,digest,data}),{flag:'wx',mode:0o600});
    else if (digest!==expected.digest) throw Error('旧钱包仍有新的账务变更，请重新取快照。');
    console.log('账本指纹',digest,'玩家',data.accounts.length,'交易',data.transactions.length);
  }
  await client.query('COMMIT');
} catch(err){await client.query('ROLLBACK');throw err;} finally{await client.end();}
