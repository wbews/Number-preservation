import { restoreBackup, validAccount } from './backup.js';
import {sendDue} from './send.js';
import {applyRenewal,beijingDay} from './reminders.js';
import { asAsset, updateAsset, validCategories, categories } from './assets.js';
import { HTML_CONTENT } from './shell.js';

async function activeCategory(db, id) {
  const list = await db.get('asset_categories', {type:'json'});
  return list == null ? Object.hasOwn(categories, id) :
    Array.isArray(list) && list.some(c => c.id === id && !c.hidden);
}

// 同一实例拒绝并发发送。不同实例之间由 KV 冷却键协调，无法保证原子性。
let sendingCode = false;

function loginCode() {
  const word = new Uint32Array(1);
  const bound = Math.floor(2 ** 32 / 900000) * 900000;
  do { crypto.getRandomValues(word); } while (word[0] >= bound);
  return String(100000 + word[0] % 900000);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) return handle(request, env);
    const origin = request.headers.get('Origin');
    const response = origin && origin !== url.origin
      ? Response.json({message:'请从本站操作'}, {status:403})
      : await handle(request, env);
    response.headers.set('Cache-Control', 'no-store');
    return response;
  },
  scheduled: sendDue,
};

async function handle(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (request.method === "OPTIONS") return new Response(null, {status:204});

    if (path === "/" || path === "/index.html") {
      return new Response(HTML_CONTENT, {
        headers: { "Content-Type": "text/html;charset=UTF-8" }
      });
    }

    if (path === "/api/auth/send" && request.method === "POST") {
      if (sendingCode) return Response.json({success:false,message:'验证码发送中，请稍候'}, {status:429});
      sendingCode = true;
      try {
        const db = env.ESIM_DB;
        if (await db.get('admin_auth_cooldown'))
          return Response.json({success:false,message:'请等 60 秒后再获取验证码'}, {status:429});
        if (Number(await db.get('admin_auth_attempts')) >= 5)
          return Response.json({success:false,message:'错误次数过多，请 5 分钟后再试'}, {status:429});
        const tgToken = env.TG_BOT_TOKEN || await db.get('TG_BOT_TOKEN');
        const tgChat = env.TG_CHAT_ID || await db.get('TG_CHAT_ID');
        if (!tgToken || !tgChat) throw Error();
        await db.put('admin_auth_cooldown', '1', {expirationTtl:60});
        const code = loginCode();

        const text = `🔐 <b>【到期提醒助手 · 登录验证】</b>\n\n有人正在尝试登录您的管理面板。\n\n您的动态登录验证码是：<code>${code}</code>\n\n<i>(该验证码 5 分钟内有效。如非本人操作，请忽略，系统已开启防爆破保护)</i>`;
        const tgUrl = `https://api.telegram.org/bot${tgToken}/sendMessage`;
        const tgRes = await fetch(tgUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ chat_id: tgChat, text: text, parse_mode: "HTML" })
        });

        if (!tgRes.ok || (await tgRes.json()).ok !== true) throw Error();
        await db.put('admin_auth_code', code, {expirationTtl:300});
        return Response.json({success:true});
      } catch {
        return Response.json({success:false,message:'验证码发送失败，请稍后重试'}, {status:502});
      } finally {
        sendingCode = false;
      }
    }

    if (path === "/api/auth/verify" && request.method === "POST") {
      try {
        const { code } = await request.json();
        const storedCode = await env.ESIM_DB.get("admin_auth_code");

        let attempts = parseInt(await env.ESIM_DB.get("admin_auth_attempts")) || 0;
        if (attempts >= 5) {
            await env.ESIM_DB.delete("admin_auth_code");
            return new Response(JSON.stringify({ success: false, message: "错误次数过多，为保障安全，验证码已作废，请 5 分钟后再试。" }), { status: 403 });
        }

        if (!storedCode) {
            return new Response(JSON.stringify({ success: false, message: "请先获取验证码或验证码已过期" }), { status: 400 });
        }

        if (typeof code === "string" && storedCode === code) {
          const token = crypto.randomUUID();
          await env.ESIM_DB.put("session_token_" + token, "valid", { expirationTtl: 2592000 });
          await env.ESIM_DB.delete("admin_auth_code");
          await env.ESIM_DB.delete("admin_auth_attempts");

          return new Response(JSON.stringify({ success: true, token: token }));
        } else {
          attempts++;
          await env.ESIM_DB.put("admin_auth_attempts", attempts.toString(), { expirationTtl: 300 });
          if (attempts >= 5) {
            await env.ESIM_DB.delete("admin_auth_code");
            return Response.json({success:false,message:'验证码已作废，请 5 分钟后再试'}, {status:403});
          }
          await new Promise(resolve => setTimeout(resolve, 1000));

          return new Response(JSON.stringify({ success: false, message: `验证码错误！剩余尝试次数: ${5 - attempts} 次` }), { status: 401 });
        }
      } catch (err) {
        return new Response(JSON.stringify({ success: false, message: "校验失败" }), { status: 500 });
      }
    }

    if (path === '/api/auth/logout' && request.method === 'POST') {
      const token = request.headers.get('Authorization');
      if (token) await env.ESIM_DB.delete('session_token_' + token);
      return Response.json({success:true});
    }

    // ================= eSIM 路由 =================
    if (path === '/api/restore') return restoreBackup(request,env.ESIM_DB);
    if (path === "/api/categories") {
      const token = request.headers.get('Authorization');
      if (!token || !(await env.ESIM_DB.get('session_token_' + token))) {
        return Response.json({error:'Unauthorized'}, {status:401});
      }
      if (request.method === 'GET') {
        return Response.json(await env.ESIM_DB.get('asset_categories',{type:'json'}));
      }
      if (request.method === 'PUT') {
        const list = await request.json().catch(()=>null);
        if (!validCategories(list)) return Response.json({message:'请检查分类名称及图标'}, {status:400});
        const stored = await env.ESIM_DB.get('esim_list',{type:'json'}) || [];
        if (stored.some(item=>!list.some(c=>c.id===asAsset(item).category && !c.hidden))) {
          return Response.json({message:'请先转移分类中的资产'}, {status:409});
        }
        await env.ESIM_DB.put('asset_categories', JSON.stringify(list));
        return Response.json({success:true});
      }
      return new Response(null,{status:405});
    }
    if (path === "/api/esims") {
      const reqToken = request.headers.get("Authorization");
      if (!reqToken) return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 });

      const isValidSession = await env.ESIM_DB.get("session_token_" + reqToken);
      if (!isValidSession) return new Response(JSON.stringify({ error: "Invalid Token" }), { status: 401 });

      let esims;
      try {
        esims = await env.ESIM_DB.get("esim_list", { type: "json" });
        if (esims == null) esims = [];
        if (!Array.isArray(esims)) return Response.json({error: "资产列表格式错误"}, {status: 500});
      } catch (err) {
        return new Response(JSON.stringify({ error: "KV 未绑定" }), { status: 500, headers: { "Content-Type": "application/json" } });
      }

      if (request.method === "GET") {
        return new Response(JSON.stringify(esims.map(asAsset)), { headers: { "Content-Type": "application/json" } });
      }

      if (request.method === "POST") {
        try {
          const newSim = updateAsset({ id: crypto.randomUUID() }, await request.json());
          if (!newSim) return new Response(JSON.stringify({ success: false, message: "参数错误" }), { status: 400 });
          if (!(await activeCategory(env.ESIM_DB, newSim.category)))
            return Response.json({success:false,message:'请选择有效的资产分类'}, {status:400});
          newSim.updatedAt = Date.now();
          esims.push(newSim);
          await env.ESIM_DB.put("esim_list", JSON.stringify(esims));
          return new Response(JSON.stringify({ success: true, record: newSim }));
        } catch (err) { return new Response(JSON.stringify({ success: false }), { status: 400 }); }
      }

      if (request.method === "PUT") {
        try {
          const changes = await request.json();
          const index = esims.findIndex(sim => sim.id === changes.id);
          if (index < 0) return Response.json({ success: false, message: "未找到记录" }, { status: 404 });
          let updated;
          if (Object.hasOwn(changes,'renewal')) {
            try {
              updated=applyRenewal(asAsset(esims[index]),changes.renewal||{},beijingDay(),crypto.randomUUID());
            } catch (error) {
              return Response.json({success:false,message:error.message},{status:400});
            }
          } else updated = updateAsset(esims[index], changes);
          if (!updated) return Response.json({ success: false, message: "参数错误" }, { status: 400 });
          if (!(await activeCategory(env.ESIM_DB, updated.category)))
            return Response.json({success:false,message:'请选择有效的资产分类'}, {status:400});
          updated.updatedAt = Date.now();
          esims[index] = updated;
          await env.ESIM_DB.put("esim_list", JSON.stringify(esims));
          return new Response(JSON.stringify({ success: true, record: updated }));
        } catch (err) { return new Response(JSON.stringify({ success: false }), { status: 400 }); }
      }

      if (request.method === "DELETE") {
        try {
          const { id } = await request.json();
          esims = esims.filter(sim => sim.id !== id);
          await env.ESIM_DB.put("esim_list", JSON.stringify(esims));
          return new Response(JSON.stringify({ success: true }));
        } catch (err) { return new Response(JSON.stringify({ success: false }), { status: 400 }); }
      }
    }

    // ================= 账号库 路由 =================
    if (path === "/api/accounts") {
      const reqToken = request.headers.get("Authorization");
      if (!reqToken) return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 });

      const isValidSession = await env.ESIM_DB.get("session_token_" + reqToken);
      if (!isValidSession) return new Response(JSON.stringify({ error: "Invalid Token" }), { status: 401 });

      let accounts;
      try {
        accounts = await env.ESIM_DB.get("account_list", { type: "json" });
        if (!accounts) accounts = [];
      } catch (err) {
        return new Response(JSON.stringify({ error: "KV 未绑定" }), { status: 500, headers: { "Content-Type": "application/json" } });
      }

      if (request.method === "GET") {
        return new Response(JSON.stringify(accounts), { headers: { "Content-Type": "application/json" } });
      }

      if (request.method === "POST") {
        try {
          const {region, account, password, remark} = await request.json();
          const newAcc = {region, account, password, remark};
          if (!validAccount(newAcc)) return Response.json({success:false,message:'请检查账号、地区和密码格式'}, {status:400});
          newAcc.id = 'acc_' + crypto.randomUUID();
          accounts.push(newAcc);
          await env.ESIM_DB.put("account_list", JSON.stringify(accounts));
          return new Response(JSON.stringify({ success: true }));
        } catch (err) { return new Response(JSON.stringify({ success: false }), { status: 400 }); }
      }

      if (request.method === "PUT") {
        try {
          const { id, region, account, password, remark } = await request.json();
          if (!validAccount({region,account,password,remark},true)) {
            return Response.json({success:false,message:'请检查账号、地区和密码格式'}, {status:400});
          }
          let found = false;
          accounts = accounts.map(acc => {
            if (acc.id === id) {
                found = true;
                if (region !== undefined) acc.region = region;
                if (account !== undefined) acc.account = account;
                if (password !== undefined) acc.password = password;
                if (remark !== undefined) acc.remark = remark;
                return acc;
            }
            return acc;
          });
          if (!found) return new Response(JSON.stringify({ success: false, message: "未找到记录" }), { status: 404 });
          await env.ESIM_DB.put("account_list", JSON.stringify(accounts));
          return new Response(JSON.stringify({ success: true }));
        } catch (err) { return new Response(JSON.stringify({ success: false }), { status: 400 }); }
      }

      if (request.method === "DELETE") {
        try {
          const { id } = await request.json();
          accounts = accounts.filter(acc => acc.id !== id);
          await env.ESIM_DB.put("account_list", JSON.stringify(accounts));
          return new Response(JSON.stringify({ success: true }));
        } catch (err) { return new Response(JSON.stringify({ success: false }), { status: 400 }); }
      }
    }

    return new Response("404 Not Found", { status: 404 });
}
