import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import worker from '../worker/worker.js';
import {categories} from '../worker/assets.js';

const old = {id:'1712345',name:'旧手机卡',number:'+44123',platforms:'A B',cycle:180,
  notifyAdvance:'0',notifyCount:'',notifyInterval:'1',remark:'测试',expireDate:'2028-02-29',futureField:'keep'};
function fixture() {
  const db = new Map([['session_token_local','valid'],['esim_list',JSON.stringify([old])]]);
  const env = {ESIM_DB:{
    async get(k, opts) {
      const raw = db.get(k) ?? null;
      return opts?.type === 'json' ? JSON.parse(raw) : raw;
    },
    async put(k,v) { db.set(k,v); },
    async delete(k) { db.delete(k); }
  }};
  function call(method='GET',body,path='/api/esims',token='local') {
    return worker.fetch(new Request('https://test.invalid'+path,{
      method,headers:{Authorization:token},body:JSON.stringify(body)
    }),env);
  }
  return {db,env,call};
}

async function page(app=worker){
  const html=await (await app.fetch(new Request('https://test.invalid/'),{})).text();
  const nodes={};
  const ctx=vm.createContext({Uint8Array,ArrayBuffer,TextEncoder,TextDecoder,console,window:{crypto,atob,btoa},
    document:{querySelector:id=>nodes[id]??={addEventListener(){}},addEventListener(){}},addEventListener(){},matchMedia:()=>({addEventListener(){}})});
  vm.runInContext(html.split('<script>')[1].split('</script>')[0].replace(/start\(\);\s*$/, ''),ctx);
  return {ctx,html,nodes};
}

test('原有登录、会话及验证码一次性使用（内存 KV、模拟 Telegram）',async t=>{
  const {call,db}=fixture();
  for(const path of ['/api/esims','/api/accounts'])
    assert.equal((await call('GET',undefined,path,'invalid')).status,401);
  db.set('TG_BOT_TOKEN','mock');db.set('TG_CHAT_ID','mock');
  let code;
  t.mock.method(globalThis,'fetch',async(url,opts)=>{
    assert.equal(url,'https://api.telegram.org/botmock/sendMessage');
    code=JSON.parse(opts.body).text.match(/<code>(\d{6})<\/code>/)[1];
    return Response.json({ok:true});
  });
  assert.equal((await call('POST',{},'/api/auth/send')).status,200);
  assert.match(code,/^\d{6}$/);
  const {token}=await (await call('POST',{code},'/api/auth/verify')).json();
  assert.ok(token);
  assert.equal((await call('GET',undefined,'/api/esims',token)).status,200);
  assert.equal((await call('POST',{code},'/api/auth/verify')).status,400);
});

test('旧手机卡读取不写回，局部更新不丢平台、提醒或扩展字段',async()=>{
  const {db,call}=fixture();
  const before=new Map(db);
  assert.deepEqual(await (await call()).json(),[{...old,category:'sim'}]);
  assert.deepEqual(db,before);
  const patch={id:old.id,expireDate:'2029-01-02'};
  assert.equal((await call('PUT',patch)).status,200);
  const [{updatedAt,...saved}]=JSON.parse(db.get('esim_list'));
  assert.ok(updatedAt);assert.deepEqual(saved,{...old,...patch,category:'sim'});
});

test('兼容原版新增和删除，未填写周期也可保存',async()=>{
  const {call}=fixture();
  assert.equal((await call('POST',{name:'新卡',expireDate:'2027-12-31'})).status,200);
  const a=await (await call()).json();
  assert.equal(a[1].category,'sim');
  assert.equal((await call('DELETE',{id:a[1].id})).status,200);
  assert.equal((await (await call()).json()).length,1);
});

