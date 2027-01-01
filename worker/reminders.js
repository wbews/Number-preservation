// Worker 与离线预览共用同一套日历和文案。
export function beijingDay(now = Date.now()) {
  return new Date(now + 28800000).toISOString().slice(0, 10);
}
// 给定剩余天数，返回本次或之后最近一个提醒节点距到期的天数。
function nextOffset(a, left) {
  if (a.archived || a.remindersEnabled === false || !Number.isInteger(left)) return null;
  if (left <= 0) return Math.floor(left / 7) * 7;
  const configured = (v) => v !== '' && v != null;
  if (![a.notifyAdvance, a.notifyInterval, a.notifyCount].some(configured))
    return [15, 7, 3, 1, 0].find((n) => n <= left);
  const advance = configured(a.notifyAdvance) ? Number(a.notifyAdvance) : 15;
  const gap = Number(a.notifyInterval) || 1;
  const limit = Number(a.notifyCount) || Infinity;
  const index = Math.max(0, Math.ceil((advance - left) / gap));
  return index < limit ? Math.max(0, advance - index * gap) : 0;
}
export function reminderOffset(a, today) {
  const left = (Date.parse(a.expireDate) - Date.parse(today)) / 86400000;
  return nextOffset(a, left) === left ? left : null;
}
export function nextReminder(a, now = Date.now()) {
  // Cron 每日 02:00 UTC（北京时间 10:00）。
  const today = beijingDay(now);
  const left = (Date.parse(a.expireDate) - Date.parse(today)) / 86400000;
  const offset = nextOffset(a, left - Number(now >= Date.parse(today + 'T02:00:00Z')));
  return offset == null
    ? ''
    : new Date(Date.parse(a.expireDate) - offset * 86400000).toISOString().slice(0, 10);
}
export function reminderText(a, categoryName, left) {
  const clean = (v) =>
    Array.from(
      String(v ?? '')
        .trim()
        .replace(/\s+/g, ' ')
    )
      .slice(0, 200)
      .join('');
  const title =
    left > 0
      ? '⏳ 距到期还有 ' + left + ' 天'
      : left === 0
      ? '🔔 今日到期'
      : '⚠️ 已过期 ' + -left + ' 天';
  const sim = !a.category || a.category === 'sim';
  const lines = [title, clean(categoryName) + ' · ' + clean(a.name), '到期日期　' + a.expireDate];
  if (sim && a.number) lines.push('手机号码　' + clean(a.number));
  if (a.amount != null && a.currency) lines.push('续费金额　' + a.amount + ' ' + clean(a.currency));
  if (a.autoRenew) lines.push('已设置自动续费，请确认扣款结果。');
  else if (sim) lines.push('请确认保号要求，完成后更新日期。');
  if (sim && a.platforms) lines.push('注册平台　' + clean(a.platforms));
  if (a.remark) lines.push('备注　' + clean(a.remark));
  return lines.join('\n\n');
}
function validDay(value) {
  return (
    typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value
  );
}
export function applyRenewal(asset, input, today, eventId) {
  if (asset.archived) throw Error('请先恢复归档资产');
  if (input.previous !== asset.expireDate) throw Error('到期日期已变更，请刷新后重试');
  if (!validDay(input.date) || input.date > today) throw Error('续期日期不能晚于今天');
  if (!validDay(input.until) || input.until <= input.date || input.until <= asset.expireDate)
    throw Error('新到期日期应晚于原到期日期和续期日期');
  if (
    input.amount != null &&
    (!Number.isFinite(input.amount) ||
      input.amount < 0 ||
      typeof input.currency !== 'string' ||
      !/^[A-Z]{3,10}$/.test(input.currency))
  )
    throw Error('请检查实付金额和货币单位');
  if (typeof input.note !== 'string' || input.note.length > 300) throw Error('备注最多 300 字');
  const entry = {
    id: eventId,
    date: input.date,
    previous: asset.expireDate,
    until: input.until,
    amount: input.amount ?? null,
    currency: input.amount == null ? null : input.currency,
    note: input.note.trim(),
  };
  const next = { ...asset, expireDate: entry.until, renewals: [entry, ...(asset.renewals || [])] };
  if (!asset.category || asset.category === 'sim')
    next.details = { ...asset.details, 上次保号日期: entry.date };
  return next;
}
