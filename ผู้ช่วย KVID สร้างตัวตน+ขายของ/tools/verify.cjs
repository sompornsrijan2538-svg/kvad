'use strict';
const path=require('node:path');
const {read,check,picture,embedded,batch}=require('./io.cjs');
const sizes=[30,25,20,15,10,9,8,7,6,5,4,3,2,1];
const modes=['identity','sales'];
function shape(data){
  check(data?.kind==='kvid-preset'&&data.schemaVersion===1&&data.presetType==='multi'&&data.globals?.multiClip&&
    Array.isArray(data.stories)&&data.stories.length,'ตรวจโครงสร้าง Preset หลายคลิปของ Toolkit 3');
  const topics=new Set();
  for(const row of data.stories) {
    check(typeof row?.topic==='string'&&row.topic.trim()&&!/[\\/:*?"<>|\x00-\x1f]/.test(row.topic)&&
      typeof row.details==='string'&&row.details.trim(),'ตรวจชื่อคลิปและโครงสร้างบท');
    const key=row.topic.toLowerCase();
    check(!topics.has(key),'ชื่อคลิปซ้ำ '+row.topic);
    topics.add(key);
  }
}
// A root selector is never evidence that an individual story belongs to that mode.
function storyMode(row) {
  const stem=/^kt3_([is])_[a-f0-9]{12}_\d{3,}$/.exec(row.topic);
  const id=stem?(stem[1]==='s'?'sales':'identity'):null;
  const heading=/^(เป้าหมายขายของ|สร้างตัวตน) • /m.exec(row.details);
  const prompt=heading?(heading[1]==='สร้างตัวตน'?'identity':'sales'):null;
  check(!id||!prompt||id===prompt,'ชื่อคลิปขัดกับบท ตรวจไฟล์ต้นฉบับ '+row.topic);
  const mode=id||prompt||row.videoType;
  check(modes.includes(mode),'ไม่ทราบโหมดของ '+row.topic);
  return mode;
}
function totals(mode,sourceChecked=false) {
  return {mode,verified:true,sourceChecked,count:0,characterImages:0,productImages:0,showcases:0,descriptionOnly:0};
}
function plus(target,item) {
  check(target.mode===item.mode,'พบการรวมสองโหมดในไฟล์เดียว ใช้ repair');
  for(const key of ['count','characterImages','productImages','showcases','descriptionOnly']) target[key]+=item[key];
}
function inspectPreset(data,expected) {
  shape(data);
  const {videoType:mode,multiClip:m}=data.globals, rows=data.stories;
  check(modes.includes(mode)&&(!expected||mode===expected.mode),'โหมดหลักผิด ใช้ repair เพื่อแยกไฟล์');
  check(m.enabled===true&&m.clipCount===rows.length&&sizes.includes(rows.length)&&(!expected||expected.rows.length===rows.length),
    'จำนวนคลิปไม่ตรง หรือขนาดชุดไม่รองรับ ใช้ repair');
  const report=totals(mode,!!expected);
  const char=m.lockChar1Image==null?null:embedded(m.lockChar1Image,'ตัวละคร');
  check(typeof m.lockChars==='boolean'&&m.lockChars===Boolean(char)&&(!expected||expected.char===char),'รูปตัวละครไม่ตรงหรือไม่ได้ล็อก');
  if(m.lockChar2Enabled||m.lockChar2Image!=null) {
    check(m.lockChars&&m.lockChar2Enabled===true,'ตรวจการล็อกรูปตัวละครที่สอง');
    embedded(m.lockChar2Image,'ตัวละครที่สอง');
  }
  for(const [i,row] of rows.entries()){
    const label=row.topic, ref=expected?.rows[i];
    check(row.videoType===mode&&storyMode(row)===mode,'โหมดหลักกับคลิปไม่ตรง ใช้ repair '+label);
    check(row.id==='story_'+(i+1)&&(!expected||ref?.clip===label),'ลำดับคลิปไม่ตรง '+label);
    if(/^kt3_[is]_[a-f0-9]{12}_\d{3,}$/.test(label)) check(row.details.includes(label+'.mp4'),'ตรวจโครงสร้างบทและชื่อ MP4 '+label);
    if(mode==='sales'&&!ref?.product?.descriptionOnly)check(row.productImage,'ขาดรูปสินค้า '+label);
    const role=/รูปที่ ([12]) ที่แนบใน Meta AI คือรูปตัวละคร/.exec(row.details);
    check(!role||char&&role[1]===(row.productImage?'2':'1'),'ลำดับรูปตัวละครไม่ตรง '+label);
    if(char)report.characterImages++;
    report.count++;
    if(mode==='identity') {
      check(row.productImage==null&&row.productShowcaseEnabled===false&&!row.productAnalysis&&row.productAnalysisData==null&&
        !row.details.includes('ที่แนบใน Meta AI คือรูปสินค้า')&&!ref?.product,'พบสินค้าในคลิปสร้างตัวตน '+label);
      continue;
    }
    if(expected) {
      check(ref.product&&row.productAnalysisData?.productName===ref.product.name&&
        row.productAnalysisData?.appearance===ref.product.facts&&row.productAnalysis===ref.product.name+' — '+ref.product.facts,
        'ข้อมูลสินค้าต่อคลิปไม่ตรง '+label);
      if(ref.product.descriptionOnly) {
        check(row.productImage==null&&row.productShowcaseEnabled===false&&!row.details.includes('ที่แนบใน Meta AI คือรูปสินค้า'),
          'ตรวจการใช้คำบรรยายแทนรูป '+label);
        report.descriptionOnly++;
        continue;
      }
    }
    check(row.productShowcaseEnabled===true,'ปิดการแสดงสินค้า '+label);
    const photo=embedded(row.productImage,'สินค้า '+label);
    check(photo!==char,'แยกรูปคนและสินค้า '+label);
    check(!expected||ref.product.sha256===photo,'รูปสินค้าไม่ตรงต้นฉบับ '+label);
    report.productImages++;
    report.showcases++;
  }
  return report;
}
function localPath(dir,name) {
  check(typeof name==='string'&&name&&path.basename(name)===name&&!['.','..'].includes(name)&&!/[\\/:]/.test(name),'ตรวจชื่อไฟล์ในชุดงาน');
  return path.join(dir,name);
}
function references(dir,folder,job,pending=new Map(),restore=false){
  check(modes.includes(job.mode)&&job.batch[0]===job.mode[0]&&Array.isArray(job.clips)&&job.clips.length,'โหมดหลักหรือจำนวนไม่ตรงกับชุดงาน');
  const cast=job.cast, image=cast.image;
  check(image?/^people\/[a-f0-9]{12}\.(png|jpeg|webp)$/.test(image):cast.noImage===true,'ตรวจต้นฉบับรูปตัวละคร');
  const person=image?picture(pending.get(image)||path.join(dir,image)):null;
  const char=person?.sha256||null;
  check(!cast.sha256||cast.sha256===char,'รูปตัวละครต้นฉบับเปลี่ยน');
  const products=new Map();
  for(const p of job.products){
    check(job.mode==='sales'&&!products.has(p.id)&&job.clips.filter(c=>c.product===p.id).length===p.clips,'ตรวจรายการสินค้าประจำชุด');
    const descriptionOnly=job.salesType==='direct'&&p.descriptionOnly===true&&!p.photo;
    check(p.photo||descriptionOnly,'ขาดรูปสินค้าต้นฉบับ '+p.id);
    const photo=p.photo?picture(localPath(folder,p.photo)):null;
    const sha256=photo?.sha256||null;
    check(!p.sha256||p.sha256===sha256,'รูปสินค้าต้นฉบับเปลี่ยน '+p.id);
    products.set(p.id,{name:p.name,facts:p.facts,descriptionOnly,sha256,data:restore?photo?.data:undefined});
  }
  const rows=job.clips.map(({clip,filename,product},i)=>{
    check(clip==='kt3_'+job.batch+'_'+String(i+1).padStart(3,'0')&&filename===clip+'.mp4','ชื่อคลิปในชุดงานไม่ตรง');
    check(job.mode==='sales'?products.has(product):!product,'สินค้าไม่ตรงโหมด '+clip);
    return {clip,product:products.get(product)};
  });
  return {mode:job.mode,char,rows,person:restore&&person?{image:person.data,name:cast.name}:null};
}
function verifyParts(dir,folder,job,pending) {
  const expected=references(dir,folder,job,pending), report=totals(job.mode,true);
  for(const part of job.parts){
    const data=read(localPath(folder,part.file));
    const rows=expected.rows.slice(report.count,report.count+part.count);
    check(rows.length===part.count&&rows[0]?.clip===part.first&&rows.at(-1)?.clip===part.last,'ตรวจลำดับหรือจำนวนคลิปในไฟล์ '+part.file);
    plus(report,inspectPreset(data,{...expected,rows}));
  }
  check(report.count===job.clips.length,'จำนวนคลิปไม่ครบ');
  return report;
}
function verify(dir,key){
  return {batch:key,...verifyParts(dir,path.join(dir,key),batch(dir,key))};
}
module.exports={modes,sizes,shape,storyMode,totals,plus,inspectPreset,references,verifyParts,verify};
