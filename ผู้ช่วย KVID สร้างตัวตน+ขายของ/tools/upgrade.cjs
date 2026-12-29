'use strict';
const path=require('node:path');
const {read,check,random}=require('./io.cjs');
const {inspectPreset}=require('./verify.cjs');
const {checkedWrite}=require('./delivery.cjs');
const {timeline,headline,checked,timing,audioCheck,salesDirection,writeDialogue}=require('./scenes.cjs');

// Migrate only the generated direction line, never user-supplied words or images.
const legacyAuto=/คิดบทไทยใหม่ให้แต่ละซีนเดินเรื่องต่อกัน เป้าหมาย (15–20|20–25|25–30|30–35|35–40) คำไทยต่อซีนรวมทุกคน พูดครั้งเดียว เข้าเรื่องทันที ไม่ทักทาย ไม่ทวนประโยค เว้นหายใจและให้จบคำทัน/;
const legacyLock='พูดเฉพาะบทที่กำหนดให้แต่ละซีนตามคำเดิมครั้งเดียว ไม่เติมคำ';
function refreshVoice(s,task) {
  const rows=s.split('\n'),heading=rows[task.start.split('\n').length];
  if(!/^(เป้าหมายขายของ|สร้างตัวตน) • (พูด|บทสนทนา|รีวิวกินอาหาร) • /.test(heading))return s;
  const index=rows.findIndex(line=>/^(ตัวละครพูดสดตามสิ่งที่เกิดขึ้นตรงหน้า|เล่าเหตุการณ์จากผู้เล่าที่อยู่ในภาพ)/.test(line)&&
    line.endsWith('เสียงไทยตรงปากจากเทคเดียวกับภาพ คงเสียงคนเดิม ไม่พากย์ทับ ไม่อ่านคำกำกับ'));
  if(index<0)return s;
  const voice=rows[index],speed=voice.match(legacyAuto)?.[1],exact=voice.includes(legacyLock);
  if(!speed&&!exact)return s;
  const full=speed==='35–40'&&!heading.includes('รีวิวกินอาหาร');
  const cadence=full?timing:'เริ่มพูดพร้อมภาพ ให้จบคำสุดท้ายก่อนตัด ไม่ยืดคำ ไม่พูดทวน';
  rows[index]=exact?voice.replace(legacyLock,'พูดตามบทของซีนตัวเองทุกคำตามลำดับครั้งเดียว ไม่ย่อ ไม่แต่งเพิ่ม '+cadence):
    voice.replace(legacyAuto,writeDialogue(speed)+' '+cadence);
  if(heading.startsWith('เป้าหมายขายของ • ')) {
    const end=rows.findIndex(line=>line.startsWith('ท้ายซีนสุดท้ายเท่านั้น ชวนสั้น ๆ ครั้งเดียว — '));
    if(end>index&&!exact){
      const route=rows[end].replace(/^ท้ายซีนสุดท้ายเท่านั้น ชวนสั้น ๆ ครั้งเดียว — (?:ชวน(?:ให้)?)?/,'');
      rows[end]='เฉพาะท้ายซีนสุดท้าย ให้พูดเหตุผลที่คนนี้จะซื้อแล้วบอกวิธีติดต่อด้วยภาษาพูดครั้งเดียว ห้ามอ่านคำสั่ง ช่องทางคือ '+route;
    }
    rows.splice(index,0,salesDirection);
  }
  const result=rows.join('\n');
  return full?result.slice(0,-task.end.length)+audioCheck+'\n'+task.end:result;
}

