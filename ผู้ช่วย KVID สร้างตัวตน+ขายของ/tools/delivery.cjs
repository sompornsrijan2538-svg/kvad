'use strict';
const fs=require('node:fs'),path=require('node:path');
const {isDeepStrictEqual}=require('node:util');
const {check,read,save,random,batch}=require('./io.cjs');
const {modes,sizes,shape,storyMode,inspectPreset,totals,plus,references}=require('./verify.cjs');

const label=mode=>mode==='identity'?'สร้างตัวตน':'ขายของ';
const partName=(mode,count,part,only)=>label(mode)+'-'+count+'คลิป'+(only?'':'-'+String(part).padStart(2,'0'))+'.json';
function checkedWrite(file,data,expected){
  check(!fs.existsSync(file),'พบไฟล์ชื่อนี้แล้ว');
  save(file,data);
  try{
    const actual=read(file);
    check(isDeepStrictEqual(actual,data),'ข้อมูลหลังบันทึกไม่ตรงต้นฉบับ');
    return inspectPreset(actual,expected);
  } catch(e) {
    fs.unlinkSync(file);
    throw e;
  }
}
// Only final, distinct JSON parts. No profile, original images, draft or local path.
function archive(file,entries){
  const {zipSync,unzipSync}=require('../assets/media.cjs');
  const files=Object.create(null);
  for(const entry of entries){
    const key=path.basename(entry);
    check(key.endsWith('.json')&&!files[key],'ชื่อไฟล์ใน ZIP ซ้ำหรือผิดประเภท');
    files[key]=fs.readFileSync(entry);
  }
  fs.writeFileSync(file,zipSync(files,{level:6}),{flag:'wx'});
  const saved=unzipSync(fs.readFileSync(file));
  check(Object.keys(saved).length===entries.length&&Object.keys(files).every(k=>saved[k]&&files[k].equals(saved[k])),
    'ไฟล์ใน ZIP ไม่ตรงชุดที่ตรวจแล้ว');
}
function split(rows,m){
  const parts=[];
  for(let i=0;i<rows.length;){
    let size=Buffer.byteLength(m.lockChar1Image||'')+Buffer.byteLength(m.lockChar2Image||''),n=0;
    for(const row of rows.slice(i,i+30)){
      size+=Buffer.byteLength(JSON.stringify(row))+1024;
      if(n&&size>24*1024*1024)break;
      n++;
    }
    const count=sizes.find(x=>x<=n&&(x===1||rows.length-i-x!==1));
    parts.push(rows.slice(i,i+count));
    i+=count;
  }
  return parts;
}
// Restore only from the exact channel, batch and clip. Never guess a product
// from the position of a row in the merged file.
function sourceFor(dir,row,cache) {
  const key=/^kt3_([is]_[a-f0-9]{12})_\d{3,}$/.exec(row.topic)?.[1];
  check(key,'จับคู่ชื่อคลิปกับชุดงานเดิมไม่ได้ '+row.topic);
  if(!cache.has(key)){
    const job=batch(dir,key);
    cache.set(key,references(dir,path.join(dir,key),job,new Map(),true));
  }
  const expected=cache.get(key),ref=expected.rows.find(r=>r.clip===row.topic);
  check(ref&&expected.mode===storyMode(row),'ตรวจชุดงานกับโหมดคลิป '+row.topic);
  if(ref.product) {
    check(!ref.product.descriptionOnly&&ref.product.data,'ไม่มีรูปต้นฉบับสำหรับคลิปขาย '+row.topic);
    check(!row.productAnalysisData?.productName||row.productAnalysisData.productName===ref.product.name,
      'ชื่อสินค้าไม่ตรงชุดงานเดิม '+row.topic);
    row.productImage=ref.product.data;
    row.productAnalysis=ref.product.name+' — '+ref.product.facts;
    row.productAnalysisData={productName:ref.product.name,appearance:ref.product.facts};
  }
  return {ref,person:expected.person,char:expected.char};
}
function repair(input,wantZip=false,dir){
  const data=read(input);
  shape(data);
  const byMode={identity:[],sales:[]},cache=new Map(),refs=new Map();
  for(const original of data.stories) {
    const mode=storyMode(original);
    const row={...original,videoType:mode,productShowcaseEnabled:mode==='sales'};
    if(dir)refs.set(row.topic,sourceFor(dir,row,cache));
    check(mode!=='sales'||row.productImage,'ขาดรูปสินค้า '+row.topic+' ใช้แผนหรือภาพต้นฉบับก่อนส่ง');
    check(mode!=='identity'||row.productImage==null&&!row.productAnalysis&&row.productAnalysisData==null,'มีข้อมูลสินค้าขัดกับบท '+row.topic);
    byMode[mode].push(row);
  }
  const parent=path.dirname(path.resolve(input));
  const directory=path.join(parent,'preset-repaired-v1.2.1-'+random());
  const stage=fs.mkdtempSync(path.join(parent,'.repairing-'));
  try{
    const jobs=[],files=[];
    for(const mode of modes){
      const rows=byMode[mode];
      if(!rows.length)continue;
      const m={...data.globals.multiClip},source=refs.get(rows[0].topic);
      if(source){
        check(rows.every(r=>refs.get(r.topic).char===source.char),'มีตัวละครต่างกันในโหมดเดียว กรุณาแยกตามตัวละคร');
        m.lockChar1Image=source.person?.image||null;
        m.lockChar1Name=source.person?.name||'';
        m.lockChars=!!m.lockChar1Image;
      }
      check(!m.lockChars||m.lockChar1Image,'ขาดรูปตัวละคร ใช้รูปต้นฉบับก่อนส่ง');
      const groups=split(rows,m),parts=[],verification=totals(mode,!!source);
      for(const [i,group] of groups.entries()){
        const stories=group.map((r,j)=>({...r,id:'story_'+(j+1)}));
        const count=stories.length;
        const file=partName(mode,count,i+1,groups.length===1);
        const preset={...data,stories,name:file.slice(0,-5),createdAt:new Date().toISOString(),
          globals:{...data.globals,videoType:mode,multiClip:{...m,enabled:true,clipCount:count,lockChars:!!m.lockChar1Image}}};
        const target=path.join(stage,file);
        const expected=source?{mode,char:source.char,rows:group.map(r=>refs.get(r.topic).ref)}:undefined;
        plus(verification,checkedWrite(target,preset,expected));
        files.push(target);
        parts.push({file,count,first:stories[0].topic,last:stories.at(-1).topic});
      }
      jobs.push({mode,directory,count:rows.length,parts,verification});
    }
    check(jobs.reduce((n,j)=>n+j.verification.count,0)===data.stories.length,'ตรวจจำนวนคลิปหลังซ่อม');
    const result={directory,count:data.stories.length,jobs};
    if(wantZip){
      archive(path.join(stage,'presets.zip'),files);
      result.zip=path.join(directory,'presets.zip');
    }
    check(!fs.existsSync(directory),'ปลายทางซ้ำ');
    fs.renameSync(stage,directory);
    return result;
  }finally{
    if(fs.existsSync(stage))fs.rmSync(stage,{recursive:true,force:true});
  }
}
module.exports={label,partName,checkedWrite,archive,repair};
