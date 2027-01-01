// 原记录仍使用 esim_list、expireDate 和按天计的 cycle。读取旧数据不触发迁移。
export const categories = Object.freeze({
  sim: '手机卡', vps: 'VPS 服务器', domain: '域名', website: '网站',
  ai: 'AI 订阅', bank: '银行卡', membership: '会员订阅', software: '软件服务',
  storage: '云存储', certificate: '证书', network: '网络服务', other: '其他'
});

export function asAsset(record) {
  return { category: 'sim', ...record };
}

const editable = [
  'name', 'category', 'expireDate', 'remark', 'number', 'cycle', 'platforms',
  'notifyAdvance', 'notifyInterval', 'notifyCount', 'provider', 'amount',
  'currency', 'period', 'managementUrl', 'renewalUrl', 'autoRenew', 'remindersEnabled',
  'details', 'customFields', 'tags', 'starred', 'archived'
];

function textMap(value) {
  return value && typeof value === 'object' && !Array.isArray(value) &&
    Object.values(value).every(v => typeof v === 'string');
}

// 只合并本次提交的字段；旧客户端的局部续期不能抹掉新版资料。
export function updateAsset(record, changes) {
  if (!changes || Array.isArray(changes) || typeof changes !== 'object') return null;
  const next = asAsset(record);
  for (const key of editable) {
    if (Object.hasOwn(changes, key)) {
      const nullable = ['remark','number','platforms','provider','cycle','notifyAdvance','notifyInterval','notifyCount'];
      next[key] = changes[key] === null && nullable.includes(key) ? '' : changes[key];
    }
  }
  if (typeof next.name !== 'string' || !next.name.trim() ||
      typeof next.category !== 'string' || !next.category.trim()) return null;
  const day = next.expireDate;
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
      !Number.isFinite(Date.parse(day)) || new Date(day).toISOString().slice(0,10) !== day) return null;

  for (const key of ['remark', 'number', 'platforms', 'provider']) {
    if (Object.hasOwn(changes, key) && typeof next[key] !== 'string') return null;
  }
  for (const key of ['cycle', 'notifyAdvance', 'notifyInterval', 'notifyCount']) {
    if (!Object.hasOwn(changes, key) || next[key] === '') continue;
    const value = next[key];
    if (!['number','string'].includes(typeof value) || !/^\d+$/.test(value) ||
        !Number.isSafeInteger(Number(value)) || (key === 'notifyInterval' && Number(value) < 1)) return null;
  }
  if (next.amount != null && (!Number.isFinite(next.amount) || next.amount < 0)) return null;
  if ((next.amount != null || next.currency != null) &&
      (typeof next.currency !== 'string' || !/^[A-Z]{3,10}$/.test(next.currency))) return null;
  if (next.period != null && (!['day','month','year'].includes(next.period.unit) ||
      !Number.isSafeInteger(next.period.count) || next.period.count <= 0)) return null;
  if (next.period && next.cycle && Number(next.cycle) > 0) return null;
  for (const key of ['archived', 'starred', 'autoRenew', 'remindersEnabled']) {
    if (next[key] != null && typeof next[key] !== 'boolean') return null;
  }
  for (const key of ['managementUrl','renewalUrl']) {
    const url = next[key];
    if (url == null || url === '') continue;
    if (typeof url !== 'string' || !URL.canParse(url)) return null;
    const parsed = new URL(url);
    if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) return null;
  }
  if (next.tags != null && (!Array.isArray(next.tags) || next.tags.some(t => typeof t !== 'string'))) return null;
  for (const key of ['details','customFields']) {
    if (Object.hasOwn(changes, key)) {
      if (!textMap(changes[key])) return null;
      next[key] = changes.replaceFields === true ? changes[key] : { ...record[key], ...changes[key] };
    }
  }
  return next;
}

export function validCategories(list) {
  if (!Array.isArray(list) || list.length > 200) return false;
  const ids = new Set(), names = new Set();
  for (const c of list) {
    if (!c || typeof c.id !== 'string' || !/^[a-z0-9-]{1,60}$/.test(c.id) ||
        typeof c.name !== 'string' || !c.name.trim() || c.name.length > 16 ||
        typeof c.icon !== 'string' || !/^[A-Z][a-zA-Z0-9]+$/.test(c.icon) ||
        !['blue','teal','orange','pink','purple','sky','slate'].includes(c.tone) ||
        (c.hidden !== undefined && typeof c.hidden !== 'boolean') ||
        names.has(c.name.trim()) || ids.has(c.id)) return false;
    ids.add(c.id);
    names.add(c.name.trim());
  }
  return list.some(c=>!c.hidden) && Object.keys(categories).every(id=>ids.has(id));
}
