// 文件密码独立于账号库主密码。文件只在浏览器内加解密。
async function fileKey(password, salt) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, [
    'deriveKey',
  ]);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: 600000, hash: 'SHA-256' },
    key,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}
async function sealBackup(data, password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const payload = await encryptString(
    JSON.stringify(validateBackup(data)),
    await fileKey(password, salt)
  );
  return JSON.stringify({ format: 'renewal-backup-v1', salt: bufferToBase64(salt), payload });
}
async function openBackup(text, password) {
  let plain;
  try {
    const file = JSON.parse(text);
    if (file.format !== 'renewal-backup-v1' || !file.payload?.startsWith('AES-GCM:')) throw Error();
    const salt = base64ToBuffer(file.salt);
    if (salt.byteLength !== 16) throw Error();
    plain = JSON.parse(await decryptString(file.payload, await fileKey(password, salt)));
  } catch {
    throw Error('备份密码错误或文件损坏');
  }
  return validateBackup(plain);
}
function downloadFile(name, blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
function backupForm(restore) {
  if (privacy) throw Error('请先关闭隐私模式');
  pop(
    restore ? '恢复备份' : '导出加密备份',
    '<form id="' +
      (restore ? 'restore' : 'backup') +
      '">' +
      (restore
        ? '<label>选择本系统的加密 JSON 文件<input type="file" name="backupFile" accept=".json" required></label>'
        : '') +
      input(
        '备份密码',
        'secret',
        '',
        'password',
        'required minlength="8" autocomplete="new-password" placeholder="至少 8 位"'
      ) +
      (restore
        ? ''
        : input('确认备份密码', 'repeat', '', 'password', 'required autocomplete="new-password"')) +
      '<small>包含资产、续费历史、分类、账号库和显示偏好，不含 Telegram 密钥和登录信息。恢复后仍需原账号库主密码。</small>' +
      (demo ? '<small>离线演示，请勿使用真实数据。</small>' : '') +
      '</form>',
    submit(restore ? '检查备份' : '下载备份', restore ? 'restore' : 'backup'),
    'compact'
  );
}
async function currentBackup() {
  const [assets, categories, accounts] = await Promise.all([
    api('esims'),
    api('categories'),
    api('accounts'),
  ]);
  return {
    version: 1,
    assets,
    categories: categories || defaults,
    accounts,
    prefs: { theme, currency: defaultCurrency, view: mode, sort },
    created: new Date().toISOString(),
  };
}
async function saveBackup(password, label) {
  const data = await currentBackup();
  const text = await sealBackup(data, password);
  downloadFile(label + '-' + dateAt() + '.json', new Blob([text], { type: 'application/json' }));
}
async function importBackup(file, password) {
  if (!file?.size || file.size > 64 * 1024 * 1024) throw Error('请选择有效的备份文件（不超过 64 MB）');
  const data = await openBackup(await file.text(), password);
  const count = data.assets.reduce((n, a) => n + (a.renewals?.length || 0), 0);
  if (
    !confirm(
      '备份包含 ' +
        data.assets.length +
        ' 项资产、' +
        count +
        ' 条续费记录、' +
        data.accounts.length +
        ' 个账号。\n将覆盖当前数据，并用本次输入的备份密码下载恢复前副本。确认继续？'
    )
  )
    return;
  await saveBackup(password, '恢复前备份');
  await api('restore', 'PUT', {
    version: 1,
    assets: data.assets,
    categories: data.categories,
    accounts: data.accounts,
  });
  const p = data.prefs || {};
  if (Object.hasOwn(themeNames, p.theme)) theme = p.theme;
  if (moneyCodes.includes(p.currency)) defaultCurrency = p.currency;
  if (['grid', 'list'].includes(p.view)) mode = p.view;
  if (Object.hasOwn(sorts, p.sort)) sort = p.sort;
  for (const [k, v] of Object.entries({ theme, currency: defaultCurrency, view: mode, sort }))
    pref(k, v);
  rows = data.assets.map(asAsset);
  cats = data.categories;
  reset();
  navigate('home');
  notify('已恢复备份');
}
