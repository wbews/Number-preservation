import { categories } from './assets.js';
import { beijingDay, reminderOffset, reminderText } from './reminders.js';

export async function sendDue(event, env) {
  const db = env.ESIM_DB;
  const today = beijingDay(event.scheduledTime ?? Date.now());
  const rows = (await db.get('esim_list', { type: 'json' })) || [];
  const due = rows.map((a) => ({ a, left: reminderOffset(a, today) })).filter((x) => x.left !== null);
  if (!due.length) return;
  const token = env.TG_BOT_TOKEN || (await db.get('TG_BOT_TOKEN'));
  const chat = env.TG_CHAT_ID || (await db.get('TG_CHAT_ID'));
  if (!token || !chat) throw Error('Telegram 尚未配置');
  const names = new Map(
    ((await db.get('asset_categories', { type: 'json' })) || []).map((c) => [c.id, c.name])
  );
  const key = 'reminders:' + today;
  const sent = new Set((await db.get(key, { type: 'json' })) || []);
  const before = sent.size;
  const separator = '\n\n──────────\n\n';
  let batch = [],
    text = '';
  async function flush() {
    if (!batch.length) return;
    const res = await fetch('https://api.telegram.org/bot' + token + '/sendMessage', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chat, text, link_preview_options: { is_disabled: true } }),
    });
    if (!res.ok || !(await res.json()).ok) throw Error('Telegram 提醒未发送成功');
    for (const id of batch) sent.add(id);
    batch = [];
    text = '';
  }
  try {
    for (const { a, left } of due) {
      const id = JSON.stringify([a.id, a.expireDate]);
      if (sent.has(id)) continue;
      const category = a.category || 'sim';
      const block = reminderText(a, names.get(category) || categories[category] || '其他', left);
      if (text.length + separator.length + block.length > 4000) await flush();
      text += (text ? separator : '') + block;
      batch.push(id);
    }
    await flush();
  } finally {
    if (sent.size > before) await db.put(key, JSON.stringify([...sent]), { expirationTtl: 172800 });
  }
}
