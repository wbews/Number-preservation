import { asAsset, validCategories, updateAsset } from './assets.js';
import { applyRenewal, beijingDay } from './reminders.js';

export function validPasswordField(value) {
  if (value === '' || value == null) return true;
  if (typeof value !== 'string' || !/^AES-GCM:[A-Za-z0-9+/]{16}:[A-Za-z0-9+/]+={0,2}$/.test(value))
    return false;
  try {
    return atob(value.split(':')[2]).length >= 16;
  } catch {
    return false;
  }
}
export function validAccount(a, partial = false) {
  const required = (v) => (partial && v === undefined) || (typeof v === 'string' && v.trim().length > 0);
  return (
    !!a &&
    required(a.account) &&
    required(a.region) &&
    (a.remark == null || typeof a.remark === 'string') &&
    validPasswordField(a.password)
  );
}
function uniqueIds(list) {
  return (
    Array.isArray(list) &&
    list.every((a) => a && typeof a.id === 'string' && a.id.trim()) &&
    new Set(list.map((a) => a.id)).size === list.length
  );
}
export function validateBackup(data) {
  if (
    data?.version !== 1 ||
    !validCategories(data.categories) ||
    !uniqueIds(data.assets) ||
    !uniqueIds(data.accounts)
  )
    throw Error('备份格式、分类或记录编号无效');
  const allowed = new Set(data.categories.filter((c) => !c.hidden).map((c) => c.id));
  for (const raw of data.assets) {
    const a = asAsset(raw);
    if (!allowed.has(a.category) || !updateAsset({}, a) || !uniqueIds(a.renewals ?? []))
      throw Error('请检查资产分类、金额、日期和续费历史');
    for (const r of a.renewals ?? []) {
      if (!updateAsset({}, { name: a.name, expireDate: r.previous })) throw Error('续费历史日期错误');
      applyRenewal({ expireDate: r.previous, category: a.category }, r, beijingDay(), r.id);
    }
  }
  for (const a of data.accounts) {
    if (!validAccount(a)) throw Error('账号格式无效或含旧版明文密码，请先在账号库编辑并保存');
  }
  return data;
}
export async function restoreBackup(request, db) {
  if (request.method !== 'PUT') return new Response(null, { status: 405 });
  const token = request.headers.get('Authorization');
  if (!token || !(await db.get('session_token_' + token)))
    return Response.json({ success: false }, { status: 401 });
  let data;
  try {
    data = validateBackup(await request.json());
  } catch (e) {
    return Response.json({ success: false, message: e.message }, { status: 400 });
  }
  const entries = [
    ['asset_categories', data.categories],
    ['esim_list', data.assets],
    ['account_list', data.accounts],
  ];
  const previous = await Promise.all(entries.map(([k]) => db.get(k)));
  const written = [];
  try {
    for (const [i, [key, value]] of entries.entries()) {
      const raw = JSON.stringify(value);
      if (previous[i] === raw) continue;
      await db.put(key, raw);
      written.push(i);
    }
    return Response.json({ success: true });
  } catch {
    const result = await Promise.allSettled(
      written.map((i) =>
        previous[i] == null ? db.delete(entries[i][0]) : db.put(entries[i][0], previous[i])
      )
    );
    return Response.json(
      {
        success: false,
        message: result.some((r) => r.status === 'rejected')
          ? '恢复中断，部分数据可能已变更。请使用恢复前备份核对。'
          : '恢复失败，请刷新核对原数据。',
      },
      { status: 500 }
    );
  }
}
