const glyphs = {
  sim: 'CardSim',
  vps: 'Server',
  domain: 'Globe',
  website: 'PanelsTopLeft',
  ai: 'Sparkles',
  bank: 'CreditCard',
  membership: 'Clapperboard',
  software: 'AppWindow',
  storage: 'Cloud',
  certificate: 'ShieldCheck',
  network: 'Rocket',
  other: 'Box',
};
const palette = [
  'blue',
  'purple',
  'teal',
  'sky',
  'orange',
  'pink',
  'pink',
  'blue',
  'sky',
  'teal',
  'purple',
  'slate',
];
const defaults = Object.entries(labels).map(([id, name], n) => ({
  id,
  name,
  icon: glyphs[id],
  tone: palette[n],
}));
const fields = {
  sim: ['国家 / 地区', '运营商', '卡片类型', '卡片余额', '余额币种', '保号方式', '上次保号日期'],
  vps: [
    'IPv4 地址',
    'IPv6 地址',
    '国家 / 地区',
    '机房位置',
    '套餐名称',
    'CPU',
    '内存',
    '硬盘',
    '月流量',
    '带宽',
    '操作系统',
    '购买日期',
    '服务器用途',
    '关联域名',
  ],
  domain: ['域名', '注册日期', 'DNS 服务商', '域名用途', '注册邮箱', '关联网站'],
  website: ['网站地址', '网站类型', '建站程序', '网站后台地址', '到期事项', '关联域名'],
  ai: ['登录账号', '订阅套餐', '登录方式', '订阅渠道', '订阅日期', '支付方式'],
  bank: [
    '卡号后四位',
    '国家 / 地区',
    '卡片类型',
    '卡片形式',
    '卡组织',
    '卡片有效期',
    '提醒事项',
    '年费金额',
    '年费收取日期',
    '免年费条件',
    '绑定平台',
  ],
  membership: ['登录账号', '会员类型', '所属地区', '订阅渠道', '支付方式'],
  software: ['授权账号', '软件版本', '授权类型', '授权设备数量', '购买渠道', '购买日期'],
  storage: ['登录账号', '套餐容量', '所属地区', '订阅渠道', '支付方式', '主要用途'],
  certificate: ['关联域名', '证书类型', '签发日期', '更新方式'],
  network: ['登录账号', '套餐名称', '套餐流量', '流量重置周期', '流量重置日', '购买日期'],
  other: [],
};
const moneyCodes = 'USD CNY HKD EUR GBP JPY SGD TWD CAD AUD KRW THB MYR TRY USDT'.split(' ');
const units = { day: '天', month: '个月', year: '年' };
const periods = {
  '': '不设置',
  'day:7': '每周',
  'month:1': '每月',
  'month:3': '每季度',
  'month:6': '每半年',
  'year:1': '每年',
  'year:2': '每两年',
  'year:3': '每三年',
  'year:5': '每五年',
  custom: '自定义',
};
const dayMs = 86400000;
const dateAt = (offset = 0, now = Date.now()) =>
  new Date(now + 28800000 + dayMs * offset).toISOString().slice(0, 10);
const days = (a) => Math.round((Date.parse(a.expireDate) - Date.parse(dateAt())) / dayMs);
function assetStatus(a) {
  const d = days(a),
    n = a.notifyAdvance;
  return d < 0
    ? 'late'
    : d === 0
    ? 'today'
    : d <= (n == null || n === '' ? 15 : Number(n))
    ? 'soon'
    : 'safe';
}
function period(a) {
  return a.period || (Number(a.cycle) > 0 ? { count: Number(a.cycle), unit: 'day' } : null);
}
function periodText(a) {
  const p = period(a);
  return p ? periods[p.unit + ':' + p.count] || '每 ' + p.count + ' ' + units[p.unit] : '';
}
function nextDate(base, p) {
  if (!p || !base) return base;
  const d = new Date(base);
  if (p.unit === 'day') d.setUTCDate(d.getUTCDate() + p.count);
  else {
    const day = d.getUTCDate();
    d.setUTCDate(1);
    d.setUTCMonth(d.getUTCMonth() + p.count * (p.unit === 'year' ? 12 : 1));
    const last = new Date(d);
    last.setUTCMonth(last.getUTCMonth() + 1, 0);
    d.setUTCDate(Math.min(day, last.getUTCDate()));
  }
  return isNaN(d) ? '' : d.toISOString().slice(0, 10);
}
function secondary(a) {
  const d = a.details || {};
  return (
    {
      sim: a.number,
      vps: d['IPv4 地址'] || d['IPv6 地址'],
      domain: a.provider,
      bank: d['卡号后四位'] && '尾号 ' + d['卡号后四位'],
      website: d['网站地址'],
      storage: d['套餐容量'],
      software: d['授权账号'],
      certificate: d['关联域名'],
      network: d['套餐名称'],
    }[a.category] ||
    d['登录账号'] ||
    a.provider ||
    a.tags?.[0] ||
    ''
  );
}
const statusTitles = {
  all: '全部资产',
  safe: '正常',
  soon: '即将到期',
  today: '今日到期',
  late: '已过期',
};
function tally(rows) {
  const counts = { all: rows.length, safe: 0, soon: 0, today: 0, late: 0 };
  for (const a of rows) counts[assetStatus(a)]++;
  return counts;
}
function matchText(a, q, label) {
  const s = [
    a.name,
    label,
    a.number,
    a.provider,
    a.platforms,
    a.remark,
    ...(a.tags || []),
    ...Object.values(a.details || {}),
    ...Object.values(a.customFields || {}),
  ]
    .join(' ')
    .toLowerCase();
  return q
    .toLowerCase()
    .trim()
    .split(/\s+/)
    .every(
      (w) =>
        s.includes(w) || (/\d/.test(w) && s.replace(/[ ()-]/g, '').includes(w.replace(/[()-]/g, '')))
    );
}
function orderBy(key) {
  const group = (a) => ({ today: 0, late: 1, soon: 2, safe: 3 }[assetStatus(a)]);
  return (a, b) => {
    const pin = Number(!!b.starred) - Number(!!a.starred);
    if (pin) return pin;
    if (key === 'name') return a.name.localeCompare(b.name, 'zh-CN');
    if (key === 'added') return 0;
    if (key === 'edited') return (b.updatedAt || 0) - (a.updatedAt || 0);
    if (key === 'price')
      return (a.currency || '~').localeCompare(b.currency || '~') || (b.amount ?? -1) - (a.amount ?? -1);
    if (key === 'far') return days(b) - days(a);
    if (key === 'priority')
      return group(a) - group(b) || (days(a) < 0 ? days(b) - days(a) : days(a) - days(b));
    return days(a) - days(b);
  };
}
