import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/worker.js';
import { reminderOffset, beijingDay, applyRenewal, reminderText } from '../worker/reminders.js';
const now = Date.parse('2028-02-28T16:00:00Z');
const day = (n) => beijingDay(now + n * 86400000);
const base = {
  id: 'one',
  category: 'vps',
  name: '香港主机',
  expireDate: day(0),
  amount: 9.99,
  currency: 'USD',
};
const entry = {
  previous: day(0),
  date: day(-1),
  until: day(31),
  amount: 68,
  currency: 'CNY',
  note: '月付',
};
function fixture(rows = [base]) {
  const data = new Map([
    ['esim_list', JSON.stringify(rows)],
    ['session_token_local', 'valid'],
  ]);
  const env = {
    TG_BOT_TOKEN: 'mock',
    TG_CHAT_ID: 'mock',
    ESIM_DB: {
      get: async (k, o) => (o?.type === 'json' ? JSON.parse(data.get(k) ?? 'null') : data.get(k)),
      put: async (k, v) => data.set(k, v),
    },
  };
  const put = async (body, token = 'local') =>
    worker.fetch(
      new Request('https://test.invalid/api/esims', {
        method: 'PUT',
        headers: { Authorization: token },
        body: JSON.stringify({ id: 'one', ...body }),
      }),
      env
    );
  return { put, data, run: () => worker.scheduled({ scheduledTime: now }, env) };
}
test('北京时间跨日、默认提醒、自定义间隔和次数上限', () => {
  assert.equal(day(0), '2028-02-29');
  assert.equal(beijingDay(now - 1), '2028-02-28');
  const hits = (a) =>
    Array.from({ length: 31 }, (_, i) => 16 - i).filter(
      (n) => reminderOffset({ ...a, expireDate: day(n) }, day(0)) !== null
    );
  assert.deepEqual(hits({}), [15, 7, 3, 1, 0, -7, -14]);
  assert.deepEqual(
    hits({ notifyAdvance: '10', notifyInterval: '3', notifyCount: '2' }),
    [10, 7, 0, -7, -14]
  );
  assert.deepEqual(hits({ notifyAdvance: '0' }), [0, -7, -14]);
  assert.deepEqual(hits({ remindersEnabled: false }), []);
  assert.deepEqual(hits({ archived: true }), []);
});
test('分段纯文本按原币显示，隐藏空字段，不带自定义私密信息', () => {
  const text = reminderText({ ...base, customFields: { key: 'secret' } }, 'VPS 服务器', 0);
  assert.equal(
    text,
    '🔔 今日到期\n\nVPS 服务器 · 香港主机\n\n到期日期　2028-02-29\n\n续费金额　9.99 USD'
  );
  assert.match(reminderText({ ...base, autoRenew: true }, '会员', 7), /确认扣款/);
});
test('多条合并，超长拆分，失败后重试跳过已成功批次', async (t) => {
  const rows = Array.from({ length: 22 }, (_, i) => ({
    ...base,
    id: String(i),
    name: '主机-' + i + '号',
    remark: '文'.repeat(400),
  }));
  const { run } = fixture(rows);
  const sent = [];
  let failed = false;
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    assert.equal(url, 'https://api.telegram.org/botmock/sendMessage');
    const { text, chat_id } = JSON.parse(opts.body);
    assert.equal(chat_id, 'mock');
    assert.ok(text.length <= 4096);
    if (sent.length === 1 && !failed) {
      failed = true;
      return Response.json({ ok: false });
    }
    sent.push(text);
    return Response.json({ ok: true });
  });
  await assert.rejects(run(), /未发送成功/);
  await run();
  await run();
  assert.ok(sent.length >= 2 && sent.length < 22);
  for (const row of rows) assert.equal(sent.join('').split(row.name).length, 2);
});
test('续期保存历史、保留原报价、更新保号日期，非法输入不能修改', () => {
  const sim = { ...base, category: 'sim', details: { 运营商: 'A' } };
  const changed = applyRenewal(sim, entry, day(0), 'event');
  assert.equal(changed.details['上次保号日期'], entry.date);
  assert.equal(changed.details['运营商'], 'A');
  assert.equal(changed.currency, 'USD');
  assert.equal(changed.renewals[0].currency, 'CNY');
  for (const patch of [
    { until: '2028-02-30' },
    { date: day(1) },
    { amount: -1 },
    { until: day(0) },
    { currency: '' },
    { amount: '2' },
  ])
    assert.throws(() => applyRenewal(sim, { ...entry, ...patch }, day(0), 'x'));
  assert.equal(sim.renewals, undefined);
});
test('续期接口鉴权、重复提交、手动修正日期及新提醒周期', async (t) => {
  const { run, put, data } = fixture();
  t.mock.method(Date, 'now', () => now);
  t.mock.method(globalThis, 'fetch', async () => assert.fail('续期后不应再提醒旧日期'));
  const body = { renewal: entry };
  assert.equal((await put(body, '')).status, 401);
  assert.equal((await put(body)).status, 200);
  assert.equal((await put(body)).status, 400);
  await run();
  const r = await (await put({ expireDate: day(32), renewals: [] })).json();
  assert.equal(r.record.renewals.length, 1);
  assert.equal(r.record.renewals[0].until, day(31));
  const next = { ...entry, previous: day(32), until: day(63), amount: null };
  assert.equal((await put({ renewal: next })).status, 200);
  const [a] = JSON.parse(data.get('esim_list'));
  assert.deepEqual(
    a.renewals.map((r) => r.amount),
    [null, 68]
  );
  assert.equal(a.expireDate, day(63));
});
import { nextReminder } from '../worker/reminders.js';
test('下次提醒与每日 10 点的检查时间一致', () => {
  const before = Date.parse(day(0) + 'T01:59:59Z');
  const after = before + 1000;
  const a = { ...base, expireDate: day(15) };
  assert.equal(nextReminder(a, before), day(0));
  assert.equal(nextReminder(a, after), day(8));
  assert.equal(nextReminder({ ...a, notifyAdvance: 15, notifyCount: 1 }, after), day(15));
  assert.equal(nextReminder(base, after), day(7));
  assert.equal(nextReminder({ ...base, archived: true }, before), '');
});
