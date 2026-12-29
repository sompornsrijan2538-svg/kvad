'use strict';
const fs=require('node:fs'), path=require('node:path');
const {read,save,check,batch,random}=require('./io.cjs');
const {upgradeStory}=require('./upgrade.cjs');
const {verifyParts,references}=require('./verify.cjs');
const {checkedWrite}=require('./delivery.cjs');
const {inspect}=require('./duration.cjs');
const {sizes}=require('./preset.cjs');
function *walk(dir) {
  for(const ent of fs.readdirSync(dir,{withFileTypes:true})) {
    const p=path.resolve(dir,ent.name);
    if(ent.isDirectory()) yield* walk(p);
    if(ent.isFile()&&/\.mp4$/i.test(ent.name)) yield p;
  }
}
function exists(p){return fs.existsSync(p)&&fs.statSync(p).isFile()&&fs.statSync(p).size>0;}
function scan(dir,key,folders) {
  const job=batch(dir,key), file=path.join(dir,key,'returned.json');
  check(folders.length,'ระบุโฟลเดอร์ผลลัพธ์');
  const matches=new Map(job.clips.map(x=>[x.filename.toLowerCase(),new Set()]));
  const previous=fs.existsSync(file)?read(file):{ready:[]};
  const extras=new Set(),empty=new Set();
  function match(p) {
    const group=matches.get(path.basename(p).toLowerCase());
    if(!group) extras.add(p);
    else if(!exists(p)) empty.add(p);
    else group.add(fs.realpathSync(p));
  }
  for(const {path:p} of previous.ready) if(exists(p)) match(p);
  for(const folder of folders) for(const file of walk(folder)) match(file);
  const report={batch:key,expected:matches.size,ready:[],invalid:[],missing:[],duplicates:[],empty:[...empty],otherCount:extras.size};
  for(const c of job.clips) {
    const files=[...matches.get(c.filename.toLowerCase())];
    if(files.length===1) {
      const item={clip:c.clip,path:files[0],...inspect(files[0],c.beats.length)};
      if(item.reason) report.invalid.push({...item,filename:c.filename});
      else report.ready.push(item);
    }
    else if(!files.length) report.missing.push(c.filename);
    else report.duplicates.push({filename:c.filename,files});
  }
  save(file,report);
  return {batch:key,expected:report.expected,matched:report.ready.length,invalid:report.invalid,missing:report.missing,duplicates:report.duplicates,otherCount:extras.size,empty:report.empty,report:file};
}
function retry(dir,key) {
  const job=batch(dir,key), loc=path.join(dir,key), report=read(path.join(loc,'returned.json'));
  check(Array.isArray(report.invalid),'ให้ scan ด้วย Toolkit 3 รุ่นนี้ก่อนทำไฟล์ซ่อม');
  check(report.batch===key && !report.duplicates.length && (report.missing.length || report.invalid?.length),'ตรวจรายการไฟล์ขาดและไฟล์ซ้ำ');
  const missing=new Set([...report.missing,...(report.invalid||[]).map(x=>x.filename)]);
  verifyParts(dir,loc,job);
  const expected=references(dir,loc,job);
  const results=[], stamp=random();
  for(const part of job.parts) {
    const data=read(path.join(loc,part.file));
    let remaining=data.stories.filter(s=>missing.has(s.topic+'.mp4')).map(upgradeStory);
    while(remaining.length) {
      const n=sizes.find(x=>x<=remaining.length&&(x===1||remaining.length-x!==1));
      data.stories=remaining.splice(0,n).map((r,i)=>({...r,id:'story_'+(i+1)}));
      data.globals.multiClip.clipCount=n;
      data.name='KVID Gen5 retry '+key+' '+(results.length+1);
      const file=path.join(loc,'retry-'+stamp+'-'+(results.length+1)+'.json');
      const rows=data.stories.map(s=>expected.rows.find(r=>r.clip===s.topic));
      const verification=checkedWrite(file,data,{...expected,rows});
      results.push({file,count:n,verification});
    }
  }
  check(results.reduce((n,p)=>n+p.count,0)===missing.size,'ตรวจรายการที่ขาดอีกครั้ง');
  return results;
}
module.exports={scan,retry,exists};
