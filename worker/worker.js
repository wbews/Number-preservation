import { asAsset, updateAsset, validCategories } from './assets.js';
import { HTML_CONTENT } from './shell.js';

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname;
    
    const corsHeaders = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
    };

    if (request.method === "OPTIONS") {
      return new Response(null, { headers: corsHeaders });
    }

    if (path === "/" || path === "/index.html") {
      return new Response(HTML_CONTENT, {
        headers: { "Content-Type": "text/html;charset=UTF-8" }
      });
    }

    let tgToken = env.TG_BOT_TOKEN;
    let tgChat = env.TG_CHAT_ID;
    
    try {
      if (!tgToken) tgToken = await env.ESIM_DB.get("TG_BOT_TOKEN");
      if (!tgChat) tgChat = await env.ESIM_DB.get("TG_CHAT_ID");
    } catch (e) {}

    if (path === "/api/auth/send" && request.method === "POST") {
      try {
        if (!tgToken || !tgChat) {
          let missingVars = [];
          if (!tgToken) missingVars.push("TG_BOT_TOKEN");
          if (!tgChat) missingVars.push("TG_CHAT_ID");
          return new Response(JSON.stringify({ 
              success: false, 
              message: `环境缺失：缺少 ${missingVars.join(' 和 ')}。请前往 Cloudflare 的 KV 数据库中手动添加这两个键值对即可彻底解决！` 
          }), { status: 500, headers: corsHeaders });
        }
        
        const code = Math.floor(100000 + Math.random() * 900000).toString();
        
        await env.ESIM_DB.put("admin_auth_code", code, { expirationTtl: 300 });
        await env.ESIM_DB.put("admin_auth_attempts", "0", { expirationTtl: 300 }); 

        const text = `🔐 <b>【到期提醒助手 · 登录验证】</b>\n\n有人正在尝试登录您的管理面板。\n\n您的动态登录验证码是：<code>${code}</code>\n\n<i>(该验证码 5 分钟内有效。如非本人操作，请忽略，系统已开启防爆破保护)</i>`;
        const tgUrl = `https://api.telegram.org/bot${tgToken}/sendMessage`;
        const tgRes = await fetch(tgUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ chat_id: tgChat, text: text, parse_mode: "HTML" })
        });

        if (tgRes.ok) {
          return new Response(JSON.stringify({ success: true }), { headers: corsHeaders });
        } else {
          return new Response(JSON.stringify({ success: false, message: "TG 消息发送失败，可能 Bot 被拉黑或未激活" }), { status: 500, headers: corsHeaders });
        }
      } catch (err) {
        return new Response(JSON.stringify({ success: false, message: err.message }), { status: 500, headers: corsHeaders });
      }
    }

    if (path === "/api/auth/verify" && request.method === "POST") {
      try {
        const { code } = await request.json();
        const storedCode = await env.ESIM_DB.get("admin_auth_code");
        
        let attempts = parseInt(await env.ESIM_DB.get("admin_auth_attempts")) || 0;
        if (attempts >= 5) {
            await env.ESIM_DB.delete("admin_auth_code"); 
            return new Response(JSON.stringify({ success: false, message: "错误次数过多，为保障安全，验证码已强制作废。请重新获取！" }), { status: 403, headers: corsHeaders });
        }

        if (!storedCode) {
            return new Response(JSON.stringify({ success: false, message: "请先获取验证码或验证码已过期" }), { status: 400, headers: corsHeaders });
        }
        
        if (code && storedCode === code.toString()) {
          const token = crypto.randomUUID();
          await env.ESIM_DB.put("session_token_" + token, "valid", { expirationTtl: 2592000 });
          await env.ESIM_DB.delete("admin_auth_code");
          await env.ESIM_DB.delete("admin_auth_attempts"); 
          
          return new Response(JSON.stringify({ success: true, token: token }), { headers: corsHeaders });
        } else {
          attempts++;
          await env.ESIM_DB.put("admin_auth_attempts", attempts.toString(), { expirationTtl: 300 });
          await new Promise(resolve => setTimeout(resolve, 1000)); 
          
          return new Response(JSON.stringify({ success: false, message: `验证码错误！剩余尝试次数: ${5 - attempts} 次` }), { status: 401, headers: corsHeaders });
        }
      } catch (err) {
        return new Response(JSON.stringify({ success: false, message: "校验失败" }), { status: 500, headers: corsHeaders });
      }
    }

    // ================= eSIM 路由 =================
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
      if (!reqToken) return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: corsHeaders });
      
      const isValidSession = await env.ESIM_DB.get("session_token_" + reqToken);
      if (!isValidSession) return new Response(JSON.stringify({ error: "Invalid Token" }), { status: 401, headers: corsHeaders });

      let esims;
      try {
        esims = await env.ESIM_DB.get("esim_list", { type: "json" });
        if (esims == null) esims = [];
        if (!Array.isArray(esims)) return Response.json({error: "资产列表格式错误"}, {status: 500, headers: corsHeaders});
      } catch (err) {
        return new Response(JSON.stringify({ error: "KV 未绑定" }), { status: 500, headers: { "Content-Type": "application/json", ...corsHeaders } });
      }

      if (request.method === "GET") {
        return new Response(JSON.stringify(esims.map(asAsset)), { headers: { "Content-Type": "application/json", ...corsHeaders } });
      }

      if (request.method === "POST") {
        try {
          const newSim = updateAsset({ id: crypto.randomUUID() }, await request.json());
          if (!newSim) return new Response(JSON.stringify({ success: false, message: "参数错误" }), { status: 400, headers: corsHeaders });
          newSim.updatedAt = Date.now();
          esims.push(newSim);
          await env.ESIM_DB.put("esim_list", JSON.stringify(esims)); 
          return new Response(JSON.stringify({ success: true, record: newSim }), { headers: corsHeaders });
        } catch (err) { return new Response(JSON.stringify({ success: false }), { status: 400, headers: corsHeaders }); }
      }

      if (request.method === "PUT") {
        try {
          const changes = await request.json();
          const index = esims.findIndex(sim => sim.id === changes.id);
          if (index < 0) return Response.json({ success: false, message: "未找到记录" }, { status: 404, headers: corsHeaders });
          const updated = updateAsset(esims[index], changes);
          if (!updated) return Response.json({ success: false, message: "参数错误" }, { status: 400, headers: corsHeaders });
          updated.updatedAt = Date.now();
          esims[index] = updated;
          await env.ESIM_DB.put("esim_list", JSON.stringify(esims)); 
          return new Response(JSON.stringify({ success: true, record: updated }), { headers: corsHeaders });
        } catch (err) { return new Response(JSON.stringify({ success: false }), { status: 400, headers: corsHeaders }); }
      }

      if (request.method === "DELETE") {
        try {
          const { id } = await request.json();
          esims = esims.filter(sim => sim.id !== id);
          await env.ESIM_DB.put("esim_list", JSON.stringify(esims)); 
          return new Response(JSON.stringify({ success: true }), { headers: corsHeaders });
        } catch (err) { return new Response(JSON.stringify({ success: false }), { status: 400, headers: corsHeaders }); }
      }
    }

    // ================= 账号库 路由 =================
    if (path === "/api/accounts") {
      const reqToken = request.headers.get("Authorization");
      if (!reqToken) return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: corsHeaders });
      
      const isValidSession = await env.ESIM_DB.get("session_token_" + reqToken);
      if (!isValidSession) return new Response(JSON.stringify({ error: "Invalid Token" }), { status: 401, headers: corsHeaders });

      let accounts;
      try {
        accounts = await env.ESIM_DB.get("account_list", { type: "json" });
        if (!accounts) accounts = []; 
      } catch (err) {
        return new Response(JSON.stringify({ error: "KV 未绑定" }), { status: 500, headers: { "Content-Type": "application/json", ...corsHeaders } });
      }

      if (request.method === "GET") {
        return new Response(JSON.stringify(accounts), { headers: { "Content-Type": "application/json", ...corsHeaders } });
      }

      if (request.method === "POST") {
        try {
          const newAcc = await request.json();
          if (!newAcc.region || !newAcc.account) return new Response(JSON.stringify({ success: false, message: "参数错误" }), { status: 400, headers: corsHeaders });
          newAcc.id = 'acc_' + Date.now().toString(); 
          accounts.push(newAcc);
          await env.ESIM_DB.put("account_list", JSON.stringify(accounts)); 
          return new Response(JSON.stringify({ success: true }), { headers: corsHeaders });
        } catch (err) { return new Response(JSON.stringify({ success: false }), { status: 400, headers: corsHeaders }); }
      }

      if (request.method === "PUT") {
        try {
          const { id, region, account, password, remark } = await request.json();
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
          if (!found) return new Response(JSON.stringify({ success: false, message: "未找到记录" }), { status: 404, headers: corsHeaders });
          await env.ESIM_DB.put("account_list", JSON.stringify(accounts)); 
          return new Response(JSON.stringify({ success: true }), { headers: corsHeaders });
        } catch (err) { return new Response(JSON.stringify({ success: false }), { status: 400, headers: corsHeaders }); }
      }

      if (request.method === "DELETE") {
        try {
          const { id } = await request.json();
          accounts = accounts.filter(acc => acc.id !== id);
          await env.ESIM_DB.put("account_list", JSON.stringify(accounts)); 
          return new Response(JSON.stringify({ success: true }), { headers: corsHeaders });
        } catch (err) { return new Response(JSON.stringify({ success: false }), { status: 400, headers: corsHeaders }); }
      }
    }

    return new Response("404 Not Found", { status: 404 });
  },

  async scheduled(event, env, ctx) {
    let tgToken = env.TG_BOT_TOKEN;
    let tgChat = env.TG_CHAT_ID;
    try {
      if (!tgToken) tgToken = await env.ESIM_DB.get("TG_BOT_TOKEN");
      if (!tgChat) tgChat = await env.ESIM_DB.get("TG_CHAT_ID");
    } catch (e) {}

    const esims = await env.ESIM_DB.get("esim_list", { type: "json" });
    if (!esims || esims.length === 0) return; 

    const today = new Date();
    const offset = 8; 
    const localToday = new Date(today.getTime() + offset * 3600 * 1000);
    localToday.setUTCHours(0, 0, 0, 0);

    let messages = [];

    esims.forEach(sim => {
      if (sim.archived || sim.remindersEnabled === false) return;
      const expDate = new Date(sim.expireDate);
      expDate.setUTCHours(0, 0, 0, 0); 
      
      const diffTime = expDate - localToday;
      const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
      
      const cycleText = sim.cycle ? `${sim.cycle}天` : '未设置';
      const remarkText = sim.remark ? `\n📝 备注: ${sim.remark}` : ''; 
      const platformsText = sim.platforms ? `\n🌐 平台: ${sim.platforms}` : ''; 

      // 动态解析自定义提醒规则，采用极其高效的数学推演判定算法（无需在数据库读写记录次数的脏状态）
      const advance = sim.notifyAdvance !== undefined && sim.notifyAdvance !== "" ? parseInt(sim.notifyAdvance) : 15;
      const interval = sim.notifyInterval !== undefined && sim.notifyInterval !== "" ? parseInt(sim.notifyInterval) : 1;
      const maxCount = sim.notifyCount !== undefined && sim.notifyCount !== "" ? parseInt(sim.notifyCount) : 0;

      if (diffDays <= advance && diffDays > 0) {
        const passedDays = advance - diffDays;
        
        // 当过去的天数正好是间隔的倍数时，触发当次校验
        if (passedDays % interval === 0) {
            let shouldNotify = false;
            let currentCount = Math.floor(passedDays / interval) + 1;
            
            // 校验是否超出了允许的最大提醒次数
            if (maxCount === 0 || currentCount <= maxCount) {
                shouldNotify = true;
            }

            if (shouldNotify) {
                let notifyProgress = maxCount > 0 ? ` (第 ${currentCount}/${maxCount} 次)` : '';
                messages.push(`⚠️ 【到期提醒助手 · 到期提醒】${notifyProgress}\n📌 资产名称: ${sim.name}\n${sim.number ? '📞 号码: ' + sim.number + '\n' : ''}🔄 周期: ${cycleText}\n📅 到期: ${sim.expireDate}${remarkText}${platformsText}\n⏳ 剩余: ${diffDays} 天！\n👉 请尽快处理续期！`);
            }
        }
      } else if (diffDays === 0) {
        messages.push(`🚨 【到期提醒助手 · 今日到期】\n📌 资产名称: ${sim.name} 今天到期！${remarkText}${platformsText}`);
      } else if (diffDays < 0 && Math.abs(diffDays) % 7 === 0) {
        messages.push(`❌ 【到期提醒助手 · 已过期】\n📌 资产名称: ${sim.name} 已过期 ${Math.abs(diffDays)} 天。${remarkText}${platformsText}`);
      }
    });

    if (messages.length > 0 && tgToken && tgChat) {
      const text = messages.join("\n\n---\n\n");
      const tgUrl = `https://api.telegram.org/bot${tgToken}/sendMessage`;
      await fetch(tgUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ 
          chat_id: tgChat, 
          text: text
        })
      });
    }
  }
};
