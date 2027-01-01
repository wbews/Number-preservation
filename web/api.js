const demo = false;
const session = () => localStorage.getItem('esim_auth_token');
async function api(path, method = 'GET', body) {
  const res = await fetch('/api/' + path, {
    method,
    headers: { Authorization: session() || '', 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (res.status === 401 && !path.startsWith('auth/')) {
    localStorage.removeItem('esim_auth_token');
    location.reload();
    throw Error('登录已过期');
  }
  const data = await res.json();
  if (!res.ok || data?.success === false) throw Error(data?.message || '保存失败，请检查数据后重试');
  return data;
}