test('12 个分类及自定义分类，原币种和文字扩展字段可往返',async()=>{
  const {call,db}=fixture();
  assert.equal(Object.keys(categories).length,12);
  db.set('asset_categories', JSON.stringify([...Object.keys(categories),'custom-1'].map(id=>({id}))));
  for(const category of [...Object.keys(categories),'custom-1']){
    const asset={category,name:'项目 '+category,expireDate:'2028-03-01',period:{unit:'month',count:1},
      amount:0,currency:'CNY',autoRenew:false,renewalUrl:'https://example.com/pay',customFields:{用途:'示例'},details:{region:'香港'},tags:['测试'],starred:true};
    assert.equal((await call('POST',asset)).status,200);
    const {id,updatedAt,...rest}=JSON.parse(db.get('esim_list')).at(-1);
    assert.deepEqual(rest,asset);
    const patch={id,amount:9.99,currency:'USD',details:{provider:'示例服务商'}};
    assert.equal((await call('PUT',patch)).status,200);
    const {updatedAt:stamp,...after}=(await (await call()).json()).at(-1);
    assert.deepEqual(after,{...asset,...patch,details:{...asset.details,...patch.details}});
  }
  assert.deepEqual(JSON.parse(db.get('esim_list'))[0],old);
});

test('日期、金额、周期和扩展字段错误不会覆盖原记录',async()=>{
  const {call,db}=fixture();
  const before=new Map(db);
  for(const patch of [{name:' '},{expireDate:'2027-02-29'},{cycle:-1},{notifyInterval:0},
    {amount:5},{category:''},{managementUrl:'invalid'},{customFields:{x:[]}}, {period:{unit:'month',count:1}}]){
    assert.equal((await call('PUT',{id:old.id,...patch})).status,400);
  }
  assert.deepEqual(db,before);
});

test('前端脚本、五项状态与北京时间日期边界',async()=>{
  const {ctx,html,nodes}=await page();
  assert.match(html,/<title>到期提醒助手<\/title>/);
  for(const word of ['资产管理','加密账号库','保存修改','请使用 Telegram 验证码登录','获取验证码'])
    assert.ok(html.includes(word));
  vm.runInContext("Date.now=()=>Date.parse('2027-01-01T16:30:00Z')",ctx);
  const cards=['01','02','17','18'].map(d=>({...old,category:'sim',notifyAdvance:'15',expireDate:'2027-01-'+d}));
  assert.deepEqual({...ctx.tally(cards)},{all:4,safe:1,soon:1,today:1,late:1});
  assert.match(ctx.card(cards[0]),/旧手机卡/);
  assert.match(html,/暂无资产/);
});

test('原版账号密文经账号接口读取并在新前端解密',async()=>{
  const {ctx}=await page();
  const {call,db}=fixture();
  const key=await ctx.deriveCryptoKey('offline-test');
  const cipher="AES-GCM:2d4joY8g80stTAC6:7k0zAE5N7dGdboZ/oO5nH2oo7cpISwb0bU5srnuVEg==";
  const acc={id:'acc_1',region:'测试',account:'demo',password:cipher,remark:''};
  db.set('account_list',JSON.stringify([acc]));
  const [read]=await (await call('GET',undefined,'/api/accounts')).json();
  assert.deepEqual(read,acc);
  assert.equal(await ctx.decryptString(read.password,key),'模拟旧密码');
  assert.equal(db.get('account_list'),JSON.stringify([acc]));
});

test('原有定时任务可读取旧记录，通知仅发送到模拟接收器',async t=>{
  const {db,env}=fixture();
  db.set('esim_list',JSON.stringify([{...old,expireDate:new Date(Date.now()+8*3600000).toISOString().slice(0,10)}]));
  env.TG_BOT_TOKEN='mock';env.TG_CHAT_ID='offline';
  const sent=[];
  t.mock.method(globalThis,'fetch',async(_,opts)=>{sent.push(JSON.parse(opts.body));return Response.json({ok:true})});
  await worker.scheduled({},env,{});
  assert.equal(sent.length,1);
  assert.match(sent[0].text,/今日到期\n\n手机卡 · 旧手机卡/);
  db.set('esim_list',JSON.stringify([{...JSON.parse(db.get('esim_list'))[0],remindersEnabled:false}]));
  await worker.scheduled({},env,{});
  assert.equal(sent.length,1);
  db.set('esim_list',JSON.stringify([{...old,archived:true,expireDate:new Date(Date.now()+8*3600000).toISOString().slice(0,10)}]));
  await worker.scheduled({},env,{});
  assert.equal(sent.length,1);
  assert.equal(sent[0].chat_id,'offline');
});