// Only migrate the original Toolkit 3 layout. Keep image data, story ids, filenames,
// product references, exact lines and all KVID options in the original order.
function upgradeStory(row) {
  const {topic:stem,sceneCount,details}=row, n=Number(sceneCount);
  const bad='ไม่พบโครงสร้างเดิมของ Toolkit 3 ที่รองรับ ให้ใช้แผนเดิมทำ Preset ใหม่';
  check(/^kt3_[is]_[a-f0-9]{12}_\d{3,}$/.test(stem)&&Number.isInteger(n)&&n>0&&n<=999&&
    typeof details==='string'&&row.promptMode==='custom_style',bad);
  const s=details.replace(/\r\n/g,'\n'), task=timeline(n,stem);
  if(s.startsWith(task.start+'\n')&&s.endsWith(task.end)) {
    const next=checked(refreshVoice(s,task),stem);
    return next===s?row:{...row,details:next};
  }
  const header='คุณคือผู้กำกับวิดีโอภาษาไทยสำหรับ Meta AI สร้างคลิปแนวตั้ง 9:16 จำนวน '+n+' ซีน ซีนละ 10 วินาที รวม '+(n*10)+' วินาที\n';
  const split='\n\nจังหวะของเรื่องตามจำนวนซีน\n', stop=s.indexOf(split);
  check(s.startsWith(header+'รูปแบบคลิป — ')&&stop>header.length&&s.lastIndexOf(split)===stop&&
    s.includes('ดำเนินงานต่อเนื่องให้ครบ 5 ขั้นตอน',stop)&&
    s.endsWith(stem+'.mp4\nชื่อไฟล์ใช้ตอนส่งออกเท่านั้น ห้ามอ่านหรือใส่ชื่อไฟล์ในภาพ'),bad);
  const body=s.slice(header.length,stop);
  const ref=body.indexOf('\n\nภาพอ้างอิงและความต่อเนื่อง\n'), hook=body.indexOf('\n\nHook Text บนภาพ — ');
  check(ref>0&&(hook<0||hook<ref)&&body.includes('เจาะจงเพิ่มเติม — กำกับเหตุการณ์นี้เรื่องเดียว เปิดที่ภาพ '),bad);
  const style=hook<0?'':body.slice(hook,ref);
  const color=style.includes('ใช้สีขาวทั้งข้อความ')?'white':
    style.includes('ด้วยสีเหลืองทอง')?'yellow':style.includes('ด้วยสีแดง')?'red':null;
  check(hook<0||color&&style.includes('แสดงพาดหัวครบ'),bad);
  let count=0;
  const story=body.slice(0,hook<0?ref:hook).replace(/^ซีน (\d+) — /gm,(_,seq)=>{
    check(Number(seq)===count+1,bad);
    return task.label(count++);
  });
  check(count===n&&story.includes('ตอนจบที่คนดูเห็นหรือทำตามได้ — '),bad);
  const out=[task.start,story,body.slice(ref).trim(),headline({hookText:hook>=0,hookColor:color}),task.end].join('\n');
  return {...row,details:checked(out,stem)};
}

function upgrade(input,filename) {
  const data=read(input);
  check(data.kind==='kvid-preset'&&data.presetType==='multi'&&Array.isArray(data.stories)&&data.stories.length&&
    data.stories.length===Number(data.globals?.multiClip?.clipCount)&&
    new Set(data.stories.map(r=>r.topic)).size===data.stories.length,'ใช้ไฟล์ Preset หลายคลิปที่สร้างด้วย Toolkit 3');
  const verification=inspectPreset(data);
  const selected=filename?data.stories.filter(r=>r.topic+'.mp4'===path.basename(filename)):data.stories;
  check(selected.length,'ไม่พบชื่อวิดีโอนี้ใน Preset กรุณาตรวจชื่อไฟล์เดิม');
  const stories=selected.map(upgradeStory);
  const changed=stories.filter((r,i)=>r!==selected[i]).length;
  if(filename){
    data.globals.multiClip.clipCount=1;
    stories[0]={...stories[0],id:'story_1'};
  } else if(!changed)return {file:path.resolve(input),count:stories.length,changed,verification};
  const file=path.join(path.dirname(path.resolve(input)),'preset-v1.2-'+random()+'.json');
  const verified=checkedWrite(file,{...data,stories,name:'KVID Gen5 v1.2 '+stories[0].topic,createdAt:new Date().toISOString()});
  return {file,count:stories.length,changed,verification:verified};
}
module.exports={upgrade,upgradeStory};
