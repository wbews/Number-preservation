import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import worker from '../worker/worker.js';
import { reminderOffset, nextReminder, applyRenewal, beijingDay } from '../worker/reminders.js';
import { updateAsset, asAsset } from '../worker/assets.js';
import { validateBackup } from '../worker/backup.js';

function createMemoryKV(initial = {}) {
  const store = new Map(Object.entries(initial));
  return {
    store,
    async get(key, opts) {
      const val = store.get(key);
      if (val === undefined) return null;
      return opts?.type === 'json' ? JSON.parse(val) : val;
    },
    async put(key, val, options) {
      if(key==='admin_auth_cooldown') assert.equal(options.expirationTtl,60);
      if(key==='admin_auth_code'||key==='admin_auth_attempts') assert.equal(options.expirationTtl,300);
      store.set(key, String(val));
    },
    async delete(key) {
      store.delete(key);
    },
  };
}

function makeReq(path, { method = 'GET', token = '', body } = {}) {
  const headers = {};
  if (token) headers.Authorization = token;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  return new Request('https://example.invalid' + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

test('验证码冷却、重发保留计数与第 5 次错误立即作废', async () => {
  const db = createMemoryKV({
    admin_auth_code: '123456',
    admin_auth_attempts: '4',
  });
  const env = { ESIM_DB: db, TG_BOT_TOKEN: 'secret-bot-token', TG_CHAT_ID: '10001' };
  const origFetch = global.fetch;
  let tgCalls = 0;
  global.fetch = async () => {
    tgCalls++;
    return Response.json({ ok: true });
  };
  try {
    const r1 = await worker.fetch(makeReq('/api/auth/send', { method: 'POST' }), env, {});
    const r2 = await worker.fetch(makeReq('/api/auth/send', { method: 'POST' }), env, {});
    assert.equal(r1.status, 200);
    assert.equal(r2.status, 429);
    assert.equal(tgCalls, 1);
    assert.equal(db.store.get('admin_auth_attempts'), '4');
    assert.match(db.store.get('admin_auth_code'), /^[1-9][0-9]{5}$/);
    const failure = await worker.fetch(makeReq('/api/auth/verify', {method:'POST',body:{code:'000000'}}),env);
    assert.equal(failure.status,403);
    assert.equal(db.store.has('admin_auth_code'),false);
    db.store.delete('admin_auth_cooldown');
    assert.equal((await worker.fetch(makeReq('/api/auth/send',{method:'POST'}),env)).status,429);
    assert.equal(tgCalls,1);
  } finally {
    global.fetch = origFetch;
  }
});

test('Telegram 拒收或异常时不保存新验证码、不泄露错误详情', async () => {
  const db = createMemoryKV();
  const env = { ESIM_DB: db, TG_BOT_TOKEN: '123:SECRET_TOKEN', TG_CHAT_ID: '10001' };
  const origFetch = global.fetch;
  try {
    // 1. HTTP 200 但 Telegram 返回 ok:false
    global.fetch = async () => Response.json({ ok: false, description: 'Forbidden' });
    const r1 = await worker.fetch(makeReq('/api/auth/send', { method: 'POST' }), env, {});
    const j1 = await r1.json();
    assert.equal(r1.status,502);
    assert.equal(j1.success,false);
    assert.equal(db.store.has('admin_auth_code'),false);
    db.store.delete('admin_auth_cooldown');
    global.fetch = async () => {
      throw new Error('connect failed: https://api.telegram.org/bot123:SECRET_TOKEN/sendMessage');
    };
    const r2 = await worker.fetch(makeReq('/api/auth/send', { method: 'POST' }), env, {});
    const j2 = await r2.json();
    assert.equal(r2.status,502);
    assert.doesNotMatch(j2.message,/SECRET_TOKEN|connect failed/);
  } finally {
    global.fetch = origFetch;
  }
});

test('敏感接口不缓存且不开放跨域', async () => {
  const db = createMemoryKV({
    session_token_tok1: 'valid',
    esim_list: '[]',
    account_list: '[]',
  });
  const env = { ESIM_DB: db };

  const esimsRes = await worker.fetch(makeReq('/api/esims', { token: 'tok1' }), env, {});
  assert.equal(esimsRes.headers.get('Cache-Control'), 'no-store');

  const catsOpt = await worker.fetch(makeReq('/api/categories', { method: 'OPTIONS' }), env, {});
  assert.equal(catsOpt.headers.get('Access-Control-Allow-Origin'), null);
  const catsGet = await worker.fetch(makeReq('/api/categories', { token: 'tok1' }), env, {});
  assert.equal(catsGet.headers.get('Access-Control-Allow-Origin'), null);

  const restoreRes = await worker.fetch(
    makeReq('/api/restore', { method: 'PUT', token: 'tok1', body: {} }),
    env,
    {}
  );
  assert.equal(restoreRes.status, 400);
  assert.equal(restoreRes.headers.get('Cache-Control'),'no-store');
  const req=makeReq('/api/accounts',{token:'tok1'});
  req.headers.set('Origin','https://other.invalid');
  assert.equal((await worker.fetch(req,env)).status,403);
  assert.equal(restoreRes.headers.get('Access-Control-Allow-Origin'), null);
});

test('提醒次数上限为 0 沿用不限次数规则', () => {
  const asset = updateAsset(
    { id: 'a1' },
    {
      name: '测试服务器',
      category: 'vps',
      expireDate: '2027-01-20',
      notifyAdvance: '10',
      notifyInterval: '2',
      notifyCount: '0',
    }
  );
  assert.ok(asset, 'updateAsset 允许 notifyCount = "0"');
  // 提前 10、8、6、4、2 天全部触发，而非 0 次
  assert.equal(reminderOffset(asset, '2027-01-10'), 10);
  assert.equal(reminderOffset(asset, '2027-01-12'), 8);
  assert.equal(reminderOffset(asset, '2027-01-14'), 6);
  assert.equal(reminderOffset(asset, '2027-01-16'), 4);
  assert.equal(reminderOffset(asset, '2027-01-18'), 2);
});

test('不存在或隐藏的分类不能写入', async () => {
  const db = createMemoryKV({ session_token_tok1: 'valid' });
  const env = { ESIM_DB: db };
  const postRes = await worker.fetch(
    makeReq('/api/esims', {
      method: 'POST',
      token: 'tok1',
      body: { name: '孤立分类资产', category: 'ghost-category', expireDate: '2027-06-01' },
    }),
    env,
    {}
  );
  assert.equal(postRes.status, 400);
  assert.ok(!db.store.has("esim_list"));

  // 构建标准 12 分类提交 PUT /api/categories
  const stdCats = [
    'sim', 'vps', 'domain', 'website', 'ai', 'bank',
    'membership', 'software', 'storage', 'certificate', 'network', 'other',
  ].map((id, i) => ({ id, name: '分类' + i, icon: 'Box', tone: 'blue' }));
  const catRes = await worker.fetch(
    makeReq('/api/categories', { method: 'PUT', token: 'tok1', body: stdCats }),
    env,
    {}
  );
  assert.equal(catRes.status, 200);
  stdCats[1].hidden=true;
  db.store.set('asset_categories',JSON.stringify(stdCats));
  const row={id:'one',name:'手机卡',category:'sim',expireDate:'2027-06-01'};
  db.store.set('esim_list',JSON.stringify([row]));
  for(const method of ['POST','PUT']){
    const response=await worker.fetch(makeReq('/api/esims',{method,token:'tok1',body:{...row,category:'vps'}}),env);
    assert.equal(response.status,400);
    assert.deepEqual(JSON.parse(db.store.get('esim_list')),[row]);
  }
});

test('旧账号仅在加密快照下载并确认后才允许覆盖', async () => {
  // 在沙箱中加载真实 web/vault.js + worker/assets.js + worker/reminders.js + worker/backup.js + web/backup.js
  const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
  const code = [
    read('../web/vault.js'),
    read('../worker/reminders.js').replace(/^export /gm, ''),
    read('../worker/assets.js').replace(/^export /gm, ''),
    read('../worker/backup.js')
      .split('export async function restoreBackup')[0]
      .replace(/^import .*$/gm, '')
      .replace(/^export /gm, ''),
    read('../web/backup.js'),
  ].join('\n');

  const stdCats = [
    'sim', 'vps', 'domain', 'website', 'ai', 'bank',
    'membership', 'software', 'storage', 'certificate', 'network', 'other',
  ].map((id, i) => ({ id, name: '分类' + i, icon: 'Box', tone: 'blue' }));

  let restoreCalled = false;
  const ctx = {
    window: { crypto: globalThis.crypto, btoa: globalThis.btoa, atob: globalThis.atob },
    crypto: globalThis.crypto,
    btoa: globalThis.btoa,
    atob: globalThis.atob,
    TextEncoder,
    TextDecoder,
    Uint8Array,
    ArrayBuffer,
    URL,
    Blob,
    defaults: stdCats,
    theme: 'auto',
    defaultCurrency: 'USD',
    mode: 'grid',
    sort: 'priority',
    themeNames: { auto: '跟随系统' },
    moneyCodes: ['USD'],
    sorts: { priority: '到期优先' },
    dateAt: () => '2027-01-01',
    confirm: () => true,
    pref: () => {},
    reset: () => {},
    navigate: () => {},
    notify: () => {},
    downloadFile: () => {},
    api: async (path, method) => {
      if (path === 'esims') return [];
      if (path === 'categories') return stdCats;
      // 当前 KV 有一条旧版明文密码账号
      if (path === 'accounts') {
        return [{ id: 'acc_legacy', region: 'US', account: 'old@example.com', password: 'plaintext_old_password', remark: '' }];
      }
      if (path === 'restore' && method === 'PUT') {
        restoreCalled = true;
        return { success: true };
      }
      throw new Error('unexpected api ' + path);
    },
  };
  vm.createContext(ctx);
  vm.runInContext(code, ctx);

  // 生成一份完全合法的加密备份
  const validBackupText = await ctx.sealBackup(
    { version: 1, assets: [], categories: stdCats, accounts: [] },
    'backup-pass-1234'
  );
  const fakeFile = { size: validBackupText.length, text: async () => validBackupText };

  let copy;
  ctx.downloadFile = (_,blob)=>{copy=blob};
  ctx.confirm = message=>!message.includes('原始副本');
  await ctx.importBackup(fakeFile,'backup-pass-1234');
  assert.equal(restoreCalled,false);
  const text=await copy.text();
  assert.ok(!text.includes('plaintext_old_password'));
  const raw=await ctx.decryptFile(text,'backup-pass-1234','renewal-snapshot-v1');
  assert.equal(raw.accounts[0].password,'plaintext_old_password');
  await assert.rejects(ctx.openBackup(text,'backup-pass-1234'),/原始副本/);
  await assert.rejects(ctx.sealBackup(raw,'backup-pass-1234'),/旧版明文密码/);
  ctx.confirm=()=>true;
  ctx.downloadFile=()=>{throw Error('download failed')};
  await assert.rejects(ctx.importBackup(fakeFile,'backup-pass-1234'),/download failed/);
  assert.equal(restoreCalled,false);
  ctx.downloadFile=()=>{};
  await ctx.importBackup(fakeFile,'backup-pass-1234');
  assert.equal(restoreCalled,true);
});

test('旧版选填字段为 null 时可以备份', () => {
  const stdCats = [
    'sim', 'vps', 'domain', 'website', 'ai', 'bank',
    'membership', 'software', 'storage', 'certificate', 'network', 'other',
  ].map((id, i) => ({ id, name: '分类' + i, icon: 'Box', tone: 'blue' }));

  const legacyWithNull = {
    id: 'sim_1',
    name: '旧手机卡',
    expireDate: '2027-05-01',
    remark: null,
    cycle: null,
  };
  assert.equal(asAsset(legacyWithNull).category, 'sim');
  assert.doesNotThrow(()=>validateBackup({version:1,categories:stdCats,assets:[legacyWithNull],accounts:[]}));
  assert.equal(updateAsset({},legacyWithNull).remark,'');
  assert.equal(updateAsset({}, {...legacyWithNull,remark:123}),null);
});

test('相同时间创建的账号独立，忽略多余字段', async () => {
  const db = createMemoryKV({ session_token_tok1: 'valid', account_list: '[]' });
  const env = { ESIM_DB: db };
  const origNow = Date.now;
  Date.now = () => 1798800000000;
  try {
    const body1 = { region: 'US', account: 'a@example.com', password: '', remark: '', extraInjected: 'x' };
    const body2 = { region: 'UK', account: 'b@example.com', password: '', remark: '' };
    await worker.fetch(makeReq('/api/accounts', { method: 'POST', token: 'tok1', body: body1 }), env, {});
    await worker.fetch(makeReq('/api/accounts', { method: 'POST', token: 'tok1', body: body2 }), env, {});
    const list = JSON.parse(db.store.get('account_list'));
    assert.equal(list.length, 2);
    assert.notEqual(list[0].id, list[1].id);
    assert.ok(!Object.hasOwn(list[0],'extraInjected'));
    await worker.fetch(makeReq('/api/accounts', { method: 'DELETE', token: 'tok1', body: { id: list[0].id } }), env, {});
    assert.deepEqual(JSON.parse(db.store.get('account_list')), [list[1]]);
  } finally {
    Date.now = origNow;
  }
});

test('北京时间跨日、费用精度和过期提醒', () => {
  // 北京时间跨日：UTC 15:59:59 仍是当天，UTC 16:00:00 进入次日
  assert.equal(beijingDay(Date.parse('2027-01-01T15:59:59Z')), '2027-01-01');
  assert.equal(beijingDay(Date.parse('2027-01-01T16:00:00Z')), '2027-01-02');

  // 续期金额 0 与 null 区分
  const asset = { id: 'x1', category: 'vps', name: 'VPS', expireDate: '2027-01-01' };
  const rZero = applyRenewal(
    asset,
    { previous: '2027-01-01', date: '2027-01-01', until: '2027-02-01', amount: 0, currency: 'USD', note: '免费续期' },
    '2027-01-01',
    'ev1'
  );
  assert.equal(rZero.renewals[0].amount, 0);
  assert.equal(rZero.renewals[0].currency, 'USD');

  // 验证 finance.js currencyTotals 0.1 + 0.2 = 0.3 且多币种不换汇
  const financeCode = fs.readFileSync(new URL('../web/finance.js', import.meta.url), 'utf8');
  const fCtx = {};
  vm.createContext(fCtx);
  vm.runInContext(financeCode, fCtx);
  const totals = fCtx.currencyTotals([
    { amount: 0.1, currency: 'USD' },
    { amount: 0.2, currency: 'USD' },
    { amount: 100, currency: 'CNY' },
  ]);
  assert.deepEqual(JSON.parse(JSON.stringify(totals)), [
    { currency: 'CNY', amount: 100 },
    { currency: 'USD', amount: 0.3 },
  ]);

  // 验证 nextReminder 过期每 7 天及北京时间 10:00 前后切换
  const expired = { id: 'e1', category: 'vps', name: 'VPS', expireDate: '2027-01-01' };
  assert.equal(nextReminder(expired, Date.parse('2027-01-02T01:59:00Z')), '2027-01-08');
  assert.equal(nextReminder(expired, Date.parse('2027-01-08T01:59:00Z')), '2027-01-08');
  assert.equal(nextReminder(expired, Date.parse('2027-01-08T02:00:00Z')), '2027-01-15');
});

test('同一实例同时请求验证码只发一条', async t => {
  const db = createMemoryKV();
  const env = {ESIM_DB:db,TG_BOT_TOKEN:'mock',TG_CHAT_ID:'local'};
  const send = t.mock.method(globalThis,'fetch',async()=>Response.json({ok:true}));
  const call = ()=>worker.fetch(makeReq('/api/auth/send',{method:'POST'}),env);
  const results = await Promise.all([call(),call()]);
  assert.deepEqual(results.map(r=>r.status),[200,429]);
  assert.equal(send.mock.callCount(),1);
  assert.equal((await call()).status,429);
});
