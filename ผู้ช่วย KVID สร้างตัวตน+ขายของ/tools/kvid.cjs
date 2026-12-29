#!/usr/bin/env node
'use strict';
const path=require('node:path');
const {check,read,save,channel,bindPage,getProfile,lock,batches}=require('./io.cjs');
const {catalog,build,distribute}=require('./preset.cjs');
const {upgrade}=require('./upgrade.cjs');
const {inspectPreset,verify}=require('./verify.cjs');
const {repair}=require('./delivery.cjs');
const {scan,retry}=require('./returns.cjs');
const {slots,prepare,queue}=require('./queue.cjs');
function main([cmd,key,a,b,...more]) {
  if(!cmd||cmd==='help') return [
    'catalog identity|sales [ค้นหา]','history channel [identity|sales]','profile channel','bind channel PAGE_URL',
    'verify channel batch [batch...]','inspect preset.json','repair preset.json [--zip] [--channel channel]',
    'allocate plan.json','validate plan.json','build plan.json','upgrade preset.json [filename.mp4]','scan channel batch folder...','retry channel batch',
    'slots channel times.json','check channel packet.json','prepare channel packet.json','status|due|wakeups|wait channel',
    'claim|claim-comment|cancel channel clip','posted|done|reschedule|reconcile channel clip value'];
  if(cmd==='catalog')return catalog(key,a);
  if(cmd==='allocate'){const p=read(key);return distribute(p.count,p.products);}
  if(cmd==='validate'||cmd==='build')return build(key,cmd==='validate');
  if(cmd==='upgrade'){check(!b,'ระบุทีละหนึ่งไฟล์วิดีโอ');return upgrade(key,a);}
  if(cmd==='inspect')return inspectPreset(read(key));
  if(cmd==='repair'){
    const flags=[a,b,...more].filter(Boolean),zip=flags.includes('--zip');
    if(zip)flags.splice(flags.indexOf('--zip'),1);
    check(!flags.length||flags.length===2&&flags[0]==='--channel','ใช้ repair preset.json [--zip] [--channel channel]');
    return repair(key,zip,flags.length?channel(flags[1]):undefined);
  }
  const dir=channel(key);
  if(cmd==='verify'){
    const keys=[a,b,...more].filter(Boolean);
    check(keys.length&&new Set(keys).size===keys.length,'ระบุรหัสงานแต่ละชุดครั้งเดียว');
    return lock(dir,()=>keys.map(k=>verify(dir,k)));
  }
  if(cmd==='wait') return waitUntilDue(dir);
  if(cmd==='profile') return {...getProfile(dir),jobs:batches(dir).map(j=>({batch:j.batch,createdAt:j.createdAt,mode:j.mode,
    count:j.clips.length,parts:j.parts.length,products:j.products.map(p=>p.name)}))};
  if(cmd==='history') return batches(dir).filter(j=>!a||a===j.mode)
    .flatMap(j=>j.clips.map(({clip,title,issue,opening,payoff,template,product})=>({clip,title,issue,opening,payoff,template,product})));
  return lock(dir,()=>{
    switch(cmd) {
      case 'bind':{
        const profile=getProfile(dir);check(a,'ระบุลิงก์เพจ');
        bindPage(profile,a);save(path.join(dir,'profile.json'),profile);return profile;
      }
      case 'scan':return scan(dir,a,[b,...more].filter(Boolean));
      case 'retry':return retry(dir,a);
      case 'slots':return slots(dir,read(a));
      case 'check':case 'prepare':return prepare(dir,read(a),cmd==='prepare');
      default:return queue(dir,cmd,a,b);
    }
  });
}
// Stay attached to a running agent when its host has no wake-up service.
// Read-only. Do not hold a lock over sleep, invoke another process or send a post.
async function waitUntilDue(dir) {
  for(;;) {
    const state=queue(dir,'wakeups');
    if(state.due.length||!state.future.length) return state;
    const remaining=Date.parse(state.future[0])-Date.now();
    await new Promise(done=>setTimeout(done,Math.min(60000,Math.max(1,remaining))));
  }
}
Promise.resolve().then(async()=>{
  const args=process.argv.slice(2);
  if(['build','validate','verify','inspect','repair','upgrade','retry'].includes(args[0]))await require('../assets/media.cjs').init();
  return main(args);
}).then(result=>{
  console.log(JSON.stringify(result,null,2));
}).catch(e=>{ console.error(e.message);process.exitCode=1; });
