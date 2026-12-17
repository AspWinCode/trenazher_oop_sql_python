const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const compile = (s) => ts.transpileModule(s, {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}}).outputText;
function load(s, deps = {}, globals = {}) {
  const module = {exports: {}};
  vm.runInNewContext(compile(s), {exports: module.exports, module, require: (n) => {if (!(n in deps)) throw new Error(n); return deps[n];}, URLSearchParams, ...globals});
  return module.exports;
}
const recovery = load(fs.readFileSync('src/services/taskAccess.ts','utf8'));
const targets = [
  ['/course/3?task=408','/course/3?task=408'],
  ['/task/453','/task/453'],
  ['/course/3?task=408&utm_StudentId=fake&next=//other.example','/course/3?task=408'],
  ['/course/3?task=%2F%2Fother.example','/course/3'],
  ['/course/3?task=123abc','/course/3'],
  ['//other.example/course/3?task=408',null],
  ['https://other.example/course/3?task=408',null],
  ['/\\other.example/course/3',null],
  ['/%2Fother.example/course/3',null],
  ['/course/3/../../admin',null],
  ['/login?next=/course/3',null],
];
for (const [source,expected] of targets) assert.equal(recovery.safeTaskReturnPath(source),expected,source);
assert.equal(recovery.taskLoginHref('/course/3?task=408', 'session-ended'),'/login?next=%2Fcourse%2F3%3Ftask%3D408&reason=session-ended');
assert.equal(recovery.taskLoginHref('/admin/users', 'session-ended'),'/login');
assert.match(recovery.taskAccessMessage(401,false).text,/вход/i);
assert.match(recovery.taskAccessMessage(403,false).text,/нет доступа/i);
assert.match(recovery.taskAccessMessage(404,true).text,/гостев/i);
assert.equal(recovery.taskAccessMessage(404,false).text,'Задание недоступно.');
assert.doesNotMatch(recovery.taskAccessMessage(404,false).text,/удален|удалён|не опубликован|сессия/i);
assert.match(recovery.taskAccessMessage(404,false).next,/учебной платформе/i);
const src = fs.readFileSync('src/api/client.ts','utf8').replace('import.meta.env.VITE_API_URL','undefined');
async function exercise({refreshPresent,refreshWorks,code,shouldRedirect}) {
 const storage = new Map([['token','old-access'],['user','{}']]);
 if (refreshPresent) storage.set('refreshToken','old-refresh');
 const window={location:{href:'/course/3?task=408', pathname:'/course/3',search:'?task=408&utm_StudentId=synthetic'}};
 const localStorage={getItem:(k)=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v),removeItem:(k)=>storage.delete(k)};
 let responseCb, postCalls=0, retried;
 const api=(config)=>{retried=config;return Promise.resolve({status:200})};
 api.interceptors={request:{use:()=>{}},response:{use:(s,cb)=>{responseCb=cb}}};
 const axios={create:()=>api,post:async (url,body)=>{
  ++postCalls;
  assert.equal(url,'/api/auth/refresh'); assert.equal(body.refresh_token,'old-refresh');
  if(!refreshWorks) throw Error('expired refresh (synthetic)');
  return {data:{token:'new-access',refresh_token:'new-refresh'}};
 }};
 load(src, {axios:{default:axios}, '../services/taskAccess':recovery}, {localStorage,window});
 const error={response:{status:code},config:{headers:{},url:'/tasks/408'}};
 if(code===401&&refreshPresent&&refreshWorks) {
  const r=await responseCb(error);
  assert.equal(r.status,200); assert.equal(retried.headers.Authorization,'Bearer new-access');
  assert.equal(storage.get('token'),'new-access'); assert.equal(storage.get('refreshToken'),'new-refresh');
 } else {
  let rejected=false; try{await responseCb(error)}catch{rejected=true}
  assert.equal(rejected,true);
 }
 assert.equal(postCalls,(code===401&&refreshPresent)?1:0);
 if(shouldRedirect){
  const href=new URL(window.location.href,'https://sandbox.invalid');
  assert.equal(href.pathname,'/login'); assert.equal(href.searchParams.get('next'),'/course/3?task=408');assert.equal(href.searchParams.get('reason'),'session-ended'); assert(!href.search.includes('utm_StudentId'));assert.equal(storage.size,0);
 }else{
  assert.equal(window.location.href,'/course/3?task=408');
 }
}

function deferred() {
 let resolve, reject;
 const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});
 return {promise,resolve,reject};
}
const tick=async()=>{for(let i=0;i<8;i++) await Promise.resolve();};

