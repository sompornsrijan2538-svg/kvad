'use strict';
const fs=require('node:fs'), path=require('node:path');
const {read,save,check,text,number,id,address,channel,bindPage,getProfile,lock,batches,picture,random,hasUrl}=require('./io.cjs');
const {render}=require('./scenes.cjs');
const {prepareScript,checkout,defaultClose,inSceneOnly}=require('./speech.cjs');
const {templates,effectiveOptions}=require('../assets/toolkit1.cjs');
const {modes,sizes,verifyParts}=require('./verify.cjs');
const {partName,archive}=require('./delivery.cjs');
const defaults={scenes:3,delivery:'live',speed:'35–40',style:'realistic',hookText:true,hookColor:'yellow',profanity:false,anger:false};
const allowedOptions=[...Object.keys(defaults),'customStyle','outfit','format'];
const normalize=s=>s.toLowerCase().normalize('NFC').replace(/[\p{P}\p{Z}\p{S}\s]/gu,'');
const bare=(s,k)=>{ const v=text(s,k); check(!hasUrl(v),'ไม่ใส่ลิงก์ในบทหรือภาพ '+k); return v; };
function catalog(mode,query) {
  check(modes.includes(mode),'identity หรือ sales');
  const all=templates.filter(t=>t.modes.includes(mode));
  if(!query) return [...new Set(all.map(t=>t.category))];
  const q=normalize(query);
  return all.filter(t=>query==='*'||[t.id,t.category,t.title].some(x=>normalize(x).includes(q)))
    .map(t=>({id:t.id,title:t.title,category:t.category,format:t.format,scenes:t.scenes,delivery:t.defaultDelivery}));
}
function options(p,profile) {
  const inherit=p.reuseSettings===true;
  if(inherit) check(profile.modes[p.mode],'ยังไม่เคยตั้งค่าโหมดนี้');
  const input=p.options||{};
  check(Object.keys(input).every(k=>allowedOptions.includes(k)),'ตรวจชื่อฟิลด์ options');
  const o={...defaults,...(inherit?profile.modes[p.mode].options:{}),...input};
  number(o.scenes,'scenes');
  check(o.scenes<=999,'เกินขนาด Toolkit 1');
  check(['live','story'].includes(o.delivery),'เลือก live หรือ story');
  check(['yellow','white','red'].includes(o.hookColor),'สีพาดหัวไม่ถูกต้อง');
  if(o.format) check(['spoken','asmr','song','eating','dialogue'].includes(o.format),'format ไม่ถูกต้อง');
  if(typeof o.speed==='string') o.speed=o.speed.replace('-','–');
  check(['15–20','20–25','25–30','30–35','35–40'].includes(o.speed),'speed ไม่ถูกต้อง');
  for(const k of ['profanity','anger','hookText']) check(typeof o[k]==='boolean',k+' ต้องเป็น true/false');
  check(['realistic','pixar','custom'].includes(o.style),'ตรวจ style');
  if(o.style==='custom') bare(o.customStyle,'customStyle');
  if(o.outfit) bare(o.outfit,'outfit');
  return o;
}
function distribute(count,products) {
  number(count,'จำนวนคลิป');
  check(Array.isArray(products)&&products.length>0 && count>=products.length,'ให้ทุกสินค้าได้อย่างน้อย 1 คลิป หรือแก้จำนวน');
  const free=products.filter(p=>p.clips==null);
  const left=count-products.reduce((sum,p)=>sum+(p.clips==null?0:number(p.clips,'clips')),0);
  check(free.length?left>=free.length:left===0,'จำนวนคลิปที่ระบุรายสินค้าขัดกับยอดรวม');
  let i=0;
  return products.map(p=>({id:id(p.id,'product'),clips:p.clips??(Math.floor(left/free.length)+(i++<left%free.length?1:0))}));
}
function selectProducts(p,sourceDir) {
  if(p.mode==='identity') {
    check(!p.products?.length&&!p.selection&&!p.salesType&&!p.cta&&!p.offer&&!p.audience,'สร้างตัวตนต้องไม่มีข้อมูลขาย');
    return [];
  }
  check(['direct','affiliate'].includes(p.salesType),'ระบุ salesType เป็น direct หรือ affiliate');
  const {selection:s,products}=p;
  check(s&&['auto','some','exact'].includes(s.type),'เลือก auto, some หรือ exact');
  check(Array.isArray(products)&&products.length===number(s.count,'selection.count'),'จำนวนสินค้าไม่ตรง');
  const locked=s.locked||[];
  check(Array.isArray(locked)&&new Set(locked.map(x=>x.id)).size===locked.length,'ตรวจรายการล็อก');
  check(s.type!=='exact'||locked.length===products.length,'exact ต้องใช้เฉพาะรายการที่ระบุ');
  check(s.type!=='auto'||locked.length===0,'สินค้าล็อกใช้ some หรือ exact');
  for(const item of locked) {
    const prod=products.find(x=>x.id===item.id);
    check(prod && (item.source||item.name) && ['source','name','variant','photo','clips'].every(k=>item[k]==null||prod[k]===item[k]),'รายการที่ล็อกเปลี่ยนหรือหาย '+item.id);
  }
  const quotas=distribute(p.count,products), seen=new Set(), sources=new Set();
  return products.map((item,i)=>{
    const key=id(item.id,'product.id');
    check(!seen.has(key),'รหัสสินค้าซ้ำ '+key);seen.add(key);
    const affiliate=p.salesType==='affiliate';
    const source=affiliate?address(item.source,'shop'):undefined;
    if(source){
      const tag=source+' '+normalize(item.variant||'');
      check(!sources.has(tag),'สินค้ารุ่นเดียวกันซ้ำ'); sources.add(tag);
    }
    check(item.photo||(!affiliate&&item.descriptionOnly===true),'ต้องมีรูปสินค้า หรือผู้ขายตรงตกลงใช้คำบรรยาย');
    const image=item.photo?picture(path.resolve(sourceDir,text(item.photo))):null;
    const look=item.look==null?undefined:bare(item.look,'look');
    if(look)check(look.length<=100&&!/[\r\n«»“”]/.test(look)&&[item.name,item.facts,item.variant].some(s=>
      typeof s==='string'&&s.includes(look)),'คัด look จากข้อมูลสินค้าจริง ความยาวไม่เกิน 100 ตัวอักษร');
    const handling=item.handling==null?undefined:bare(item.handling,'handling');
    if(handling)check(look&&handling.length<=150&&!/[\r\n«»“”]|(?:ทักแชท|พิกัด|สั่งซื้อ|[0-9]+\s*บาท|โปรโมชัน)/i.test(handling),
      'ระบุ look และใช้ handling อธิบายการจับหรือจัดวางเท่านั้น ไม่เกิน 150 ตัวอักษร');
    check(!item.photoComparison,'ไม่ใช้ photoComparison ให้แสดงสินค้าในฉากตั้งแต่ซีนแรก');
    return {id:key,look,handling,name:bare(item.name,'name'),facts:bare(item.facts,'facts'),variant:item.variant?bare(item.variant,'variant'):'',
      offer:item.offer?bare(item.offer,'offer'):'',source,clips:quotas[i].clips,locked:locked.some(x=>x.id===key),
      photo:image?'product-'+key+'.'+image.ext:null,sha256:image?.sha256,descriptionOnly:!image&&item.descriptionOnly===true,image};
  });
}
function castInfo(p,profile,dir,src,pending) {
  const priorMode=modes.includes(p.cast);
  const reuse=p.cast==='reuse'||priorMode;
  const cast=priorMode?profile.modes[p.cast]?.cast:reuse?profile.cast:p.cast;
  check(cast&&typeof cast==='object','ถามเรื่องรูปตัวละครหรือการใช้คนเดิม');
  const description=bare(cast.description,'cast.description');
  const pic=cast.image?picture(reuse&&pending.has(cast.image)?pending.get(cast.image):path.resolve(reuse?dir:src,text(cast.image))):null;
  check(!reuse||!cast.sha256||pic?.sha256===cast.sha256,'รูปตัวละครเดิมเปลี่ยน โปรดตรวจต้นฉบับ');
  check(pic||cast.noImage===true,'ยืนยันว่าจะใช้คำบรรยายแทนรูป');
  return {pic,meta:{name:bare(cast.name,'cast.name'),description,
    image:pic?(reuse?cast.image:'people/'+random()+'.'+pic.ext):null,sha256:pic?.sha256,noImage:!pic}};
}
function unique(rows,previous) {
  const fieldMaps=['title','issue','opening','payoff','arc'].map(k=>[k,new Map()]);
  const seen=[],utterances=new Map(),demos=new Map();
  for(const [i,row] of [...previous,...rows].entries()) {
    const label=row.clip||'#'+(i-previous.length+1);
    const arc=row.beats.join(' ');
    for(const [key,map] of fieldMaps) {
      const sig=normalize(key==='arc'?arc:row[key]);
      check(sig,'ขาด '+key);
      if(i>=previous.length) check(!map.has(sig),label+' ซ้ำกับ '+map.get(sig)+' ที่ '+key+' เปลี่ยนเหตุการณ์หรือวิธีสาธิต');
      map.set(sig,label);
    }
    for(const line of row.spokenLines||[]){
      const key=normalize(line);
      if(i>=previous.length) check(!utterances.has(key),label+' ยกบทเดิมมาทั้งซีนจาก '+utterances.get(key));
      utterances.set(key,label);
    }
    if(row.pitch){
      const key=normalize(row.pitch.proof);
      if(i>=previous.length) check(!demos.has(key),label+' สาธิตซ้ำกับ '+demos.get(key)+' เปลี่ยนหลักฐานที่คนซื้อจะเห็น');
      demos.set(key,label);
    }
    const core=normalize(row.issue+row.payoff+arc);
    const grams=new Set(Array.from({length:Math.max(1,core.length-3)},(_,k)=>core.slice(k,k+4)));
    if(i>=previous.length) for(const old of seen) {
      if(Math.min(old.grams.size,grams.size)<18) continue;
      let match=0;
      for(const word of grams) if(old.grams.has(word)) match++;
      check((2*match)/(old.grams.size+grams.size)<0.84,label+' ใกล้เคียง '+old.label+' มาก ให้เปลี่ยนโครงเรื่อง');
    }
    seen.push({label,grams});
  }
}
function makeStory(p,item,o,person,prod,stem,i) {
  const template=item.template||p.template;
  let t;
  if(template!=='custom') {
    t=templates.find(x=>x.id===template&&x.modes.includes(p.mode));
    check(t,'ไม่พบเทมเพลตในโหมดที่เลือก '+template);
    t={...t,format:o.format||t.format};
  }
  const title=bare(item.title,'title'), issue=bare(item.issue,'issue'), opening=bare(item.opening,'opening'), payoff=bare(item.payoff,'payoff');
  const objects=bare(item.continuity,'continuity');
  const beats=item.beats;
  check(Array.isArray(beats)&&beats.length===o.scenes,'จำนวนซีนไม่ตรง '+title);
  beats.forEach((b,j)=>bare(b,'beats '+(j+1)));
  check(new Set(beats.map(normalize)).size===beats.length,'ซีนซ้ำใน '+title);
  if(item.lines!=null) {
    check(Array.isArray(item.lines)&&item.lines.length===o.scenes,'จำนวนบทไม่ตรงกับซีน');
    item.lines.forEach(line=>bare(line,'บทพูด'));
  }
  const sales=p.mode==='sales';
  const cta=sales?bare(item.cta||p.cta||defaultClose,'cta'):'';
  if(sales) {
    const visuals=[title,issue,opening,objects,...beats,payoff,item.pitch?.proof,item.pitch?.buyer,item.pitch?.benefit,
      item.pitch?.close,cta,item.hook,prod.handling,prod.look,o.customStyle];
    check(!visuals.some(s=>s&&inSceneOnly.test(String(s).replace(/\s+/g,''))),
      'ขายของต้องสาธิตสินค้าในฉาก ห้ามสั่งแปะรูปหรือเทียบรูปซ้อน');
  }
  const format=t?.format||o.format||'spoken';
  const state={...o,mode:p.mode,topic:title+' — '+issue,inputMode:t?'template':'custom',customFormat:format,
    refCharacter:Boolean(person.pic),character:person.meta.description,refProduct:Boolean(prod?.image),look:prod?.look,handling:prod?.handling,commentOrder:sales&&checkout(cta),
    product:prod?[prod.name,prod.variant].filter(Boolean).join(' '):'',benefits:prod?.facts||'',offer:prod?.offer||'',
    audience:sales&&p.audience?bare(p.audience,'audience'):'',cta,focus:''};
  const hook=item.hook==null?'':bare(item.hook,'hook');
  if(hook) check(o.hookText && !/[\r\n«»]/u.test(hook) && hook.length<=65,'ใช้พาดหัวสั้นหนึ่งใจความเมื่อเปิดพาดหัวเท่านั้น');
  state.focus=[opening,...beats,payoff].join(' ');
  const opts={...effectiveOptions(state,t),speechUnit:p.speechUnit||'word'};
  const {lines,counts,syllables,pitch}=prepareScript(p,item,opts,prod);
  if(lines) check(opts.speedEnabled,'ใช้ beats สำหรับเพลงและ ASMR');
  const record={clip:stem,filename:stem+'.mp4',title,issue,opening,beats,payoff,continuity:objects,template,format,
    product:prod?.id,cta:pitch?.close||cta||undefined,script:lines?'exact':'meta'};
  if(counts){
    record.syllables=syllables;
    if((p.speechUnit||'word')==='word')record.words=counts;
    record.spokenLines=lines;
    record.script='counted';
  }
  if(item.lines) record.spokenLines=lines;
  if(pitch) record.pitch=pitch;
  if(sales&&format!=='asmr'&&checkout(lines?lines.at(-1):pitch?.close||cta))record.commentOrder=true;
  if(hook) record.hook=hook;
  const details=render({state,template:t,opts,stem,record,lines,hook});
  return {record,details};
}
function exportParts(folder,mode,name,items,person,products,opts,limit=30,mixed=false) {
  const result=[], n=items.length;
  number(limit,'partSize');
  check(limit<=30,'จำนวนต่อไฟล์เกิน 30');
  for(let i=0;i<n;) {
    const preset=read(path.join(__dirname,'../assets/'+mode+'.json'));
    const base=preset.stories[0], rows=[];
    let bytes=person.pic?.data.length||0;
    const capacity=Math.min(limit,n-i);
    for(const entry of items.slice(i,i+capacity)) {
      const product=products.find(x=>x.id===entry.record.product);
      const more=(product?.image?.data.length||0)+Buffer.byteLength(entry.details)+2500;
      if(rows.length&&bytes+more>24*1024*1024) break;
      bytes+=more;
      rows.push({...base,topic:entry.record.clip,details:entry.details,style:opts.style,
        sceneCount:opts.scenes,customStyle:opts.customStyle||'',videoType:mode,allowProfanity:opts.profanity,
        noSpeech:entry.record.format==='asmr'&&!opts.profanity,angerLevel:opts.anger?'high':'medium',
        productShowcaseEnabled:Boolean(product?.image),productImage:product?.image?.data||null,
        productAnalysis:product?product.name+' — '+product.facts:'',
        productAnalysisData:product?{productName:product.name,appearance:product.facts}:null});
    }
    const size=sizes.find(x=>x<=rows.length && (x===1||n-i-x!==1 || limit===2))||1;
    preset.stories=rows.slice(0,size).map((row,j)=>({...row,id:'story_'+(j+1)}));
    const part=String(result.length+1).padStart(2,'0');
    preset.createdAt=new Date().toISOString();
    preset.name='KVID Gen5 '+name+' '+part;
    Object.assign(preset.globals.multiClip,{enabled:true,clipCount:size,lockChars:Boolean(person.pic),
      lockChar1Image:person.pic?.data||null,lockChar1Name:person.pic?person.meta.name:''});
    const file=mixed?partName(mode,size,result.length+1,size===n):'preset-'+name+'-'+part+'.json';
    save(path.join(folder,file),preset);
    result.push({file,count:size,first:items[i].record.clip,last:items[i+size-1].record.clip});
    i+=size;
  }
  return result;
}
function speechSummary(clips) {
  const summary={counted:0,exact:0,meta:0,other:0,scenes:0};
  for(const r of clips) {
    if(['asmr','song'].includes(r.format)){summary.other++;continue;}
    summary[r.script]++;
    if(r.script==='counted')summary.scenes+=r.spokenLines.length;
  }
  return summary;
}
function review(clips,products) {
  const out=['บทพูดสำหรับตรวจคลิป • ค่าที่นับเป็นต้นฉบับก่อนเจน',
    'ตรวจเสียงจริงและรอยต่อทีละซีน ใช้เสียงพูดสดจากภาพเดียวกัน'];
  for(const r of clips){
    out.push('',r.filename+'   '+r.title);
    if(r.pitch){
      const p=r.pitch;
      out.push(products.find(v=>v.id===r.product).name+' • '+p.buyer,
        'จุดที่สาธิต  '+p.feature,'สิ่งที่ต้องเห็น  '+p.proof,'ผู้ซื้อได้อะไร  '+p.benefit);
    }
    r.beats.forEach((beat,i)=>{
      const amount=r.syllables?[r.words?r.words[i]+' คำ':'',r.syllables[i]+' พยางค์'].filter(Boolean).join(' • '):'';
      const script=r.spokenLines?.[i]||(['song','asmr'].includes(r.format)?'ตรวจเสียงตามรูปแบบคลิป':'ให้ Meta แต่งบท');
      out.push('  ซีน '+(i+1)+'   '+(10*i)+'–'+(10*i+10)+' วินาที'+(amount?'   '+amount:''),
        '  ภาพ  '+beat,'  เสียง  '+script);
    });
  }
  return out.join('\r\n')+'\r\n';
}
function preparePlan({plan,src},ctx) {
  const {dir,stage,profile,pending,mixed}=ctx;
  const {mode,stories}=plan;
  check(modes.includes(mode),'เลือกโหมด identity หรือ sales');
  check(Array.isArray(stories)&&stories.length===number(plan.count,'count'),'ตรวจจำนวนเรื่องกับ count');
  if(mode==='sales') check(profile.page,'ขอลิงก์เพจที่จะใช้ขาย');
  const person=castInfo(plan,profile,dir,src,pending), products=selectProducts(plan,src);
  for(const product of products) {
    check(!mixed||product.image,'งานสองโหมดต้องมีรูปสินค้าจริง '+product.name);
    check(!product.image||person.pic?.data!==product.image.data,'แยกรูปคนและสินค้า');
    check(stories.filter(s=>s.product===product.id).length===product.clips,'จำนวนคลิปไม่ตรงกับแผน '+product.name);
  }
  const o=options(plan,profile), batch=mode[0]+'_'+random();
  const rows=stories.map((story,i)=>{
    check((!story.mode||story.mode===mode)&&(!story.videoType||story.videoType===mode),'โหมดคลิปไม่ตรงกับแผน ใช้แผน mixed แยกสองโหมด');
    const product=products.find(x=>x.id===story.product);
    if(mode==='sales') check(product,'ระบุสินค้าต่อเรื่อง');
    else check(!story.product && !story.cta&&!story.productImage&&!story.productShowcaseEnabled&&!story.productAnalysis&&!story.productAnalysisData,
      'ลบสินค้าและ CTA ออกจากงานสร้างตัวตน');
    const stem='kt3_'+batch+'_'+String(i+1).padStart(3,'0');
    return makeStory(plan,story,o,person,product,stem,i);
  });
  const clips=rows.map(x=>x.record);
  const previous=batches(dir).filter(b=>b.mode===mode).flatMap(b=>b.clips);
  unique(clips,previous);
  const result={channel:profile.channel,mode,count:clips.length,checkedAgainst:previous.length,speech:speechSummary(clips)};
  const temp=path.join(stage,batch);
  fs.mkdirSync(temp);
  const parts=exportParts(temp,mode,batch,rows,person,products,o,plan.partSize,mixed);
  const catalog=products.map(({image,...item})=>{
    if(image) fs.writeFileSync(path.join(temp,item.photo),image.bytes,{flag:'wx'});
    return item;
  });
  if(person.pic&&typeof plan.cast==='object'){
    fs.mkdirSync(path.join(stage,'people'),{recursive:true});
    const file=path.join(stage,person.meta.image);
    fs.writeFileSync(file,person.pic.bytes,{flag:'wx'});
    pending.set(person.meta.image,file);
  }
  const createdAt=new Date().toISOString();
  const job={batch,createdAt,mode,channel:profile.channel,page:profile.page,
    cast:person.meta,options:o,parts,clips,salesType:plan.salesType,
    selection:plan.selection?.type,products:catalog};
  const manifest=path.join(temp,'job.json');
  save(manifest,job);
  result.verification=verifyParts(dir,temp,read(manifest),pending);
  check(result.verification.count===plan.count,'จำนวนคลิปที่ตรวจไม่ครบตามแผน');
  if(result.speech.counted||result.speech.exact){
    result.dialogue='บทพูด.txt';
    fs.writeFileSync(path.join(temp,result.dialogue),review(clips,catalog),{encoding:'utf8',flag:'wx'});
  }
  fs.writeFileSync(path.join(temp,'รายการคลิป.txt'),clips.map(r=>r.filename+'   '+r.title+
    (r.product?'   '+catalog.find(p=>p.id===r.product).name:'')).join('\r\n')+'\r\n');
  profile.cast=person.meta;
  if(plan.channelBrief) profile.channelBrief=text(plan.channelBrief);
  profile.modes[mode]={options:o,batch,cast:person.meta,template:plan.template||null,count:clips.length,updatedAt:createdAt};
  profile.lastMode=mode;
  return {...result,batch,directory:path.join(dir,batch),parts};
}
function plansFor(p,src) {
  if(p.mode!=='mixed') {
    check(p.identity==null&&p.sales==null,'คำสั่งสองโหมดต้องใช้ mode mixed');
    return [{plan:p,src}];
  }
  check(!p.stories&&!p.products&&!p.cast&&!p.options,'ใช้แผนแยกใน identity และ sales');
  return modes.map(mode=>{
    const file=typeof p[mode]==='string'?path.resolve(src,text(p[mode],mode)):null;
    const child=file?read(file):p[mode];
    check(child?.mode===mode&&child.identity==null&&child.sales==null,'ต้องมีสองแผน ระบุโหมดให้ตรง '+mode);
    check(child.channel==null||child.channel===p.channel,'แผนต่างช่อง ใช้ channel เดียวกัน');
    const plan={...child,channel:p.channel};
    if(mode==='sales'&&plan.cast==null)plan.cast='reuse';
    return {plan,src:file?path.dirname(file):src};
  });
}
// Publish only the files created by this attempt. Keep profile and history unchanged on failure.
function commit(dir,stage,profile,paths) {
  const moved=[];
  try {
    for(const name of paths) {
      const src=path.join(stage,name),dest=path.join(dir,name);
      check(!fs.existsSync(dest),'พบไฟล์งานซ้ำ');
      fs.mkdirSync(path.dirname(dest),{recursive:true});
      fs.renameSync(src,dest);
      moved.push([dest,src]);
    }
    save(path.join(dir,'profile.json'),profile);
  } catch(e) {
    for(const [dest,src] of moved.reverse())fs.renameSync(dest,src);
    throw e;
  }
}
function build(input,dry=false) {
  const request=read(input),dir=channel(request.channel),mixed=request.mode==='mixed';
  check(request.zip==null||typeof request.zip==='boolean','zip ต้องเป็น true/false');
  const plans=plansFor(request,path.dirname(path.resolve(input)));
  return lock(dir,()=>{
    const profile=getProfile(dir);
    check(profile.channel===request.channel,'ตรวจชื่อช่องใน profile');
    bindPage(profile,request.page);
    for(const {plan} of plans)bindPage(profile,plan.page);
    const count=plans.reduce((n,x)=>n+number(x.plan.count,'count'),0);
    check(request.count==null||request.count===count,'จำนวนรวมไม่ตรงกับสองแผน');
    const stage=fs.mkdtempSync(path.join(dir,'.building-')),pending=new Map();
    try {
      const jobs=plans.map(p=>preparePlan(p,{dir,stage,profile,pending,mixed}));
      const result=mixed?{channel:profile.channel,mode:'mixed',count,jobs}:jobs[0];
      const paths=[...pending.keys(),...jobs.map(j=>j.batch)];
      if(request.zip){
        const filename='presets-'+random()+'.zip';
        archive(path.join(stage,filename),jobs.flatMap(j=>j.parts.map(p=>path.join(stage,j.batch,p.file))));
        paths.push(filename);
        if(!dry)result.zip=path.join(dir,filename);
      }
      if(dry){
        const checks=jobs.map(({channel,mode,count,checkedAgainst,speech,verification})=>
          ({channel,mode,count,checkedAgainst,speech,verification,validated:true}));
        return mixed?{...result,jobs:checks,validated:true}:checks[0];
      }
      commit(dir,stage,profile,paths);
      return result;
    } finally {
      if(fs.existsSync(stage))fs.rmSync(stage,{recursive:true,force:true});
    }
  });
}
module.exports={build,catalog,distribute,sizes};
