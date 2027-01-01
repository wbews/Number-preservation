const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_PATH ||
  process.env.HOME +
    '/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const dir = path.resolve(__dirname, '../../qa');
fs.mkdirSync(dir, { recursive: true });
const launch = () =>
  chromium.launch({
    executablePath:
      process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    headless: true,
    args: [
      '--disable-background-networking',
      '--disable-breakpad',
      '--disable-crash-reporter',
      '--no-first-run',
      '--host-resolver-rules=MAP * ~NOTFOUND',
    ],
  });
(async () => {
  const b = await launch();
  const errors = [];
  try {
    console.log('Chrome', b.version());
    const worker = (await import('../worker/worker.js')).default;
    const html = require('node:child_process').execFileSync(
      process.execPath,
      [path.resolve(__dirname, '../scripts/build.mjs'), '-'],
      { encoding: 'utf8' }
    );
    const db = new Map(),
      sent = [];
    const env = {
      TG_CHAT_ID: 'local',
      TG_BOT_TOKEN: 'mock',
      ESIM_DB: {
        get: async (k, o) => (o?.type === 'json' ? JSON.parse(db.get(k) ?? 'null') : db.get(k)),
        put: async (k, v) => db.set(k, v),
        delete: async (k) => db.delete(k),
      },
    };
    global.fetch = async (url, opts) => {
      assert.equal(url, 'https://api.telegram.org/botmock/sendMessage');
      sent.push(JSON.parse(opts.body));
      return Response.json({ ok: true });
    };
    const p = await b.newPage({ serviceWorkers: 'block' });
    p.setDefaultTimeout(2600);
    p.on('pageerror', (e) => {
      errors.push(e.message);
      console.log(e.message);
    });
    p.on('dialog', (d) => d.accept());
    await p.route('**/*', async (r) => {
      const req = r.request(),
        url = new URL(req.url());
      if (url.host === 'demo.invalid' && url.pathname === '/')
        return r.fulfill({ contentType: 'text/html', body: html });
      if (url.host !== 'qa.invalid') {
        errors.push('blocked ' + url.host);
        return r.abort();
      }
      const res = await worker.fetch(
        new Request(req.url(), {
          method: req.method(),
          headers: req.headers(),
          body: req.postData() || undefined,
        }),
        env
      );
      await r.fulfill({
        status: res.status,
        headers: Object.fromEntries(res.headers),
        body: await res.text(),
      });
    });
    const shot = async (name) => {
      await p.evaluate(
        () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())))
      );
      await p.screenshot({ path: path.join(dir, name + '.png'), animations: 'disabled' });
    };
    const size = (width) => p.setViewportSize({ width, height: width < 700 ? 844 : 900 });
    const click = (a, parent = '') =>
      p
        .locator(parent + ' [data-a="' + a + '"]:visible')
        .first()
        .click();
    const fill = (name, v) => p.locator('[name="' + name + '"]:visible').fill(v);
    const submit = (id) => p.locator('button[form="' + id + '"]').click();
    const show = (sel) => p.locator(sel).first().waitFor({ state: 'visible' });
    const bounds = async (label) => {
      const bad = await p.evaluate(() =>
        [
          ...document.querySelectorAll(
            'header .wrap,nav,.tools,.title,.tr,.card,.foot,.metric,dialog section,.panel,body,#stats,.bill'
          ),
        ]
          .filter((e) => e.clientWidth && e.scrollWidth > e.clientWidth + 2)
          .map((e) => [e.className || e.id || e.tagName, e.scrollWidth - e.clientWidth])
      );
      assert.deepEqual(bad, [], label + ' overflow ' + JSON.stringify(bad.slice(0, 4)));
    };
    try {
      await p.goto('https://demo.invalid');
      await show('.card');
      for (const w of [1920, 1440, 1366, 1161, 1024, 1001, 821, 820, 768, 540, 390, 360, 320]) {
        await size(w);
        assert.ok(
          await p.evaluate(() => {
            const a = document.querySelector('#search').getBoundingClientRect(),
              b = document.querySelector('#query').getBoundingClientRect();
            return b.top >= a.top && b.bottom <= a.bottom && b.width > 120;
          })
        );
        await bounds('home' + w);
        if ([1440, 821, 390, 320].includes(w)) await shot('home' + w);
        await click('list');
        await bounds('list' + w);
        if (w === 390) await shot('list390');
        await click('grid');
      }
      await size(390);
      await click('add');
      await p.waitForSelector('#edit');
      assert.match(await p.locator('#edit').textContent(), /留空或填写 0 表示不限次数/);
      await shot('add');
      await click('close', 'dialog');
      for (const k of ['settings', 'cost', 'vault', 'home']) {
        await click(k, 'nav');
        await bounds(k);
        await shot(k);
      }
      await p.emulateMedia({ colorScheme: 'dark' });
      await shot('dark');
      await p.emulateMedia({ colorScheme: 'light' });
      await p.fill('#query', '东京');
      assert.equal(await p.locator('.card').count(), 1);
      await click('clear');
      await click('filter');
      await p.selectOption('#filters [name=currency]', 'CNY');
      await submit('filters');
      await show('#chips .chip');
      await click('reset');
      await click('sort');
      await click('setSort', '#menu');
      await click('privacy');
      assert.ok(await p.isDisabled('#query'));
      assert.ok(!(await p.locator('#results').innerText()).includes('DMIT'));
      await click('privacy');
      assert.ok(await p.isEnabled('#query'));
      await click('renew', '.card');
      await shot('renew');
      await submit('renew');
      await p.waitForSelector('dialog[open]', { state: 'hidden' });
      await click('detail', '.card');
      await p.locator('summary').filter({ hasText: '续费历史' }).click();
      await shot('history');
      await click('close', 'dialog');
      console.log('demo interactions OK');
      await p.goto('https://qa.invalid/');
      await show('#login');
      await shot('login');
      await size(320);
      assert.ok(await p.isDisabled('.brand'));
      await show('#login');
      await p.clock.install();
      await click('otp');
      await p.waitForSelector('[data-a=otp]:disabled');
      await p.clock.fastForward(61000);
      assert.ok(await p.isEnabled('[data-a=otp]'));
      assert.equal(await p.locator('[data-a=otp] svg').count(), 1);
      db.delete('admin_auth_cooldown');
      await click('otp');
      await p.waitForSelector('[data-a=otp]:disabled');
      const code = sent.at(-1).text.match(/<code>([0-9]+)<\/code>/)[1];
      await fill('code', '000000');
      await p.click('#login .primary');
      await p.waitForSelector('#toast:has-text("剩余")');
      await fill('code', code);
      await p.click('#login .primary');
      await show('#stats');
      await bounds('logged in 320');
      await size(390);
      assert.equal(db.has('admin_auth_code'), false);
      console.log('OTP OK');
      await click('add');
      await fill('name', '本地测试');
      await fill('expireDate', '2030-04-01');
      await fill('number', '+447700900000');
      await p.selectOption('#edit [name=category]', 'domain');
      await p.selectOption('#edit [name=category]', 'sim');
      assert.equal(await p.inputValue('[name=number]'), '+447700900000');
      await submit('edit');
      await show('.card');
      const assets = () => JSON.parse(db.get('esim_list'));
      assert.equal(assets()[0].number, '+447700900000');
      await click('more', '.card');
      await click('edit', '#menu');
      await fill('amount', '8.50');
      await p.selectOption('[name=period]', 'month:1');
      await submit('edit');
      await p.waitForSelector('dialog[open]', { state: 'hidden' });
      assert.ok(await p.isEnabled('#query'));
      await click('renew', '.card');
      assert.equal(await p.inputValue('[name=until]'), '');
      await fill('until', '2030-05-01');
      await submit('renew');
      await p.waitForSelector('dialog[open]', { state: 'hidden' });
      assert.equal(assets()[0].renewals.length, 1);
      await click('more', '.card');
      await click('archive', '#menu');
      await click('archiveNow', 'dialog');
      await show('.empty');
      await click('moreCats');
      await click('archiveView', '#menu');
      await click('restore', '.card');
      await show('.empty');
      await click('home', 'nav');
      await show('.card');
      await click('more', '.card');
      await click('duplicate', '#menu');
      await submit('edit');
      await show('.card:nth-child(2)');
      await click('more', '.card');
      await click('askDelete', '#menu');
      await click('delete', 'dialog');
      await p.waitForSelector('.card:nth-child(2)', { state: 'hidden' });
      console.log('assets OK');
      await size(1440);
      await click('vault', 'nav');
      await fill('password', 'test-master');
      await p.click('#unlock button');
      await show('#accountQuery');
      await click('account');
      await fill('region', '香港');
      await fill('account', 'QA-USER');
      await fill('password', 'qa-local-secret');
      await submit('account');
      await show('.accountRows .row');
      assert.ok(!db.get('account_list').includes('qa-local-secret'));
      await click('lock');
      await fill('password', 'incorrect');
      await p.click('#unlock button');
      await show('#toast:has-text("主密码错误")');
      await fill('password', 'test-master');
      await p.click('#unlock button');
      await show('#accountQuery');
      await p.fill('#accountQuery', 'no match');
      assert.equal(await p.locator('.accountRows .row:visible').count(), 0);
      await p.fill('#accountQuery', 'QA');
      await click('account', '.accountRows');
      assert.equal(await p.inputValue('#account [name=password]'), 'qa-local-secret');
      await click('close', 'dialog');
      await click('settings', 'nav');
      await p.selectOption('[name=currency]', 'CNY');
      await p.click('#categorySettings summary');
      await p.locator('#categorySettings > [data-a=editCat]').click();
      await show('#categoryForm');
      await fill('name', '测试分类');
      await submit('categoryForm');
      await show('#categorySettings[open]');
      assert.match(db.get('asset_categories'), /测试分类/);
      console.log('vault/settings OK');
      const download = async (fn, name) => {
        const event = p.waitForEvent('download');
        await fn();
        const d = await event;
        await d.saveAs(path.join(dir, name));
      };
      await download(() => click('excel'), 'qa.xlsx');
      await click('backup');
      await fill('secret', 'new-backup');
      await fill('repeat', 'new-backup');
      await download(() => submit('backup'), 'qa.json');
      assert.ok(!fs.readFileSync(path.join(dir, 'qa.json'), 'utf8').includes('QA-USER'));
      await click('home', 'nav');
      await click('more', '.card');
      await click('askDelete', '#menu');
      await click('delete', 'dialog');
      await show('.empty');
      await click('settings', 'nav');
      await click('restoreFile');
      await p.setInputFiles('[name=backupFile]', path.join(dir, 'qa.json'));
      await fill('secret', 'new-backup');
      await download(() => submit('restore'), 'before.json');
      await show('.card');
      assert.equal(assets().length, 1);
      await p.reload();
      await show('.card');
      await click('logout');
      await show('#login');
      assert.ok(!Array.from(db.keys()).some((k) => k.startsWith('session_token_')));
      console.log('Excel / backup / restore / logout OK');
      await p.goto('https://demo.invalid/');
      for (const category of [
        'sim',
        'domain',
        'website',
        'vps',
        'certificate',
        'network',
        'storage',
        'membership',
        'software',
        'other',
        'bank',
        'ai',
      ]) {
        await click('add');
        await p.selectOption('#edit [name=category]', category);
        await fill('name', 'QA-' + category);
        await fill('expireDate', '2035-02-01');
        await submit('edit');
        await p.waitForSelector('dialog[open]', { state: 'hidden' });
      }
      assert.equal(await p.locator('.card').count(), 24);
      await click('next');
      assert.equal(await p.locator('.card').count(), 6);
      await click('prev');
      await p.fill('#query', 'QA-');
      assert.equal(await p.locator('.card').count(), 12);
      console.log('12 categories + pagination OK');
      const local = await b.newPage({ offline: true });
      local.setDefaultTimeout(3000);
      local.on('pageerror', (e) => errors.push(e.message));
      const { pathToFileURL } = require('node:url');
      const desktop = path.join(dir, 'offline.html'),
        mobile = path.join(dir, 'mobile.html');
      require('node:child_process').execFileSync(process.execPath, [
        path.resolve(__dirname, '../scripts/build.mjs'),
        desktop,
        mobile,
      ]);
      for (const file of [desktop, mobile]) {
        await local.goto(pathToFileURL(file).href);
        const view = file === desktop ? local : local.frameLocator('iframe');
        await view.locator('.card').first().waitFor();
        assert.equal(await view.locator('.card').count(), 18);
        await view.locator('nav [data-a=vault]').click();
        await view.locator('#unlock input').fill('test-offline');
        await view.locator('#unlock button').click();
        await view.locator('#accountQuery').waitFor();
      }
      console.log('offline HTML OK');
      assert.deepEqual(errors, []);
    } catch (e) {
      await shot('failure');
      console.log('toast', await p.locator('#toast').textContent());
      throw e;
    }
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
