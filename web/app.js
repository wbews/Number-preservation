const $ = (s) => document.querySelector(s);
const root = $('#root'),
  modal = $('#modal'),
  menu = $('#menu');
const esc = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (k) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[k])
  );
const ico = (name, n = 18) =>
  `<svg aria-hidden="true" width="${n}" height="${n}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">${
    Object.hasOwn(icons, name) ? icons[name] : icons.Box
  }</svg>`;
const btn = (a, title, icon = '', cls = '', id = '', label = title) =>
  `<button type="button" data-a="${a}" data-id="${esc(id)}" class="${cls}" aria-label="${esc(
    label
  )}" title="${esc(label)}">${icon ? ico(icon) : ''}${esc(title)}</button>`;
const objOptions = (o, v) =>
  Object.entries(o)
    .sort(([a], [b]) => Number(!b) - Number(!a))
    .map(([k, n]) => `<option value="${esc(k)}" ${String(v) === k ? 'selected' : ''}>${esc(n)}</option>`)
    .join('');
const getPref = (k, d) => {
  try {
    return localStorage.getItem('rt2-' + (demo ? 'preview-' : '') + k) || d;
  } catch {
    return d;
  }
};
const pref = (k, v) => {
  try {
    localStorage.setItem('rt2-' + (demo ? 'preview-' : '') + k, v);
  } catch {}
};
const sorts = {
  priority: '到期优先',
  near: '到期日从近到远',
  far: '到期日从远到近',
  added: '最近添加',
  edited: '最近修改',
  name: '名称 A–Z',
  price: '同币种金额从高到低',
};
let rows = [],
  cats = defaults,
  page = 'home',
  filter = {},
  q = '',
  cat = '',
  state = 'all',
  archive = false,
  num = 1;
let mode = getPref('view', 'grid'),
  privacy = getPref('private', '0') === '1',
  theme = getPref('theme', 'auto'),
  defaultCurrency = getPref('currency', 'USD'),
  sort = getPref('sort', 'priority');
let timer,
  vaultKey = null,
  accounts = [],
  pending = false;
const category = (id) =>
  cats.find((c) => c.id === id) ||
  defaults.find((c) => c.id === id) || { name: '其他', icon: 'Box', tone: 'slate' };

const money = (a) =>
  a.amount == null
    ? ''
    : Number(a.amount).toLocaleString('zh-CN', {
        minimumFractionDigits: ['JPY', 'KRW'].includes(a.currency) ? 0 : 2,
        maximumFractionDigits: 8,
      }) +
      ' ' +
      a.currency;
const translate = { sim: '保号周期', ai: '订阅周期', membership: '订阅周期', certificate: '更新周期' };
const dateLabel = (a) =>
  a.category === 'sim'
    ? '本次保号截止日'
    : a.category === 'certificate'
    ? '证书到期日'
    : a.autoRenew && ['membership', 'ai', 'storage'].includes(a.category)
    ? '下次扣款日'
    : '到期日期';
