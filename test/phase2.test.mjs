import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
import { HTML_CONTENT } from '../worker/shell.js';
import worker from '../worker/worker.js';
const html = execFileSync(process.execPath, ['scripts/build.mjs', '-'], { encoding: 'utf8' });
async function boot(source = html, width = 1280) {
  const nodes = {};
  function querySelector(k) {
    return (nodes[k] ??= {
      dataset: {},
      append() {},
      addEventListener() {},
      replaceChildren() {},
      close() {},
      showModal() {},
      setAttribute() {},
      querySelector,
    });
  }
  const context = vm.createContext({
    document: {
      documentElement: querySelector('html'),
      body: querySelector('body'),
      querySelector,
      addEventListener() {},
    },
    window: { crypto },
    crypto,
    URL,
    TextEncoder,
    structuredClone,
    scrollTo() {},
    innerWidth: width,
    localStorage: { getItem: () => (source === html ? null : undefined), setItem() {} },
    matchMedia: () => ({ addEventListener() {} }),
    addEventListener() {},
    clearTimeout() {},
    setTimeout() {},
    fetch: async (path) => Response.json(path === '/api/categories' ? null : []),
  });
  const run = (s) => vm.runInContext(s, context);
  if (source !== html) context.localStorage.getItem = (k) => (k === 'esim_auth_token' ? 'local' : null);
  await run(source.split('<script>')[1].split('</script>')[0]);
  return {
    run,
    nodes,
    click: (a, id = '') => run('action({dataset:' + JSON.stringify({ a, id }) + '})'),
  };
}
test('新安装时空分类配置正常显示首页，正式版不含模拟资产', async () => {
  const { nodes } = await boot(HTML_CONTENT);
  assert.match(nodes['#results'].innerHTML, /暂无资产/);
  assert.doesNotMatch(HTML_CONTENT, /demo-0|DMIT 香港/);
  assert.doesNotMatch(html, /fetch\s*\(|\/api\/|<script src=/);
});
test('手机宽度下状态筛选、分类、搜索、列表及隐私模式', async () => {
  const { run, click, nodes } = await boot(html, 390);
  const result = () => nodes['#results'].innerHTML;
  assert.equal(result().match(/<article/g).length, 18);
  assert.equal(run('tally(rows).soon'), 5);
  await click('state', 'today');
  assert.equal(result().match(/<article/g).length, 1);
  await click('cat', 'vps');
  await click('list');
  assert.match(result(), /192.0.2.128/);
  await click('privacy');
  assert.doesNotMatch(result(), /192.0.2.128|DMIT/);
  await click('privacy');
  await click('reset');
  run("filter={currency:'USD'};q='东京';render()");
  assert.match(result(), /Vultr|203.0.113.81/);
  assert.doesNotMatch(result(), /DMIT/);
});
test('仅填三项新增、修改、归档、恢复、删除及转义', async () => {
  const { run, click, nodes } = await boot();
  const data = {
    category: 'website',
    name: '<b>网站</b>',
    expireDate: '2030-01-01',
    period: '',
    provider: '',
    currency: '',
    amount: '',
    autoRenew: '',
    tags: '',
  };
  await run('saveAsset({dataset:{id:""},querySelectorAll:()=>[]},' + JSON.stringify(data) + ')');
  const id = run('rows.at(-1).id');
  assert.match(nodes['#results'].innerHTML, /&lt;b&gt;/);
  await run('persist({name:"新网站"},rows.at(-1).id)');
  await click('archiveNow', id);
  assert.doesNotMatch(nodes['#results'].innerHTML, /新网站/);
  await click('archiveView');
  assert.match(nodes['#results'].innerHTML, /新网站/);
  await click('restore', id);
  await click('delete', id);
  assert.equal(run('mock.esims.length'), 18);
});
test('分类权限、保存及已有资产保护，修改可清空选填字段', async () => {
  const { run } = await boot();
  const db = new Map([['session_token_local', 'valid']]);
  const env = {
    ESIM_DB: {
      get: async (k, o) => (o?.type === 'json' ? JSON.parse(db.get(k) ?? 'null') : db.get(k)),
      put: async (k, v) => db.set(k, v),
    },
  };
  const call = (method, body, path = 'categories', Authorization = 'local') =>
    worker.fetch(
      new Request('https://test.invalid/api/' + path, {
        method,
        body: JSON.stringify(body),
        headers: { Authorization },
      }),
      env
    );
  const cats = structuredClone(run('defaults'));
  assert.equal((await call('GET', undefined, 'categories', '')).status, 401);
  assert.equal((await call('PUT', cats)).status, 200);
  assert.equal((await call('PUT', [...cats, cats[0]])).status, 400);
  const { record } = await (
    await call(
      'POST',
      { name: '卡', category: 'sim', expireDate: '2030-01-01', details: { a: '1' } },
      'esims'
    )
  ).json();
  cats[0].hidden = true;
  assert.equal((await call('PUT', cats)).status, 409);
  const edited = await (
    await call('PUT', { id: record.id, replaceFields: true, details: {}, archived: true }, 'esims')
  ).json();
  assert.deepEqual(edited.record.details, {});
  assert.equal(edited.record.archived, true);
});
test('未选时间范围时默认全部，15 天提醒边界及星标排序', async () => {
  const { run } = await boot();
  assert.match(run("objOptions({'':'全部',3:'3天内'},'')"), /^<option value="" selected>全部/);
  assert.equal(run('assetStatus({expireDate:dateAt(15)})'), 'soon');
  assert.equal(run('assetStatus({expireDate:dateAt(16)})'), 'safe');
  assert.equal(run("rows.slice().sort(orderBy('far'))[0].starred"), true);
});
test('离线预览续期、历史、隐私模式及月末闰年计算', async () => {
  const { run, click, nodes } = await boot();
  assert.equal(run("nextDate('2028-01-31',{unit:'month',count:1})"), '2028-02-29');
  assert.equal(run("nextDate('2028-02-29',{unit:'year',count:1})"), '2029-02-28');
  assert.equal(
    run("suggestedDate({category:'sim',cycle:180,expireDate:'2030-02-15'},'2030-01-01')"),
    '2030-06-30'
  );
  assert.equal(
    run(
      "suggestedDate({category:'vps',period:{unit:'month',count:1},expireDate:'2030-01-31'},'2030-01-01')"
    ),
    '2030-02-28'
  );
  assert.equal(
    run(
      "suggestedDate({category:'vps',period:{unit:'month',count:1},expireDate:'2030-01-31'},'2030-02-02')"
    ),
    '2030-03-02'
  );
  assert.equal(run("suggestedDate({},'2030-02-02')"), '');
  nodes['#renew'] = { elements: { date: {}, until: {} } };
  await click('renew', 'demo-0');
  assert.match(nodes['#modal'].innerHTML, /实付金额/);
  await run(
    "persist({renewal:{previous:dateAt(),date:dateAt(),until:dateAt(30),note:'<b>续费</b>',amount:78,currency:'CNY'}},'demo-0')"
  );
  await click('detail', 'demo-0');
  assert.match(nodes['#modal'].innerHTML, /续费历史（2）/);
  assert.match(nodes['#modal'].innerHTML, /78.00 CNY/);
  assert.match(nodes['#modal'].innerHTML, /&lt;b&gt;续费/);
  assert.match(nodes['#modal'].innerHTML, /Telegram 消息预览/);
  await click('close');
  await click('privacy');
  await click('detail', 'demo-0');
  assert.doesNotMatch(nodes['#modal'].innerHTML, /78.00 CNY|续费历史|Telegram 消息预览/);
});
