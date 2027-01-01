import test from 'node:test';
import assert from 'node:assert/strict';
import { boot } from './preview.mjs';
import worker from '../worker/worker.js';
import { validateBackup } from '../worker/backup.js';
function fixture(fail = false) {
  const db = new Map([
    ['session_token_ok', 'valid'],
    ['TG_BOT_TOKEN', 'local'],
    ['TG_CHAT_ID', 'fake'],
    ['esim_list', '[]'],
  ]);
  const env = {
    ESIM_DB: {
      get: async (k, o) => (o?.type === 'json' ? JSON.parse(db.get(k) ?? 'null') : db.get(k)),
      put: async (k, v) => {
        if (fail && k === 'account_list') throw Error('mock');
        db.set(k, v);
      },
      delete: async (k) => db.delete(k),
    },
  };
  const call = (body, Authorization = 'ok', path = 'restore', method = 'PUT') =>
    worker.fetch(
      new Request('https://test.invalid/api/' + path, {
        method,
        headers: { Authorization },
        body: JSON.stringify(body),
      }),
      env
    );
  return { call, db };
}
test('费用按年月和实付原币统计，归档保留历史，空值与待付分开', async () => {
  const { run, click, nodes } = await boot();
  const result = run(`expenseReport([
 {amount:99,currency:'USD',archived:true,expireDate:'2028-03-08',renewals:[{date:'2028-03-02',amount:20,currency:'CNY'},{date:'2028-02-01',amount:5,currency:'USD'}]},
 {amount:9,currency:'USD',expireDate:'2028-03-07',renewals:[{date:'2027-03-05',amount:7,currency:'USD'},{date:'2028-03-02',amount:null},{date:'2028-03-01',amount:0,currency:'JPY'}]},
 {amount:7,currency:'USD',expireDate:'2028-03-01'}],'2028-03-07')`);
  assert.equal(result.month.length, 2);
  assert.equal(result.year.length, 3);
  assert.equal(result.all.length, 4);
  assert.equal(result.due.length, 1);
  assert.equal(result.due[0].amount, 9);
  assert.equal(run("currencyTotals([0.1,0.2].map(amount=>({currency:'USD',amount})))[0].amount"), 0.3);
  await click('cost');
  assert.match(nodes['#root'].innerHTML, /20.00 USD/);
  assert.match(nodes['#root'].innerHTML, /68.00 CNY/);
  await click('privacy');
  assert.doesNotMatch(nodes['#root'].innerHTML, /USD|CNY|ChatGPT/);
});
test('账号库解锁、错误密码、切换离开、锁定后清除数据', async () => {
  const { run, click, nodes } = await boot();
  await click('vault');
  await run(
    `(async()=>{const key=await deriveCryptoKey('local-only');mock.accounts.push({id:'1',region:'测试',account:'demo',password:await encryptString('sample',key)});await readVault(key)})()`
  );
  assert.match(nodes['#root'].innerHTML, /demo/);
  assert.doesNotMatch(nodes['#root'].innerHTML, /sample|AES-GCM/);
  await click('settings');
  assert.ok(run('vaultKey===null&&!accounts.length'));
  await click('vault');
  await assert.rejects(run("deriveCryptoKey('wrong').then(readVault)"), /主密码错误/);
  assert.ok(run('vaultKey===null&&!accounts.length'));
  await run("deriveCryptoKey('local-only').then(readVault)");
  await click('lock');
  assert.ok(run('vaultKey===null&&!accounts.length'));
});
test('完整加密快照往返、错误密码拒绝、演示恢复、密钥隔离', async () => {
  const { run } = await boot();
  await run(
    `(async()=>{mock.accounts=[{id:'acc',region:'UK',account:'test-account',password:await encryptString('demo-pass',await deriveCryptoKey('vault-demo'))}];})()`
  );
  await run('var originalSnapshot;currentBackup().then(x=>originalSnapshot=x)');
  const original = run('originalSnapshot');
  const file = await run("sealBackup(originalSnapshot,'local-pass')");
  assert.doesNotMatch(file, /test-account|demo-pass|DMIT|TG_BOT_TOKEN|auth_token/);
  run('const testFile=' + JSON.stringify(file));
  await assert.rejects(run("openBackup(testFile,'wrong')"), /密码错误/);
  const data = await run("openBackup(testFile,'local-pass')");
  assert.deepEqual(JSON.parse(JSON.stringify(data)), JSON.parse(JSON.stringify(original)));
  await run("mock.esims=[];openBackup(testFile,'local-pass').then(x=>api('restore','PUT',x))");
  assert.equal(run('mock.esims.length'), 18);
  const { db, call } = fixture();
  assert.equal((await call(data, '')).status, 401);
  assert.equal((await call(data)).status, 200);
  assert.equal(db.get('TG_BOT_TOKEN'), 'local');
  assert.equal(db.get('TG_CHAT_ID'), 'fake');
  assert.equal(JSON.parse(db.get('esim_list')).length, 18);
  assert.ok(JSON.parse(db.get('account_list'))[0].password.startsWith('AES-GCM:'));
});
test('恢复前校验异常日期、重复编号、明文密码和遗漏分类，写入中断回退', async () => {
  const { run } = await boot(),
    data = await run('currentBackup()');
  const { db, call } = fixture(true);
  const before = new Map(db);
  for (const alter of [
    (d) => d.assets.push(d.assets[0]),
    (d) => (d.assets[0].expireDate = '2028-02-31'),
    (d) => d.categories.pop(),
    (d) => d.accounts.push({ id: 'a', account: 'u', region: 'a', password: 'plain' }),
  ]) {
    const bad = structuredClone(data);
    alter(bad);
    assert.throws(() => validateBackup(bad));
    assert.equal((await call(bad)).status, 400);
    assert.deepEqual(db, before);
  }
  assert.equal((await call(data)).status, 500);
  assert.deepEqual(db, before);
  assert.equal(
    (await call({ region: 'uk', account: 'x', password: 'plain' }, 'ok', 'accounts', 'POST')).status,
    400
  );
});
test('Excel 分表，公式作为普通文本，未导出账号库', async () => {
  const { run } = await boot();
  const blob = run(
    `mock.accounts=[{account:'hidden-account'}];rows[0].name='=1+1';excelWorkbook(rows,new Map(cats.map(c=>[c.id,c.name])))`
  );
  const text = await blob.text();
  assert.match(text, /资产清单/);
  assert.match(text, /续费历史/);
  assert.match(text, /=1\+1/);
  assert.doesNotMatch(text, /<f>|hidden-account/);
});
test('账号库 5 分钟无操作后锁定，隐私模式阻止导出', async () => {
  const { run, click, nodes } = await boot();
  await click('vault');
  run('var onIdle;setTimeout=(fn,ms)=>{if(ms===300000)onIdle=fn}');
  await run("deriveCryptoKey('sample').then(readVault)");
  assert.ok(run('vaultKey!==null'));
  run('onIdle()');
  assert.match(nodes['#root'].innerHTML, /解锁账号库/);
  assert.ok(run('vaultKey===null&&accounts.length===0'));
  await click('settings');
  await click('privacy');
  await assert.rejects(click('excel'), /隐私模式/);
  await assert.rejects(click('backup'), /隐私模式/);
});
test('取消恢复不写入，确认恢复先生成旧数据备份并还原偏好', async () => {
  const { run, click, nodes } = await boot();
  await click('settings');
  await click('restoreFile');
  assert.match(nodes['#modal'].innerHTML, /备份密码/);
  await run(`var fileMock,downloads=[];downloadFile=(name,blob)=>downloads.push({name,blob});
 (async()=>{const data=await currentBackup();data.assets.pop();data.prefs.currency='CNY';
 fileMock=new Blob([await sealBackup(data,'test-pass')]);})()`);
  await run("var confirm=()=>false;importBackup(fileMock,'test-pass')");
  assert.equal(run('mock.esims.length'), 18);
  assert.equal(run('downloads.length'), 0);
  await run("confirm=()=>true;importBackup(fileMock,'test-pass')");
  assert.equal(run('rows.length'), 17);
  assert.equal(run('defaultCurrency'), 'CNY');
  assert.equal(
    await run("downloads[0].blob.text().then(t=>openBackup(t,'test-pass')).then(x=>x.assets.length)"),
    18
  );
});