function notify(s) {
  clearTimeout(timer);
  const host = modal.open ? modal : document.body;
  host.append($('#toast'));
  $('#toast').textContent = s;
  $('#toast').hidden = false;
  timer = setTimeout(() => ($('#toast').hidden = true), 2600);
}
function dismissDialog() {
  menu.hidden = true;
  modal.close();
  document.body.append($('#toast'));
  modal.replaceChildren();
}
function pop(title, body, footer = '', type = '') {
  document.body.append($('#toast'));
  menu.hidden = true;
  modal.className = type;
  modal.innerHTML = `<div class="dialogTitle row"><h2>${esc(title)}</h2>${btn(
    'close',
    '',
    'X',
    'round',
    '',
    '关闭'
  )}</div><section>${body}</section>${footer ? '<footer>' + footer + '</footer>' : ''}`;
  if (!modal.open) modal.showModal();
  modal.querySelector('section').scrollTop = 0;
}
function confirmBox(title, body, action, id, ok = '确认', danger = false) {
  pop(
    title,
    `<p>${esc(body)}</p>`,
    btn('close', '取消', '', 'outline') + btn(action, ok, '', danger ? 'dangerBtn' : 'primary', id),
    'compact'
  );
}
function openMenu(anchor, content) {
  $('#toast').hidden = true;
  menu.innerHTML = content;
  menu.hidden = false;
  const box = anchor.getBoundingClientRect();
  const x = Math.max(8, Math.min(innerWidth - menu.offsetWidth - 10, box.right - menu.offsetWidth));
  menu.style.left = x + 'px';
  menu.style.top =
    Math.max(
      8,
      box.bottom + menu.offsetHeight + 8 > innerHeight ? box.top - menu.offsetHeight - 6 : box.bottom + 6
    ) + 'px';
}
const themeNames = {
  auto: '跟随系统', light: '简约浅色', dark: '简约深色',
  classic: '经典流彩', aurora: '极光之夜', mint: '清新薄荷',
};
const glassThemes = new Set(['classic', 'aurora', 'mint']);
let motion = getPref('motion', '1') !== '0';
function applyTheme() {
  if (!Object.hasOwn(themeNames, theme)) theme = 'auto';
  const data = document.documentElement.dataset;
  const dark = theme === 'auto' ? matchMedia('(prefers-color-scheme: dark)').matches
    : theme === 'dark' || theme === 'aurora';
  const skin = glassThemes.has(theme) ? theme : '';
  const palette = dark ? 'dark' : 'light';
  if (data.theme && (data.theme !== palette || (data.skin || '') !== skin)) {
    data.switching = 'true';
    // Commit the new palette before allowing pointer transitions again.
    setTimeout(() => delete data.switching, 50);
  }
  data.theme = palette;
  if (skin) data.skin = skin;
  else delete data.skin;
  data.motion = motion ? 'on' : 'off';
}
function themeChoices(large = false) {
  return Object.entries(themeNames).map(([id, name]) =>
    `<button type="button" data-a="applyTheme" data-id="${id}" aria-pressed="${theme === id}">
      <span aria-hidden="true" class="swatch ${id}">${large ? '<i></i>' : ''}</span>${name}
      ${theme === id ? ico('Check', 16) : ''}
    </button>`
  ).join('');
}
function header() {
  $('.brand').disabled = false;
  applyTheme();
  $('nav').innerHTML = [
    ['home', '资产管理', 'LayoutGrid'],
    ['vault', '加密账号库', 'Vault'],
    ['cost', '费用统计', 'ChartColumn'],
    ['settings', '系统设置', 'Settings'],
  ]
    .map(([k, t, i]) => btn(k, t, i, k === page ? 'active' : ''))
    .join('');
  $('.actions').innerHTML =
    (demo ? '<span class="preview" title="模拟数据，刷新后重置">本地预览</span>' : '') +
    btn('privacy', '', privacy ? 'EyeOff' : 'Eye', 'round', '', privacy ? '退出隐私模式' : '隐私模式') +
    btn(
      'theme',
      '',
      document.documentElement.dataset.theme === 'dark' ? 'Moon' : 'Sun',
      'round',
      '',
      '切换主题'
    ) +
    (demo ? '' : btn('logout', '', 'LogOut', 'round', '', '退出登录'));
}
function navigate(where) {
  dismissDialog();
  if (where !== 'vault' || privacy) {
    clearTimeout(lockTimer);
    vaultKey = null;
    accounts = [];
  }
  page = where;
  header();
  scrollTo(0, 0);
  if (where === 'home') home();
  if (where === 'settings') settings();
  if (where === 'vault') vault();
  if (where === 'cost') cost();
}
function home() {
  root.innerHTML = `<div class="row title"><h1>资产管理</h1><span class="date">${ico(
    'CalendarDays',
    16
  )}${new Date().toLocaleDateString('zh-CN', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    weekday: 'short',
    timeZone: 'Asia/Shanghai',
  })}</span>${btn('add', '添加资产', 'Plus', 'primary')}</div>
 <div id="stats"></div><div class="row" id="categories"></div>
 <div class="row tools">
 <label id="search">${ico(
   'Search'
 )}<input autocomplete="off" id="query" placeholder="搜索名称、手机号、IP、域名…" aria-label="搜索资产" value="${esc(
    q
  )}">${btn('clear', '', 'X', 'round', '', '清空搜索')}</label>
 ${btn('filter', '筛选', 'SlidersHorizontal', 'outline')}
 <button data-a="sort" class="outline" title="排序">${ico(
   'ArrowUpDown',
   16
 )}<span id="sortText"></span>${ico('ChevronDown', 14)}</button>
 <div id="switch" class="row">${
   btn('grid', '卡片', 'LayoutGrid') + btn('list', '列表', 'List')
 }</div></div>
 <div id="chips"></div><div id="results"></div>`;
  $('#query').disabled = privacy;
  $('#query').oninput = (e) => {
    q = e.target.value;
    num = 1;
    render();
  };
  render();
}
function filtered(a) {
  const f = filter,
    d = days(a);
  return (
    (!f.star || a.starred) &&
    (!f.days || (d >= 0 && d <= +f.days)) &&
    (!f.from || a.expireDate >= f.from) &&
    (!f.to || a.expireDate <= f.to) &&
    (!f.provider || a.provider === f.provider) &&
    (!f.currency || a.currency === f.currency) &&
    (!f.tag || a.tags?.includes(f.tag)) &&
    (!f.region || (a.details?.['国家 / 地区'] || a.details?.['所属地区']) === f.region) &&
    (!f.period || periodText(a) === f.period) &&
    (!f.auto || String(a.autoRenew ?? 'unknown') === f.auto) &&
    (!f.reminder || String(a.remindersEnabled !== false) === f.reminder)
  );
}
const filterNames = {
  star: '仅星标',
  days: '天内到期',
  from: '起始',
  to: '截止',
  provider: '服务商',
  currency: '币种',
  tag: '标签',
  region: '地区',
  period: '周期',
  auto: '自动续费',
  reminder: '提醒',
};
function render() {
  if (page !== 'home' || !$('#stats')) return;
  const active = rows.filter((a) => !!a.archived === archive);
  const base = active.filter((a) => filtered(a) && (privacy || matchText(a, q, category(a.category).name)));
  const selected = base.filter((a) => !cat || a.category === cat);
  const counts = tally(selected);
  $('#stats').innerHTML = Object.entries(statusTitles)
    .map(
      ([k, t], i) =>
        `<button data-a="state" data-id="${k}" aria-pressed="${state === k}" class="metric ${
          ['blue', 'teal', 'orange', 'pink', 'red'][i]
        }"><span class="tile">${ico(
          ['Layers3', 'CircleCheck', 'Clock3', 'CalendarClock', 'CircleAlert'][i],
          24
        )}</span><span>${t}<strong>${counts[k]}</strong></span></button>`
    )
    .join('');
  const group = base.filter((a) => state === 'all' || assetStatus(a) === state);
  const matches = group.filter((a) => !cat || cat === a.category);
  const choices = cats.filter((c) => active.some((a) => a.category === c.id) || c.id === cat);
  const first = choices.slice(0, innerWidth < 700 ? 3 : innerWidth < 1020 ? 5 : 7);
  if (cat && !first.some((c) => c.id === cat) && choices.some((c) => c.id === cat))
    first[first.length - 1] = category(cat);
  const tab = (id, name, n) =>
    `<button data-a="cat" data-id="${esc(id)}" class="${cat === id ? 'active' : ''}">${esc(
      name
    )} <small>${n}</small></button>`;
  $('#categories').innerHTML =
    tab('', archive ? '已归档' : '全部', group.length) +
    first.map((c) => tab(c.id, c.name, group.filter((a) => a.category === c.id).length)).join('') +
    btn('moreCats', '更多', 'ChevronDown', 'reverse');
  $('#sortText').textContent = sorts[sort];
  $('#search button').hidden = !q;
  for (const k of ['grid', 'list'])
    $('#switch [data-a=' + k + ']').setAttribute('aria-pressed', mode === k);
  const chips = Object.entries(filter)
    .map(([k, v]) =>
      btn(
        'removeFilter',
        k === 'star'
          ? filterNames[k]
          : k === 'days'
          ? v + filterNames[k]
          : filterNames[k] +
            ' ' +
            (privacy ? '•••' : { true: '开启', false: '关闭', unknown: '不确定' }[v] || v),
        'X',
        'chip',
        k
      )
    )
    .join('');
  $('#chips').innerHTML =
    (archive ? btn('archiveView', '返回当前资产', 'ArrowRight', 'chip') : '') +
    chips +
    (chips || cat || q || state !== 'all'
      ? btn('reset', '重置筛选', '', 'link') + '<small>共 ' + matches.length + ' 项</small>'
      : '');
  const pages = Math.max(1, Math.ceil(matches.length / 24));
  num = Math.min(num, pages);
  const shown = matches
    .reverse()
    .sort(orderBy(sort))
    .slice((num - 1) * 24, num * 24);
  $('#results').innerHTML =
    (!shown.length
      ? `<div class="empty">${ico('Box', 34)}<h3>${
          active.length ? '没有符合条件的资产' : archive ? '暂无归档资产' : '暂无资产'
        }</h3>${
          active.length
            ? btn('reset', '重置筛选', '', 'link')
            : archive
            ? ''
            : btn('add', '添加资产', 'Plus', 'primary')
        }</div>`
      : mode === 'grid'
      ? '<div class="grid">' + shown.map(card).join('') + '</div>'
      : table(shown)) +
    (pages > 1
      ? `<div class="pager">${
          num > 1 ? btn('prev', '上一页', 'ChevronLeft', 'outline') : ''
        } ${num} / ${pages} ${num < pages ? btn('next', '下一页', 'ChevronRight', 'outline') : ''}</div>`
      : '');
}
function badge(a) {
  const d = days(a);
  const color =
    d < 0 ? 'late' : d <= 3 ? 'urgent' : d <= 7 ? 'amber' : assetStatus(a) === 'soon' ? 'blue' : 'teal';
  return `<span class="pill ${color}">${
    d < 0 ? '已过期 ' + -d + ' 天' : d === 0 ? '今日到期' : d === 1 ? '明天到期' : '剩余 ' + d + ' 天'
  }</span>`;
}
const visibleName = (a) => (privacy ? category(a.category).name + ' · ••••' : a.name);
const sub = (a) => (privacy ? '••••••••' : secondary(a));
function fee(a) {
  const p = periodText(a);
  return a.amount == null
    ? p || '—'
    : privacy
    ? '••••'
    : money(a) + (p ? ' / ' + p.replace(/^每\s*/, '') : '');
}
function tile(a) {
  const c = category(a.category);
  return `<span class="tile ${c.tone}">${ico(c.icon, 23)}</span>`;
}
const star = (a) =>
  btn(
    'star',
    '',
    'Star',
    'mini ' + (a.starred ? 'gold' : ''),
    a.id,
    a.starred ? '取消星标' : '星标置顶'
  );
