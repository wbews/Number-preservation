import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
process.chdir(fileURLToPath(new URL('.',import.meta.url)));
function read(f){return fs.readFileSync('../worker/'+f+'.js','utf8').replace(/^import .*$/gm,'').replace(/^export (?!default)/gm,'')}
const core=['assets','reminders','backup','send','shell','worker'].map(read).join('\n')
.replace('export default {','const core={')
.replaceAll('到期提醒助手</button>','到期提醒助手 · 测试</button>')
.replace('请使用 Telegram 验证码登录。','独立测试环境 · 请使用 Telegram 测试验证码登录。')
.replace('<title>到期提醒助手</title>','<title>到期提醒助手 · 测试</title>')
.replace('【到期提醒助手 · 登录验证】','【独立测试 · 登录验证】')
.replace('有人正在尝试登录您的管理面板。','仅用于 renewal-stage-10728d4 测试站。')
.replace('chat_id: chat, text, link_preview_options','chat_id: chat, text: "【独立测试 · 定时提醒】\\n\\n"+text, link_preview_options');
const stage=`
function stageEnv(b){
 if(!b.RENEWAL_TEST_DB||b.ESIM_DB||!b.STAGE_TELEGRAM)throw Error('staging bindings required');
 const {token,chat}=JSON.parse(b.STAGE_TELEGRAM);
 if(!token||!chat)throw Error('missing test config');
 return {ESIM_DB:b.RENEWAL_TEST_DB,TG_BOT_TOKEN:token,TG_CHAT_ID:chat};
}
export default {
 async fetch(request,b,ctx){
 const env=stageEnv(b);
 const res=await core.fetch(request,env,ctx);
 res.headers.set('X-Stage-Build','phase8-local');
 return res;
 },
 async scheduled(event,b){
 const env=stageEnv(b);
 await core.scheduled(event,env);
 await env.ESIM_DB.put('stage_cron_ok',new Date(event.scheduledTime).toISOString()+' '+event.cron,{expirationTtl:3600});
 }
};`;
if(!core.includes('独立测试 · 定时提醒')||!core.includes('独立测试 · 登录验证')||core.includes('env.capture'))throw Error('bundle mismatch');
fs.mkdirSync('../.local-stage',{recursive:true});
fs.writeFileSync('../.local-stage/live.mjs',core+stage);
