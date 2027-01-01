const demo = true,
  session = () => true;
function samples() {
  const rows = [
    ['vps', 'DMIT 香港服务器', 0, 'DMIT', 9.99, 'USD', 'IPv4 地址', '192.0.2.128'],
    ['sim', '英国 giffgaff', -2, 'giffgaff', null, 'GBP'],
    ['domain', 'studio.example.com', 1, 'Cloudflare', 10.44, 'USD'],
    ['ai', 'ChatGPT Plus', 3, 'OpenAI', 20, 'USD', '登录账号', 'joy@example.com'],
    ['storage', 'iCloud+ 家庭共享', 7, 'Apple', 68, 'CNY', '套餐容量', '2 TB'],
    ['membership', 'YouTube Premium', 12, 'Google', 88, 'HKD', '登录账号', 'media@example.com'],
    ['website', '个人博客托管', 15, 'Cloudflare', 120, 'CNY', '网站地址', 'https://blog.example.org'],
    ['bank', '香港汇丰 Visa', 19, 'HSBC', null, 'HKD', '卡号后四位', '1234'],
    ['vps', '东京备用服务器', 28, 'Vultr', 6, 'USD', 'IPv4 地址', '203.0.113.81'],
    ['software', 'Microsoft 365', 35, 'Microsoft', 498, 'CNY', '授权账号', 'demo@example.com'],
    ['certificate', '博客 SSL 证书', 46, '示例签发机构', 0, 'CNY', '关联域名', 'blog.example.org'],
    ['network', '旅行网络套餐', 50, '网络服务商', 99, 'CNY', '套餐名称', '100 GB'],
    ['sim', '香港 3HK', 65, '3HK', null, 'HKD'],
    ['domain', 'notes.example.org', 91, 'NameSilo', 13, 'USD'],
    ['vps', '新加坡云主机', 100, 'Linode', 5, 'USD', 'IPv4 地址', '198.51.100.8'],
    ['ai', 'Claude Pro', 105, 'Anthropic', 20, 'USD', '登录账号', 'work@example.org'],
    ['other', '摄影工作室租约', 108, '', null, 'CNY'],
    ['sim', '美国 Tello', 120, 'Tello', null, 'USD'],
  ];
  return rows.map(([category, name, n, provider, amount, currency, k, v], i) => ({
    id: 'demo-' + i,
    category,
    name,
    provider,
    amount,
    currency,
    expireDate: dateAt(n),
    details: k ? { [k]: v } : {},
    period: ['domain', 'software', 'website', 'network'].includes(category)
      ? { unit: 'year', count: 1 }
      : ['ai', 'vps', 'storage', 'membership'].includes(category)
      ? { unit: 'month', count: 1 }
      : null,
    ...(category === 'sim'
      ? {
          number: ['+44 7700 900128', '+852 5550 0108', '+1 202 555 0119'][
            i === 1 ? 0 : i === 12 ? 1 : 2
          ],
          cycle: 180,
          platforms: 'Telegram, Google',
          remark: '完成保号后更新日期。',
        }
      : {}),
    renewals:
      i === 0
        ? [
            {
              id: 'sample',
              date: dateAt(-31),
              previous: dateAt(-30),
              until: dateAt(),
              amount: 9.99,
              currency: 'USD',
              note: '月付',
            },
          ]
        : [3, 4].includes(i)
        ? [
            {
              id: 'demo-paid-' + i,
              date: dateAt(),
              previous: dateAt(),
              until: dateAt(n),
              amount,
              currency,
              note: '示例续费',
            },
          ]
        : [],
    starred: i === 0,
    autoRenew: [3, 4].includes(i),
    tags: i === 0 ? ['主力'] : [],
    updatedAt: i,
  }));
}
const mock = { esims: samples(), accounts: [], categories: defaults };
async function api(path, method = 'GET', body) {
  if (path === 'restore' && method === 'PUT') {
    const data = structuredClone(validateBackup(body));
    mock.esims = data.assets;
    mock.categories = data.categories;
    mock.accounts = data.accounts;
    return { success: true };
  }
  if (!(path in mock)) throw Error('离线预览不会发送消息');
  if (method === 'GET') return structuredClone(mock[path]);
  if (path === 'categories') {
    mock.categories = structuredClone(body);
    return {};
  }
  const list = mock[path],
    idx = list.findIndex((a) => a.id === body.id);
  if (method === 'POST') {
    const record = { ...body, id: crypto.randomUUID(), updatedAt: Date.now() };
    list.push(record);
    return { record };
  }
  if (idx < 0) throw Error('记录未找到');
  if (method === 'DELETE') {
    list.splice(idx, 1);
    return {};
  }
  if (body.renewal) body = applyRenewal(list[idx], body.renewal, dateAt(), crypto.randomUUID());
  list[idx] = { ...list[idx], ...body, updatedAt: Date.now() };
  return { record: list[idx] };
}