async function verifyRefreshRaces() {
 const store=new Map([['token','old-access'],['user','{}'],['refreshToken','old-refresh']]);
 const localStorage={getItem:(k)=>store.get(k)||null,setItem:(k,v)=>store.set(k,v),removeItem:(k)=>store.delete(k)};
 const window={location:{href:'/task/453',pathname:'/task/453',search:''}};
 let cb,refreshCalls=0,attempted=[];
 const nextRefresh=deferred();
 const api=(config)=>{attempted.push(config);return Promise.resolve({status:200})};
 api.interceptors={request:{use:()=>{}},response:{use:(s,fn)=>{cb=fn;}}};
 const axios={create:()=>api,post:()=>{++refreshCalls;return nextRefresh.promise}};
 const err=()=>({response:{status:401},config:{headers:{Authorization:'Bearer old-access'},url:'/tasks/453'}});
 load(src,{axios:{default:axios},'../services/taskAccess':recovery},{localStorage,window});
 const a=cb(err()), b=cb(err());
 assert.equal(refreshCalls,1);
 nextRefresh.resolve({data:{token:'new-access',refresh_token:'new-refresh'}});
 await Promise.all([a,b]);
 assert.equal(attempted.length,2);
 assert(attempted.every(c=>c._retry && c.headers.Authorization==='Bearer new-access'));
 await assert.rejects(cb({response:{status:401},config:attempted[1]}));
 assert.equal(refreshCalls,1);
 assert.equal(window.location.href,'/login?next=%2Ftask%2F453&reason=session-ended');
 assert.equal(store.size,0);

 for(const successful of [true,false]){
  const storage=new Map([['token','before-logout'],['user','{}'],['refreshToken','active-before-logout']]);
  const localStorage={getItem:(k)=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v),removeItem:(k)=>storage.delete(k)};
  const window={location:{href:'/task/453',pathname:'/task/453',search:''}};
  const pending=deferred();
  const client=()=>Promise.resolve();
  let callback;
  client.interceptors={request:{use:()=>{}},response:{use:(ok,fn)=>{callback=fn;}}};
  load(src,{axios:{default:{create:()=>client,post:()=>pending.promise}},'../services/taskAccess':recovery},{localStorage,window});
  const action=callback(err());
  // Sidebar's existing explicit logout clears all tokens and navigates to naked /login.
  storage.clear();window.location.pathname='/login';window.location.href='/login';
  if(successful) pending.resolve({data:{token:'late-access',refresh_token:'late-refresh'}});
  else pending.reject(Error('late refresh failure'));
  await assert.rejects(action);
  assert.equal(window.location.href,'/login'); assert.equal(storage.size,0);
 }
}

async function verifyStaleTask() {
 const state=[], pending={layout:[],effects:[]};
 let i=0, currentUser=1;
 const equal=(a,b)=>a&&b&&a.length===b.length&&a.every((v,n)=>Object.is(v,b[n]));
 const schedule=(kind)=>(fn,deps)=>{
   const n=i++;const old=state[n];if(equal(old?.deps,deps))return;
   pending[kind].push(()=>{old?.cleanup?.();state[n]={deps,cleanup:fn()}});
 };
 const react={
  useState:init=>{const n=i++;if(!(n in state))state[n]=typeof init==='function'?init():init;return [state[n],v=>{state[n]=typeof v==='function'?v(state[n]):v;}]},
  useRef:initial=>{const n=i++;if(!(n in state))state[n]={current:initial};return state[n]},
  useMemo:(fn,deps)=>{const n=i++;if(!equal(state[n]?.deps,deps))state[n]={deps,value:fn()};return state[n].value;},
  useEffect:schedule('effects'),useLayoutEffect:schedule('layout'),
 };
 react.useCallback=(fn,deps)=>react.useMemo(()=>fn,deps);
 const requests={};
 const req=(key)=>{const d=deferred();(requests[key]??=[]).push(d);return d.promise;};
 const store={useAuthStore:(fn)=>fn({user:{id:currentUser,is_guest:false}})};
 const api={tasksApi:{get:tid=>req('t'+tid)},submissionsApi:{list:tid=>req('s'+tid)},progressApi:{getHints:tid=>req('h'+tid)}};
 const localStorage={getItem:()=>null,setItem:()=>{},removeItem:()=>{}};
 const mod=load(fs.readFileSync('src/features/task/hooks/useTaskData.ts','utf8'),{react,'../../../api':api,'../../../store/auth':store},{localStorage});
 const render=(id)=>{i=0;const out=mod.useTaskData(id);while(pending.layout.length)pending.layout.shift()();while(pending.effects.length)pending.effects.shift()();return out;};
 assert(render('408').loading);
 assert(render('453').loading);
 requests.t453[0].resolve({data:{id:453,task_type:'interactive'}});
 requests.s453[0].resolve({data:[{id:2}]});
 requests.h453[0].resolve({data:[{id:3}]});
 await tick();
 assert.equal(render('453').task.id,453);
 requests.t408[0].resolve({data:{id:408,task_type:'interactive'}});
 requests.s408[0].resolve({data:[{id:99}]});
 requests.h408[0].resolve({data:[{id:98}]});
 await tick();
 let v=render('453');
 assert.equal(v.task.id,453); assert.equal(v.history[0].id,2); assert.equal(v.hints[0].id,3);
 // The same deep link under a new account must not flash the old task or progress.
 currentUser=2;v=render('453');
 assert(v.loading);assert.equal(v.task,null);assert.equal(v.history.length,0); assert.equal(v.hints.length,0);
 requests.t453[1].reject({response:{status:403}});
 requests.s453[1].reject({response:{status:403}});
 requests.h453[1].reject({response:{status:403}});
 await tick();
 v=render('453');
 assert.equal(v.errorStatus,403);assert.equal(v.task,null);assert.equal(v.history.length,0);assert.equal(v.hints.length,0);
}

(async()=>{
 await exercise({refreshPresent:true,refreshWorks:true,code:401,shouldRedirect:false});
 await exercise({refreshPresent:false,refreshWorks:false,code:401,shouldRedirect:true});
 await exercise({refreshPresent:true,refreshWorks:false,code:401,shouldRedirect:true});
 await exercise({refreshPresent:true,refreshWorks:false,code:403,shouldRedirect:false});
 await exercise({refreshPresent:true,refreshWorks:false,code:404,shouldRedirect:false});
 await verifyRefreshRaces();
 await verifyStaleTask();
 console.log('PASS: refresh queue/one-retry limit and logout race; stale task/history/hints and account switch; 11 redirect allow-list cases; guest/401/403/404 messages; valid, missing, expired refresh and no auth-action on 403/404');
})().catch(err=>{console.error(err);process.exit(1)});
