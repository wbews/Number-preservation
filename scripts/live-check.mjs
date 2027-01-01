import app from '../.local-stage/live.mjs';
import assert from 'node:assert/strict';
const sent=[],store=new Map();
global.fetch=async (url,options)=>{assert.equal(url,'https://api.telegram.org/botmock/sendMessage');sent.push(JSON.parse(options.body).text);return Response.json({ok:true})};
const bindings={STAGE_TELEGRAM:JSON.stringify({token:'mock',chat:'local'}),RENEWAL_TEST_DB:{get:async(k,o)=>o?.type==='json'?JSON.parse(store.get(k)??'null'):store.get(k),put:async(k,v)=>store.set(k,v),delete:async k=>store.delete(k)}};
let token='';
async function call(path,body){return app.fetch(new Request('https://stage.invalid/'+path,{method:body?'POST':'GET',headers:{Authorization:token},body:JSON.stringify(body)}),bindings,{})}
await assert.rejects(app.fetch(new Request('https://stage.invalid'),{...bindings,ESIM_DB:{}},{}));
const html=await(await call('')).text();new Function(html.split('<script>')[1].split('</script>')[0]);assert.ok(html.includes('独立测试环境'));
assert.equal((await call('api/auth/send',{})).status,200);
assert.equal((await call('api/auth/send',{})).status,429);
const code=sent[0].match(/<code>(\d{6})<\/code>/)[1];
token=(await(await call('api/auth/verify',{code})).json()).token;
assert.ok(token);
const asset={name:'Cron 验收 10728d4',category:'domain',expireDate:new Date(Date.now()+28800000+15*86400000).toISOString().slice(0,10),amount:9.99,currency:'USD'};
await call('api/esims',asset);
for(let i=0;i<2;i++)await app.scheduled({scheduledTime:Date.now(),cron:'* * * * *'},bindings);
assert.equal(sent.length,2);assert.match(sent[1],/独立测试 · 定时提醒.*还有 15 天/s);assert.ok(store.has('stage_cron_ok'));console.log('PASS',asset.expireDate);