function card(a) {
  const id = esc(a.id),
    c = category(a.category),
    s = sub(a);
  const second =
    a.amount != null ? '续费金额' : period(a) ? translate[a.category] || '续费周期' : '下次提醒';
  const next = a.archived ? '已归档' : a.remindersEnabled === false ? '已暂停' : nextReminder(a);
  return `<article class="card" data-id="${id}">
 <div class="row"><span class="kind ${c.tone}">${ico(c.icon, 17)}${esc(c.name)}</span>${
    a.remindersEnabled === false ? ico('BellOff', 15) : ''
  }<div class="grow"></div>${badge(a)}</div>
 <div class="row subject">${tile(a)}<div class="grow"><h2 title="${esc(visibleName(a))}">${esc(
    visibleName(a)
  )}</h2>
 <div class="row sub"><span>${esc(s)}</span>${
    s && !privacy ? btn('copy', '', 'Copy', 'mini', id, '复制信息') : ''
  }</div></div></div>
 <div class="numbers"><div><small>到期日期</small><b>${esc(
   a.expireDate
 )}</b></div><div><small>${second}</small><b>${esc(
    second === '下次提醒' ? next : fee(a)
  )}</b></div></div>
 <div class="row foot">${star(a)}${
    a.autoRenew ? '<small class="auto">自动续费</small>' : ''
  }<div class="grow"></div>${btn('detail', '查看详情', '', 'plain', id)}${
    archive
      ? btn('restore', '恢复', 'RotateCcw', 'link', id)
      : btn('renew', period(a) ? '一键续期' : '手动续期', 'RefreshCw', 'link', id)
  }${btn('more', '', 'Ellipsis', 'mini', id, '更多操作')}</div></article>`;
}
function table(list) {
  return `<div class="table"><div class="tr th"><span>资产名称</span><span>分类</span><span>号码 / IP / 账号</span><button data-a="dateSort">到期日期 ${ico(
    'ArrowUpDown',
    14
  )}</button><span>剩余时间</span><span>费用 / 周期</span><span>操作</span></div>${list
    .map(
      (a) =>
        `<div class="tr" data-id="${esc(a.id)}"><div class="row">${tile(
          a
        )}<button data-a="detail" data-id="${esc(a.id)}">${esc(
          visibleName(a)
        )}</button></div><span class="type">${esc(
          category(a.category).name
        )}</span><span class="info">${esc(sub(a) || '—')}</span><span class="when">${esc(
          a.expireDate
        )}</span>${badge(a)}<span class="fee">${esc(fee(a))}</span><div class="row ops">${star(a)}${btn(
          archive ? 'restore' : 'renew',
          archive ? '恢复' : '续期',
          '',
          'link',
          a.id
        )}${btn('more', '', 'Ellipsis', 'mini', a.id, '更多操作')}</div></div>`
    )
    .join('')}</div>`;
}

function input(label, name, value = '', type = 'text', extra = '') {
  return `<label>${esc(label)}<input name="${esc(name)}" type="${type}" value="${esc(
    value
  )}" ${extra}></label>`;
}
function select(label, name, options, value = '', extra = '') {
  return `<label>${esc(label)}<select name="${esc(name)}" ${extra}>${objOptions(
    options,
    value
  )}</select></label>`;
}
function check(label, name, on) {
  return `<label class="check"><input type="checkbox" name="${name}" ${on ? 'checked' : ''}>${esc(
    label
  )}</label>`;
}
const submit = (name, form = 'edit') =>
  btn('close', '取消', '', 'outline') + `<button form="${form}" class="primary">${esc(name)}</button>`;
const toMap = (list) => Object.fromEntries(list.filter(Boolean).map((x) => [x, x]));
function filters() {
  const pick = (k, values) => select(filterNames[k], k, { '': '全部', ...values }, filter[k] ?? '');
  const values = (fn) => toMap(rows.flatMap(fn));
  pop(
    '筛选资产',
    `<form id="filters" class="pair">
 ${pick('days', { 3: '3 天内', 7: '7 天内', 15: '15 天内', 30: '30 天内' })}
 ${pick('period', values(periodText))}
 ${input('到期日从', 'from', filter.from, 'date') + input('到期日到', 'to', filter.to, 'date')}
 ${pick('auto', { true: '已开启', false: '未开启', unknown: '不确定' })}
 ${pick('reminder', { true: '已开启', false: '已暂停' })}
 ${pick(
   'currency',
   values((a) => a.currency)
 )}
 ${
   privacy
     ? ''
     : pick(
         'region',
         values((a) => a.details?.['国家 / 地区'] || a.details?.['所属地区'])
       ) +
       pick(
         'provider',
         values((a) => a.provider)
       ) +
       pick(
         'tag',
         values((a) => a.tags || [])
       )
 }
 ${check('仅星标', 'star', filter.star)}</form>`,
    btn('reset', '重置筛选', '', 'link') + '<button form="filters" class="primary">应用筛选</button>'
  );
}
function kvInputs(k = '', v = '') {
  return `<div class="row custom">${input('字段名称', 'customKey', k)}${input(
    '内容',
    'customValue',
    v
  )}${btn('delField', '', 'X', 'mini', '', '移除字段')}</div>`;
}
const groups = (title, body) =>
  `<details><summary>${esc(title)}${ico(
    'ChevronDown',
    16
  )}</summary><div class="pair">${body}</div></details>`;
