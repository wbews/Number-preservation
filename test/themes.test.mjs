import test from 'node:test';
import assert from 'node:assert/strict';
import { boot } from './preview.mjs';
import { HTML_CONTENT } from '../worker/shell.js';

test('保留原主题及跟随系统，新增三款主题沿用浅色或深色基础配色', async () => {
  const { nodes, run, click } = await boot();
  const data = nodes.html.dataset;
  assert.equal(run('theme'), 'auto');
  for (const [id, palette] of Object.entries({
    classic: 'light', aurora: 'dark', mint: 'light', dark: 'dark', light: 'light', auto: 'light',
  })) {
    await click('applyTheme', id);
    assert.equal(data.theme, palette);
    assert.equal(data.skin, ['aurora', 'classic', 'mint'].includes(id) ? id : undefined);
    assert.equal((await run('currentBackup()')).prefs.theme, id);
  }
  await click('applyTheme', 'unknown');
  assert.equal(run('theme'), 'auto');
});

test('动态背景开关独立记忆，切换主题不改动资产或显示偏好', async () => {
  const { nodes, run, click } = await boot();
  const before = run('JSON.stringify(rows)');
  run('var saved = {}; localStorage.setItem = (key, val) => saved[key] = val');
  await click('settings');
  await click('applyTheme', 'mint');
  await click('motion');
  await click('applyTheme', 'aurora');
  assert.equal(nodes.html.dataset.motion, 'off');
  assert.equal(run("saved['rt2-preview-theme']"), 'aurora');
  assert.equal(run("saved['rt2-preview-motion']"), '0');
  assert.equal(run('JSON.stringify(rows)'), before);
  await click('motion');
  assert.equal(nodes.html.dataset.motion, 'on');
});

test('正式版登录页沿用上次选中的极光主题，未登录不显示管理菜单', async () => {
  const { run, nodes } = await boot(HTML_CONTENT);
  await run("localStorage.getItem = () => null; theme = 'aurora'; start()");
  assert.equal(nodes.html.dataset.skin, 'aurora');
  assert.match(nodes['#root'].innerHTML, /请使用 Telegram 验证码登录/);
  assert.equal(nodes.nav.innerHTML, '');
});
