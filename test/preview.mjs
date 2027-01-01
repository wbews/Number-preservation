import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
import { HTML_CONTENT } from '../worker/shell.js';

export const html = execFileSync(process.execPath, ['scripts/build.mjs', '-'], { encoding: 'utf8' });
export async function boot(source = html, width = 1280) {
  const nodes = {};
  function querySelector(k) {
    return (nodes[k] ??= {
      dataset: {},
      append() {},
      addEventListener() {},
      replaceChildren() {},
      close() {},
      showModal() {},
      setAttribute() {},
      querySelector,
    });
  }
  const context = vm.createContext({
    document: {
      documentElement: querySelector('html'),
      body: querySelector('body'),
      querySelector,
      addEventListener() {},
    },
    window: { crypto, atob, btoa },
    atob,
    btoa,
    Blob,
    TextDecoder,
    ArrayBuffer,
    Uint8Array,
    crypto,
    URL,
    TextEncoder,
    structuredClone,
    scrollTo() {},
    innerWidth: width,
    localStorage: { getItem: () => (source === html ? null : undefined), setItem() {} },
    matchMedia: () => ({ addEventListener() {} }),
    addEventListener() {},
    clearTimeout() {},
    setTimeout() {},
    fetch: async (path) => Response.json(path === '/api/categories' ? null : []),
  });
  const run = (s) => vm.runInContext(s, context);
  if (source !== html) context.localStorage.getItem = (k) => (k === 'esim_auth_token' ? 'local' : null);
  await run(source.split('<script>')[1].split('</script>')[0]);
  return {
    run,
    nodes,
    click: (a, id = '') => run('action({dataset:' + JSON.stringify({ a, id }) + '})'),
  };
}