const periodKey = (a) => (period(a) ? period(a).unit + ':' + period(a).count : '');
function editForm(a = {}, duplicate = false) {
  const isEdit = a.id && !duplicate;
  const id = a.category || cat || cats.find((c) => !c.hidden).id,
    p = period(a),
    key = periodKey(a);
  const currency = a.currency || defaultCurrency;
  const options = Object.fromEntries(
    cats.filter((c) => !c.hidden || c.id === id).map((c) => [c.id, c.name])
  );
  pop(
    duplicate ? '复制资产' : isEdit ? '编辑资产' : '添加资产',
    `<form id="edit" data-id="${isEdit ? esc(a.id) : ''}">
 <div class="pair">
 ${select('资产分类 *', 'category', options, id, 'required')}
 ${input(
   '资产名称 *',
   'name',
   duplicate ? a.name + ' 副本' : a.name,
   'text',
   'required maxlength="100" placeholder="例如：香港服务器"'
 )}
 ${input('到期日期 *', 'expireDate', a.expireDate, 'date', 'required max="9999-12-31"')}
 ${select('续费周期', 'period', periods, Object.hasOwn(periods, key) ? key : 'custom')}
 </div>
 <div id="customPeriod" class="pair">${input(
   '周期长度',
   'count',
   p?.count || 1,
   'number',
   'min="1" max="9999"'
 )}${select('周期单位', 'unit', units, p?.unit || 'day')}</div>
 <div class="pair" id="special"></div>
 <div class="pair">${
   input('续费金额', 'amount', a.amount, 'number', 'min="0" step="any" placeholder="选填"') +
   input(
     '货币单位',
     'currency',
     currency,
     'text',
     'list="codes" pattern="[a-zA-Z]{3,10}" maxlength="10"'
   )
 }<datalist id="codes">${moneyCodes.map((k) => '<option>' + k + '</option>').join('')}</datalist></div>
 <div id="extra"></div>
 ${groups(
   '续费及管理信息',
   input('服务商', 'provider', a.provider) +
     select(
       '自动续费',
       'autoRenew',
       { '': '不确定', true: '已开启', false: '未开启' },
       a.autoRenew ?? ''
     ) +
     input('管理后台地址', 'managementUrl', a.managementUrl, 'url', 'placeholder="https://"') +
     input('续费地址', 'renewalUrl', a.renewalUrl, 'url', 'placeholder="https://"')
 )}
 ${groups(
   'Telegram 提醒设置',
   '<small class="wide">默认提前 15、7、3、1 天和到期当天提醒，过期后每 7 天一次。填写下方任一数字后，到期前按自定义间隔提醒。</small>' +
     check('启用提醒', 'remindersEnabled', a.remindersEnabled !== false) +
     input(
       '提前提醒（天）',
       'notifyAdvance',
       a.notifyAdvance,
       'number',
       'min="0" placeholder="默认 15"'
     ) +
     input(
       '提醒间隔（天）',
       'notifyInterval',
       a.notifyInterval,
       'number',
       'min="1" placeholder="默认 1"'
     ) +
     input('提醒次数上限', 'notifyCount', a.notifyCount, 'number', 'min="0" placeholder="不限"') +
     '<small class="wide">留空或填写 0 表示不限次数。次数上限仅适用于到期前的提醒。</small>'
 )}
 <label class="remark"><span id="remarkTitle">备注</span><textarea name="remark" rows="2" placeholder="选填">${esc(
   a.remark
 )}</textarea></label>
 ${groups(
   '标签及自定义字段',
   '<div class="wide">' +
     input('标签（用逗号或空格分隔）', 'tags', a.tags?.join(' ')) +
     '<div id="custom">' +
     Object.entries(a.customFields || {})
       .map(([k, v]) => kvInputs(k, v))
       .join('') +
     '</div>' +
     btn('addField', '添加自定义字段', 'Plus', 'link') +
     '</div>'
 )}
 </form>`,
    submit(isEdit ? '保存修改' : '保存'),
    'drawer'
  );
  const form = $('#edit'),
    f = form.elements;
  const toggle = () => {
    $('#customPeriod').hidden = f.period.value !== 'custom';
    f.count.disabled = f.period.value !== 'custom';
    f.count.required = !f.count.disabled;
  };
  f.period.onchange = toggle;
  toggle();
  const drafts = new Map();
  let previous;
  const changed = () => {
    if (previous)
      drafts.set(
        previous,
        Array.from(form.querySelectorAll('#special input,#extra input'), (el) => [el.name, el.value])
      );
    const c = f.category.value,
      sim = c === 'sim';
    f.name.placeholder =
      {
        sim: '例如：英国手机卡',
        vps: '例如：香港服务器',
        domain: '例如：example.com',
        website: '例如：个人博客',
      }[c] || '请输入资产名称';
    const more = Object.hasOwn(fields, c) ? fields[c] : [];
    const field = (k) =>
      input(
        k,
        'detail:' + k,
        a.details?.[k],
        k.endsWith('日期')
          ? 'date'
          : k === '卡片有效期'
          ? 'month'
          : k.endsWith('地址') && !k.includes('IP')
          ? 'url'
          : 'text',
        k === '卡号后四位' ? 'pattern="[0-9]{4}" maxlength="4" inputmode="numeric"' : ''
      );
    $('#special').innerHTML = sim
      ? input('手机号码（含国际区号）', 'number', a.number, 'tel') +
        input('已注册平台', 'platforms', a.platforms, 'text', 'placeholder="用逗号或空格分隔"')
      : more.slice(0, 2).map(field).join('');
    $('#extra').innerHTML =
      more.length > 2
        ? groups(
            '更多' + category(c).name + '信息',
            more
              .slice(sim ? 0 : 2)
              .map(field)
              .join('')
          )
        : '';
    previous = c;
    for (const [name, value] of drafts.get(c) || []) f.namedItem(name).value = value;
    $('#remarkTitle').textContent = sim ? '备注 / 保号要求' : '备注';
    f.period.parentNode.firstChild.textContent = translate[c] || '续费周期';
    f.expireDate.parentNode.firstChild.textContent =
      dateLabel({ category: c, autoRenew: f.autoRenew.value === 'true' }) + ' *';
    if (sim)
      f.number.oninput = () => {
        const number = f.number.value.replace(/[\s()-]/g, '');
        const flag = countryFlags
          .filter((v) => number.startsWith(v.prefix))
          .sort((a, b) => b.prefix.length - a.prefix.length)[0];
        if (flag?.iso.length === 1 && Intl.DisplayNames)
          f.namedItem('detail:国家 / 地区').value = new Intl.DisplayNames('zh', { type: 'region' }).of(
            flag.iso[0].toUpperCase()
          );
      };
  };
  changed();
  f.category.onchange = changed;
  f.autoRenew.onchange = () => {
    f.expireDate.parentNode.firstChild.textContent =
      dateLabel({ category: f.category.value, autoRenew: f.autoRenew.value === 'true' }) + ' *';
  };
  form.addEventListener(
    'invalid',
    (e) => {
      let section = e.target.closest('details');
      if (section) section.open = true;
    },
    true
  );
}
async function persist(data, id) {
  const res = await api('esims', id ? 'PUT' : 'POST', id ? { ...data, id } : data);
  if (id) rows = rows.map((a) => (a.id === id ? res.record : a));
  else rows.push(res.record);
  dismissDialog();
  render();
}
async function saveAsset(form, d) {
  const id = form.dataset.id;
  if (!d.name.trim()) throw Error('请填写资产名称');
  const [unit, n] = d.period === 'custom' ? [d.unit, d.count] : d.period.split(':');
  const fieldsMap = {};
  for (const [k, v] of Object.entries(d))
    if (k.startsWith('detail:') && v.trim()) fieldsMap[k.slice(7)] = v.trim();
  const custom = Object.create(null);
  for (const item of form.querySelectorAll('.custom')) {
    const [k, v] = [...item.querySelectorAll('input')].map((el) => el.value.trim());
    if (!k && !v) continue;
    if (!k || Object.hasOwn(custom, k)) throw Error('自定义字段名称不能为空或重复');
    custom[k] = v;
  }
  const currency = d.currency.trim().toUpperCase();
  if (d.amount !== '' && !currency) throw Error('请填写货币单位');
  const data = {
    category: d.category,
    name: d.name.trim(),
    expireDate: d.expireDate,
    number: d.number || '',
    platforms: d.platforms || '',
    cycle: unit === 'day' ? +n : 0,
    period: unit && unit !== 'day' ? { unit, count: +n } : null,
    details: fieldsMap,
    customFields: custom,
    replaceFields: true,
    provider: d.provider.trim(),
    currency: currency || null,
    amount: d.amount === '' ? null : Number(d.amount),
    autoRenew: d.autoRenew === '' ? null : d.autoRenew === 'true',
    managementUrl: d.managementUrl,
    renewalUrl: d.renewalUrl,
    remark: d.remark,
    tags: [...new Set(d.tags.split(/[\s,，、]+/).filter(Boolean))],
    remindersEnabled: !!d.remindersEnabled,
    notifyAdvance: d.notifyAdvance,
    notifyInterval: d.notifyInterval,
    notifyCount: d.notifyCount,
  };
  for (const url of [data.managementUrl, data.renewalUrl])
    if (url && !safeLink(url)) throw Error('请填写不带密码的 HTTP 或 HTTPS 地址');
  if (
    rows.some(
      (a) =>
        a.id !== id &&
        (a.name === data.name ||
          (data.number && a.number === data.number) ||
          ['IPv4 地址', '域名'].some((k) => fieldsMap[k] && fieldsMap[k] === a.details?.[k]))
    ) &&
    !confirm('已有相同名称、号码、IP 或域名的资产，仍要保存吗？')
  )
    return;
  if (!id) reset();
  await persist(data, id);
  notify(id ? '资产信息已更新' : demo ? '已加入本地预览' : '资产已添加');
}
function reset() {
  filter = {};
  state = 'all';
  q = cat = '';
  archive = false;
  num = 1;
  if ($('#query')) $('#query').value = '';
}
function safeLink(v) {
  try {
    const u = new URL(v);
    return ['https:', 'http:'].includes(u.protocol) && !u.username && !u.password;
  } catch {
    return false;
  }
}
function links(a) {
  return [
    ['管理后台', a.managementUrl],
    ['前往续费', a.renewalUrl],
  ]
    .map(([k, v]) =>
      safeLink(v) && !privacy
        ? `<a href="${esc(v)}" target="_blank" rel="noopener noreferrer">${ico(
            'ExternalLink',
            16
          )}${k}</a>`
        : ''
    )
    .join('');
}
function detail(a) {
  const group = (t, entries) => {
    const html = entries
      .filter(([, v]) => v !== undefined && v !== null && v !== '')
      .map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`)
      .join('');
    return html ? `<h3>${esc(t)}</h3><dl>${html}</dl>` : '';
  };
  pop(
    '资产详情',
    `<div class="row summary">${tile(a)}<h2 class="grow">${esc(visibleName(a))}</h2>${badge(a)}</div>` +
      group('基本信息', [
        ['资产分类', category(a.category).name],
        [dateLabel(a), a.expireDate],
        ['提醒状态', a.archived ? '已归档' : a.remindersEnabled === false ? '已暂停' : '已开启'],
        ['到期前提醒', ruleDescription(a)],
        ['下次提醒', nextReminder(a)],
      ]) +
      (privacy
        ? '<p>隐私模式已开启，敏感信息已隐藏。</p>'
        : group('详细信息', [
            ['服务商', a.provider],
            ['手机号码', a.number],
            ['已注册平台', a.platforms],
            ...Object.entries(a.details || {}),
          ]) +
          group('续费信息', [
            ['续费金额', money(a)],
            [translate[a.category] || '续费周期', periodText(a)],
            ['自动续费', a.autoRenew == null ? '' : a.autoRenew ? '已开启' : '未开启'],
          ]) +
          group('备注及其他', [
            ['标签', a.tags?.join('、')],
            ['备注', a.remark],
            ...Object.entries(a.customFields || {}),
          ]) +
          '<div class="row">' +
          links(a) +
          '</div>' +
          renewalHistory(a) +
          previewMessage(a)),
    (privacy ? '' : btn('edit', '编辑', 'Pencil', 'outline', a.id)) +
      (a.archived
        ? btn('restore', '恢复', '', 'primary', a.id)
        : btn('renew', period(a) ? '一键续期' : '手动续期', 'RefreshCw', 'primary', a.id)),
    'drawer'
  );
}
function ruleDescription(a) {
  if ([a.notifyAdvance, a.notifyInterval, a.notifyCount].every((v) => v == null || v === ''))
    return '提前 15、7、3、1 天';
  const n = a.notifyAdvance == null || a.notifyAdvance === '' ? 15 : Number(a.notifyAdvance);
  if (!n) return '仅到期当天及过期后';
  return (
    '提前 ' +
    n +
    ' 天，每 ' +
    (Number(a.notifyInterval) || 1) +
    ' 天一次' +
    (Number(a.notifyCount) ? '，最多 ' + a.notifyCount + ' 次' : '，次数不限')
  );
}
function previewMessage(a) {
  if (!demo || a.archived || a.remindersEnabled === false) return '';
  const text = reminderText(a, category(a.category).name, days(a));
  return (
    '<details class="record"><summary>Telegram 消息预览' +
    ico('ChevronDown', 16) +
    '</summary><small>按今天的剩余天数演示，不会发送。</small><pre>' +
    esc(text) +
    '</pre></details>'
  );
}
function renewalHistory(a) {
  if (!a.renewals?.length) return '<p>暂无续费历史</p>';
  return (
    '<details class="record"><summary>续费历史（' +
    a.renewals.length +
    '）' +
    ico('ChevronDown', 16) +
    '</summary>' +
    a.renewals
      .map(
        (r) =>
          '<div class="entry"><div class="row"><b class="grow">' +
          esc(r.date) +
          '</b>' +
          esc(r.amount == null ? '未填金额' : money(r)) +
          '</div><small>' +
          esc(r.previous) +
          ' → ' +
          esc(r.until) +
          '</small>' +
          (r.note ? '<div>' + esc(r.note) + '</div>' : '') +
          '</div>'
      )
      .join('') +
    '</details>'
  );
}
function suggestedDate(a, date) {
  if (!period(a) || !date) return '';
  return nextDate(a.category === 'sim' || date > a.expireDate ? date : a.expireDate, period(a));
}
function renewal(a) {
  if (privacy) return notify('请先关闭隐私模式');
  const today = dateAt(),
    sim = a.category === 'sim';
  const hint = !period(a)
    ? '请手动填写新到期日期。'
    : sim
    ? '按保号日期和保号周期计算，可修改。'
    : '从原到期日顺延，已过期则从续期日计算，可修改。';
  pop(
    sim ? '记录保号' : '记录续期',
    `<form id="renew" data-id="${esc(a.id)}" data-previous="${esc(a.expireDate)}">
    <div><h3>${esc(a.name)}</h3><small>原到期日期　${esc(a.expireDate)}</small></div>
    ${input(sim ? '保号日期' : '续期日期', 'date', today, 'date', 'required max="' + today + '"')}
    ${input('新到期日期', 'until', suggestedDate(a, today), 'date', 'required')}
    <small id="renewHint">${hint}</small>
    <div class="pair">${input(
      '实付金额',
      'amount',
      a.amount ?? '',
      'number',
      'min="0" step="any" placeholder="选填"'
    )}${input(
      '货币单位',
      'currency',
      a.currency || defaultCurrency,
      'text',
      'pattern="[a-zA-Z]{3,10}" maxlength="10"'
    )}</div>
    ${input('备注', 'note', '', 'text', 'maxlength="300" placeholder="选填"')}
    <small>仅保存记录，不会自动付款。未填金额不计入费用。</small></form>`,
    submit('确认保存', 'renew'),
    'compact'
  );
  const f = $('#renew').elements;
  const suggest = () => {
    if (!period(a)) return;
    const proposed = suggestedDate(a, f.date.value);
    const invalid = proposed <= a.expireDate;
    f.until.value = invalid ? '' : proposed;
    $('#renewHint').textContent = invalid
      ? '按当前周期计算无法延长有效期，请填写实际的新到期日期。'
      : hint;
  };
  f.date.onchange = suggest;
  suggest();
}
function settings() {
  root.innerHTML = `<div class="title row"><h1>系统设置</h1></div><div class="panel settings"><h2>显示偏好</h2><div>
 <h3>页面主题</h3>
 <div class="themeChoices" role="group" aria-label="页面主题">${themeChoices(true)}</div>
 </div>
 <div class="pair">
 ${select('默认货币', 'currency', toMap(moneyCodes), defaultCurrency)}
 <div class="motionPref" ${glassThemes.has(theme) ? '' : 'hidden'}>
 <button type="button" role="switch" data-a="motion" aria-checked="${motion}">动态背景<span></span></button>
 <small class="reducedNote">系统已开启减少动态效果，背景保持静止。</small>
 </div></div>
 <h2>数据备份</h2>
 <div class="row backupActions">${
   btn('backup', '导出加密备份', '', 'primary') +
   btn('restoreFile', '恢复备份', '', 'outline') +
   btn('excel', '导出 Excel', '', 'outline')
 }</div>
 <small>加密备份用于完整恢复。Excel 仅供查看，含资产清单和续费历史，不含账号库，文件未加密。</small>
 <details><summary>提醒设置 ${ico(
   'ChevronDown',
   16
 )}</summary><p>每天北京时间 10 点检查，默认提前 15、7、3、1 天、到期当天和过期后每 7 天提醒一次。可在编辑资产时单独调整。</p></details>
 <details id="categorySettings"><summary>资产分类 ${ico(
   'ChevronDown',
   16
 )}</summary><div class="rows">${cats
    .map(
      (c, i) =>
        `<div class="row">${tile({ category: c.id })}<span class="grow">${esc(c.name)} ${
          c.hidden ? '（已隐藏）' : ''
        }</span>${i ? btn('up', '', 'ArrowUp', 'round', c.id, '上移') : ''}${
          i < cats.length - 1 ? btn('down', '', 'ArrowDown', 'round', c.id, '下移') : ''
        }${
          btn('hideCat', '', c.hidden ? 'EyeOff' : 'Eye', 'round', c.id, c.hidden ? '显示' : '隐藏') +
          btn('editCat', '', 'Pencil', 'round', c.id, '修改分类') +
          (!glyphs[c.id] ? btn('deleteCat', '', 'Trash2', 'round', c.id, '删除分类') : '')
        }</div>`
    )
    .join('')}</div>${btn('editCat', '添加分类', 'Plus', 'outline')}</details></div>`;
  $('[name=currency]').onchange = (e) => {
    defaultCurrency = e.target.value;
    pref('currency', defaultCurrency);
    notify('默认货币已更新');
  };
}
function categoryForm(id) {
  const c = cats.find((c) => c.id === id);
  pop(
    c ? '修改分类' : '添加分类',
    `<form id="categoryForm" data-id="${esc(id)}">${input(
      '分类名称',
      'name',
      c?.name,
      'text',
      'required maxlength="16"'
    )}<p>分类图标</p><div class="iconPicker">${Object.values(glyphs)
      .map(
        (g) =>
          `<label><input type="radio" name="icon" value="${g}" ${
            g === (c?.icon || 'Box') ? 'checked' : ''
          }>${ico(g, 23)}</label>`
      )
      .join('')}</div></form>`,
    submit('保存', 'categoryForm'),
    'compact'
  );
}
async function saveCats(next) {
  if (!next.some((c) => !c.hidden)) throw Error('请保留至少一个可用分类');
  await api('categories', 'PUT', next);
  cats = next;
  dismissDialog();
  settings();
  $('#categorySettings').open = true;
}
let lockTimer;
function lockVault() {
  clearTimeout(lockTimer);
  vaultKey = null;
  accounts = [];
  if (page === 'vault') {
    dismissDialog();
    vault();
  }
}
function scheduleLock() {
  clearTimeout(lockTimer);
  if (vaultKey) lockTimer = setTimeout(lockVault, 5 * 60 * 1000);
}
for (const event of ['pointerdown', 'keydown', 'input', 'wheel'])
  document.addEventListener(event, scheduleLock);
addEventListener('pagehide', lockVault);
function vault() {
  root.innerHTML =
    `<div class="row title"><h1>加密账号库</h1>${
      vaultKey
        ? btn('lock', '锁定', 'Lock', 'outline') + btn('account', '添加账号', 'Plus', 'primary')
        : ''
    }</div>` +
    (vaultKey
      ? `<div class="panel"><small>5 分钟无操作或切换栏目后自动锁定。</small><input id="accountQuery" placeholder="搜索地区、账号或备注" aria-label="搜索账号"><div class="rows accountRows">${
          accounts
            .slice()
            .sort((a, b) => (a.region || '').localeCompare(b.region || '', 'zh-CN'))
            .map(
              (a) =>
                `<div class="row"><span class="grow">${
                  privacy
                    ? '••••'
                    : esc(a.region + ' · ' + a.account) + '<small>' + esc(a.remark) + '</small>'
                }</span>${
                  privacy
                    ? ''
                    : btn('copyAccount', '', 'Copy', 'round', a.id, '复制账号') +
                      (a.password ? btn('copyPassword', '复制密码', '', 'link', a.id) : '') +
                      btn('account', '', 'Pencil', 'round', a.id, '编辑') +
                      btn('askAccountDelete', '', 'Trash2', 'round', a.id, '删除')
                }</div>`
            )
            .join('') || '暂无账号'
        }</div></div>`
      : `<form id="unlock" class="panel small">${ico('LockKeyhole', 32)}<h2>解锁账号库</h2><p>${
          demo
            ? '仅供演示，请勿填写真实密码。首次使用可输入测试主密码。'
            : '密码在本机加密，账号、地区和备注未加密。请妥善保管主密码，遗忘后无法恢复。'
        }</p>${input(
          '主密码',
          'password',
          '',
          'password',
          'required autocomplete="off" placeholder="输入或设置主密码"'
        )}<button class="primary">解锁账号库</button></form>`);
  if (vaultKey)
    $('#accountQuery').oninput = (e) => {
      const q = e.target.value.trim().toLowerCase();
      for (const line of document.querySelectorAll('.accountRows .row'))
        line.hidden = !line.querySelector('span').textContent.toLowerCase().includes(q);
    };
}
async function accountEdit(a = {}) {
  const password = await decryptString(a.password, vaultKey);
  if (!vaultKey) return;
  pop(
    a.id ? '编辑账号' : '添加账号',
    `<form id="account" data-id="${esc(a.id)}">${
      input('地区', 'region', a.region, 'text', 'required') +
      input('账号', 'account', a.account, 'text', 'required') +
      input('密码', 'password', '', 'password', 'autocomplete="new-password"') +
      check('显示密码', 'show', false) +
      input('备注', 'remark', a.remark)
    }</form>`,
    submit('保存', 'account'),
    'compact'
  );
  $('#account [name=password]').value = password;
  $('#account [name=show]').onchange = (e) =>
    ($('#account [name=password]').type = e.target.checked ? 'text' : 'password');
}
async function readVault(key) {
  const data = await api('accounts');
  const sample = data.find((a) => a.password?.startsWith('AES-GCM:'));
  if (sample) await decryptString(sample.password, key);
  if (page !== 'vault' || !key) return;
  accounts = data;
  vaultKey = key;
  scheduleLock();
  dismissDialog();
  vault();
}
let otpTimer;
function login() {
  $('.brand').disabled = true;
  $('nav').innerHTML = '';
  $('.actions').innerHTML = '';
  root.innerHTML = `<form class="panel small" id="login"><h2>到期提醒助手</h2><p>请使用 Telegram 验证码登录。</p>${input(
    '验证码',
    'code',
    '',
    'text',
    'required maxlength="6" pattern="[0-9]{6}" inputmode="numeric" placeholder="输入6位验证码"'
  )}<button class="primary">登录</button>${btn(
    'otp',
    '获取验证码',
    'Send',
    'outline'
  )}<p>验证码 5 分钟内有效</p></form>`;
}
async function submitForm(form) {
  const id = form.dataset.id,
    d = Object.fromEntries(new FormData(form));
  switch (form.id) {
    case 'edit':
      return saveAsset(form, d);
    case 'renew':
      await persist(
        {
          renewal: {
            previous: form.dataset.previous,
            date: d.date,
            until: d.until,
            amount: d.amount === '' ? null : Number(d.amount),
            currency: d.currency.trim().toUpperCase(),
            note: d.note,
          },
        },
        id
      );
      notify('已更新到期日期并保存续费历史');
      break;
    case 'filters':
      if (d.from && d.to && d.from > d.to) throw Error('起始日期不能晚于截止日期');
      filter = Object.fromEntries(Object.entries(d).filter(([, v]) => v));
      num = 1;
      dismissDialog();
      render();
      break;
    case 'categoryForm': {
      const name = d.name.trim();
      if (!name || cats.some((c) => c.name === name && c.id !== id))
        throw Error('分类名称不能为空或重复');
      return saveCats(
        id
          ? cats.map((c) => (c.id === id ? { ...c, name, icon: d.icon } : c))
          : [...cats, { name, id: 'custom-' + crypto.randomUUID(), icon: d.icon, tone: 'blue' }]
      );
    }
    case 'login': {
      const r = await api('auth/verify', 'POST', d);
      clearInterval(otpTimer);
      localStorage.setItem('esim_auth_token', r.token);
      return start();
    }
    case 'backup':
      if (d.secret !== d.repeat) throw Error('两次输入的备份密码不一致');
      await saveBackup(d.secret, '到期提醒备份');
      dismissDialog();
      return;
    case 'restore':
      return importBackup(d.backupFile, d.secret);
    case 'unlock':
      if (privacy) throw Error('请先关闭隐私模式');
      return readVault(await deriveCryptoKey(d.password));
    case 'account':
      if (!d.account.trim() || !d.region.trim()) throw Error('请填写账号和地区');
      await api('accounts', id ? 'PUT' : 'POST', {
        id,
        account: d.account,
        region: d.region,
        remark: d.remark,
        password: await encryptString(d.password, vaultKey),
      });
      return readVault(vaultKey);
  }
}
async function copyText(text) {
  await navigator.clipboard.writeText(String(text));
  notify('已复制');
}
async function action(el) {
  const { a: k, id } = el.dataset,
    a = rows.find((x) => x.id === id),
    acc = accounts.find((x) => x.id === id);
  if (!session() && k !== 'otp') return;
  const next = cats.slice(),
    i = next.findIndex((x) => x.id === id);
  switch (k) {
    case 'bills':
      return cost(id);
    case 'backup':
      return backupForm(false);
    case 'restoreFile':
      return backupForm(true);
    case 'excel':
      if (privacy) throw Error('请先关闭隐私模式');
      return downloadFile(
        '资产与续费-' + dateAt() + '.xlsx',
        excelWorkbook(rows, new Map(cats.map((c) => [c.id, c.name])))
      );
    case 'home':
      reset();
      return navigate('home');
    case 'vault':
    case 'settings':
    case 'cost':
      return navigate(k);
    case 'logout':
      lockVault();
      try {
        await api('auth/logout', 'POST');
      } finally {
        localStorage.removeItem('esim_auth_token');
        location.reload();
      }
      return;
    case 'otp': {
      await api('auth/send', 'POST');
      notify('验证码已发送至 Telegram');
      el.disabled = true;
      const original = el.innerHTML;
      const until = Date.now() + 60000;
      const tick = () => {
        if (!el.isConnected) return clearInterval(otpTimer);
        const seconds = Math.ceil((until - Date.now()) / 1000);
        if (seconds > 0) el.textContent = seconds + ' 秒后可重发';
        else {
          clearInterval(otpTimer);
          el.disabled = false;
          el.innerHTML = original;
        }
      };
      otpTimer = setInterval(tick, 1000);
      tick();
      return;
    }
    case 'lock':
      return lockVault();
    case 'account':
      return accountEdit(acc);
    case 'copyAccount':
      return copyText(acc.account);
    case 'copyPassword':
      return copyText(await decryptString(acc.password, vaultKey));
    case 'askAccountDelete':
      return confirmBox('删除账号', '删除后无法恢复。', 'deleteAccount', id, '确认删除', true);
    case 'deleteAccount':
      await api('accounts', 'DELETE', { id });
      return readVault(vaultKey);
    case 'theme':
      return openMenu(el, themeChoices());
    case 'motion':
      motion = !motion;
      pref('motion', motion ? '1' : '0');
      applyTheme();
      $('[data-a=motion]').setAttribute('aria-checked', String(motion));
      return;
    case 'applyTheme':
      if (!Object.hasOwn(themeNames, id)) return;
      theme = id;
      pref('theme', theme);
      header();
      if (page === 'settings') {
        $('.themeChoices').innerHTML = themeChoices(true);
        $('.motionPref').hidden = !glassThemes.has(theme);
      }
      return;
    case 'privacy':
      privacy = !privacy;
      q = '';
      pref('private', privacy ? '1' : '0');
      header();
      if (page === 'home') {
        $('#query').disabled = privacy;
        $('#query').value = '';
        render();
      } else navigate(page);
      return notify(privacy ? '隐私模式已开启' : '隐私模式已关闭');
    case 'close':
      return dismissDialog();
    case 'filter':
      return filters();
    case 'reset':
      dismissDialog();
      reset();
      break;
    case 'removeFilter':
      delete filter[id];
      break;
    case 'clear':
      q = '';
      $('#query').value = '';
      $('#query').focus();
      break;
    case 'grid':
    case 'list':
      mode = k;
      pref('view', mode);
      return render();
    case 'state':
      state = state === id ? 'all' : id;
      break;
    case 'cat':
      cat = id;
      break;
    case 'moreCats':
      return openMenu(
        el,
        cats
          .filter((c) => !c.hidden || rows.some((a) => a.category === c.id))
          .map((c) => btn('cat', c.name, c.icon, cat === c.id ? 'link' : '', c.id))
          .join('') +
          '<hr>' +
          btn('archiveView', archive ? '返回当前资产' : '已归档', 'Archive') +
          btn('settings', '管理分类', 'Settings')
      );
    case 'sort':
      return openMenu(
        el,
        Object.entries(sorts)
          .map(([v, t]) => btn('setSort', t, sort === v ? 'Check' : '', '', v))
          .join('')
      );
    case 'setSort':
    case 'dateSort':
      sort = k === 'dateSort' ? (sort === 'near' ? 'far' : 'near') : id;
      pref('sort', sort);
      break;
    case 'archiveView': {
      let was = archive;
      reset();
      archive = !was;
      break;
    }
    case 'add':
      return editForm();
    case 'edit':
    case 'duplicate':
      if (privacy) return notify('请先关闭隐私模式');
      return editForm(a, k === 'duplicate');
    case 'addField':
      $('#custom').insertAdjacentHTML('beforeend', kvInputs());
      return;
    case 'delField':
      el.closest('.custom').remove();
      return;
    case 'star':
      return persist({ starred: !a.starred }, id);
    case 'detail':
      return detail(a);
    case 'copy':
      return copyText(secondary(a));
    case 'more':
      return openMenu(
        el,
        (privacy
          ? ''
          : btn('edit', '编辑资产信息', 'Pencil', '', id) +
            btn('duplicate', '复制资产', 'Copy', '', id) +
            links(a)) +
          (archive
            ? btn('restore', '恢复资产', 'RotateCcw', '', id)
            : btn('pause', a.remindersEnabled === false ? '恢复提醒' : '暂停提醒', 'BellOff', '', id) +
              btn('archive', '归档', 'Archive', '', id)) +
          '<hr>' +
          btn('askDelete', '删除资产', 'Trash2', 'redText', id)
      );
    case 'pause':
      return persist({ remindersEnabled: a.remindersEnabled === false }, id);
    case 'archive':
      return confirmBox(
        '归档资产',
        '归档后停止提醒，可在「更多 → 已归档」中恢复。',
        'archiveNow',
        id,
        '确认归档'
      );
    case 'archiveNow':
    case 'restore':
      await persist({ archived: k === 'archiveNow' }, id);
      notify(k === 'restore' ? '已恢复' : '已归档');
      return;
    case 'askDelete':
      return confirmBox(
        '删除资产',
        '确定删除「' + visibleName(a) + '」吗？续费历史也会一并删除，无法恢复。',
        'delete',
        id,
        '确认删除',
        true
      );
    case 'delete':
      await api('esims', 'DELETE', { id });
      rows = rows.filter((r) => r.id !== id);
      dismissDialog();
      render();
      notify('资产已删除');
      return;
    case 'renew':
      return renewal(a);
    case 'prev':
    case 'next':
      num += k === 'next' ? 1 : -1;
      render();
      scrollTo(0, 0);
      return;
    case 'editCat':
      return categoryForm(id);
    case 'up':
    case 'down': {
      const j = i + (k === 'up' ? -1 : 1);
      [next[i], next[j]] = [next[j], next[i]];
      return saveCats(next);
    }
    case 'hideCat':
      if (!next[i].hidden && rows.some((a) => a.category === id)) throw Error('请先转移该分类下的资产');
      next[i] = { ...next[i], hidden: !next[i].hidden };
      return saveCats(next);
    case 'deleteCat':
      if (rows.some((a) => a.category === id)) throw Error('请先转移该分类下的资产');
      return confirmBox('删除分类', '确认删除此自定义分类？', 'removeCat', id, '删除', true);
    case 'removeCat':
      return saveCats(next.filter((c) => c.id !== id));
  }
  num = 1;
  render();
}
async function run(fn) {
  if (pending) return;
  pending = true;
  try {
    await fn();
  } catch (e) {
    notify(e.message || '操作失败');
  } finally {
    pending = false;
  }
}
document.addEventListener('submit', (e) => {
  e.preventDefault();
  run(() => submitForm(e.target));
});
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-a]');
  if (!el || !['more', 'sort', 'theme', 'moreCats'].includes(el.dataset.a) || menu.anchor === el) {
    const toggle = !menu.hidden && menu.anchor === el;
    menu.hidden = true;
    menu.anchor = null;
    if (toggle) return;
  } else menu.anchor = el;
  if (el) return run(() => action(el));
  const item = e.target.closest('.card,.tr[data-id]');
  if (item) detail(rows.find((a) => a.id === item.dataset.id));
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !menu.hidden) {
    menu.hidden = true;
    e.preventDefault();
    return;
  }
  if (modal.open || !$('#query')) return;
  if (e.key === '/' && !/INPUT|TEXTAREA/.test(e.target.tagName)) {
    e.preventDefault();
    $('#query').focus();
  }
  if (e.key === 'Escape' && q) {
    q = '';
    $('#query').value = '';
    render();
  }
});
modal.addEventListener('cancel', () => {
  document.body.append($('#toast'));
  modal.replaceChildren();
});
addEventListener('scroll', () => (menu.hidden = true));
addEventListener('resize', () => {
  menu.hidden = true;
  if ($('#stats')) render();
});
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
  if (theme === 'auto') {
    if (session()) header();
    else applyTheme();
  }
});
async function start() {
  applyTheme();
  if (!session()) return login();
  try {
    const [assets, config] = await Promise.all([api('esims'), api('categories')]);
    rows = assets;
    cats = config || defaults;
    navigate('home');
  } catch (e) {
    root.innerHTML = '<div class="empty">加载失败，请刷新重试。</div>';
  }
}
start();
