import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {cacheName, cacheVersionToken, previewVersion} from './preview-version.mjs';

const sw=readFileSync(new URL('../preview-v101/sw.js', import.meta.url),'utf8');
const scope='https://example.test/Fitness/preview-v101/';
function mockWorker(cacheKeys = [], saved = {}) {
  const handlers={};
  const shell=new Response('<html>cached FitnessPilot preview</html>',{status:200,headers:{'content-type':'text/html'}});
  const matchCalls=[];
  const installs=[];
  const deleted=[];
  let skipped=0;
  const caches={
    match:async (request,options)=>{
      const url=String(typeof request==='string'?request:request.url);
      if (options?.cacheName) return saved[url.split('?')[0]];
      matchCalls.push(url);
      return url===scope+'index.html'?shell:undefined;
    },
    open:async name=>({addAll:async assets=>{installs.push({name,assets:Array.from(assets,a=>a.url),modes:Array.from(assets,a=>a.cache)});},put:async()=>{}}),
    keys:async()=>cacheKeys,
    delete:async name=>{deleted.push(name);}
  };
  const self={location:{origin:'https://example.test'},registration:{scope},
    addEventListener:(name,cb)=>{handlers[name]=cb;},skipWaiting:async()=>{skipped++;},clients:{claim:async()=>{}}};
  runInNewContext(sw,{self,caches,fetch:async()=>{throw Error('Offline');},Response,URL,Promise,Request:class{constructor(url,options){this.url=url;this.cache=options.cache;}}});
  return {handlers,matchCalls,shell,installs,deleted,skipped:()=>skipped};
}
function request(url,mode='navigate'){
  return {url,mode,method:'GET'};
}
function send(worker,req){
  let handled;
  worker.handlers.fetch({request:req,respondWith:p=>{handled=p;},waitUntil:()=>{}});
  return handled;
}
function waitForLifecycle(handler){
  let work;
  handler({waitUntil:pending=>{work=pending;}});
  assert.equal(typeof work?.then,'function');
  return work;
}
test('offline cache-busted preview navigation falls back to cached shell',async()=>{
  const w=mockWorker();
  const result=await send(w,request(scope+'?v=24'));
  assert.equal(result,w.shell);
  assert.ok(w.matchCalls.includes(scope+'index.html'));
});
test('offline nested preview navigation uses same cached shell',async()=>{
  const w=mockWorker();
  assert.equal(await send(w,request(scope+'history?v=24')),w.shell);
});
test('offline asset miss never masquerades as the app shell',async()=>{
  const w=mockWorker();
  const response=await send(w,request(scope+'missing.js','no-cors'));
  assert.equal(response.type,'error');
  assert.equal(w.matchCalls.includes(scope+'index.html'),false);
});
test('other-origin requests are not intercepted',()=>{
  const w=mockWorker();
  assert.equal(send(w,request('https://other.test/file')),undefined);
});
test('install caches recovery checks and activation only deletes obsolete preview caches',async()=>{
  const active=cacheName();
  const oldPreview='fitnesspilot-preview-v1-obsolete';
  const w=mockWorker([active,oldPreview,'fitnesspilot-web-v1','other-cache']);
  await waitForLifecycle(w.handlers.install);
  assert.equal(w.installs.length,1);
  assert.equal(w.installs[0].name,active);
  assert.match(w.installs[0].name,/^fitnesspilot-preview-v\d+-[a-z0-9-]+$/);
  assert.ok(w.installs[0].name.includes(cacheVersionToken(previewVersion())));
  assert.ok(w.installs[0].assets.includes('./recovery-check.js'));
  assert.ok(w.installs[0].modes.every(mode=>mode==='reload'),'an old browser copy must never enter a new version');
  assert.equal(w.skipped(),0,'a new version waits');
  w.handlers.message({data:'other'});
  assert.equal(w.skipped(),0);
  w.handlers.message({data:'activate'});
  assert.equal(w.skipped(),1);
  await waitForLifecycle(w.handlers.activate);
  assert.deepEqual(w.deleted,[oldPreview]);
});
test('app files open from the saved version without waiting for the network',async()=>{
  const app=new Response('app'),page=new Response('page');
  const w=mockWorker([],{[scope+'app.js']:app,[scope]:page});
  assert.equal(await send(w,request(scope+'app.js','cors')),app);
  assert.equal(await send(w,request(scope+'?v=24')),page);
});
