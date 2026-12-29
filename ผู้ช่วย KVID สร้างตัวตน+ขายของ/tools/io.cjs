'use strict';
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const root = path.resolve(__dirname,'..');
const read = file => JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''));
const check = (ok,message) => { if(!ok) throw new Error(message); };
function text(value, label='text') {
  check(typeof value==='string' && value.trim(), 'ต้องระบุ '+label);
  return value.trim();
}
function number(value,label) {
  check(Number.isSafeInteger(value) && value > 0,'จำนวนไม่ถูกต้อง '+ label);
  return value;
}
const id = (s,label='id') => {
  check(typeof s==='string' && /^[a-z0-9][a-z0-9_-]{0,55}$/.test(s) &&
    !/^(con|prn|aux|nul|com[1-9]|lpt[1-9]|constructor|prototype)$/i.test(s),'ใช้ a-z, 0-9, - หรือ _ สำหรับ '+label);
  return s;
};
function address(s, sense='page') {
  const val = text(s,sense);
  const domains = sense==='shop' ? ['shopee.co.th','shp.ee','s.shopee.in.th'] : ['facebook.com','fb.com'];
  const u = new URL(val);
  check(u.protocol==='https:' && !u.port && !u.username && !u.password &&
    domains.some(d=>u.hostname===d || u.hostname.endsWith('.'+d)) && u.pathname.length>1 && !/[\s\\]/.test(val),
    'ลิงก์ไม่ตรงประเภท '+sense);
  return val;
}
function pageKey(s) {
  const u = new URL(address(s));
  let name=u.pathname.replace(/\/+$/,'').toLowerCase();
  if(name==='/profile.php' && /^\d+$/.test(u.searchParams.get('id'))) name='/'+u.searchParams.get('id');
  check(!/^\/(watch|share|reel|groups|stories|profile\.php)(\/|$)/.test(name) && !/\/(posts|videos|reels|photos)\//.test(name),
    'ใช้ URL หน้าเพจโดยตรง');
  return name;
}
function save(file,data) {
  fs.mkdirSync(path.dirname(file), {recursive:true});
  const temp = file+'.'+crypto.randomUUID()+'.tmp';
  try {
    fs.writeFileSync(temp,JSON.stringify(data,null,2)+'\n',{flag:'wx'});
    fs.renameSync(temp,file);
  } finally { if(fs.existsSync(temp)) fs.unlinkSync(temp); }
}
function channel(key) { return path.join(root,'jobs',id(key,'channel')); }
function getProfile(dir) {
  const file=path.join(dir,'profile.json');
  return fs.existsSync(file)? read(file):{channel:path.basename(dir),page:'',modes:{}};
}
function bindPage(profile, s) {
  if (!s) return;
  const key=pageKey(s);
  if(profile.page) check(pageKey(profile.page)===key,'เพจนี้ไม่ตรงกับประวัติ ใช้ channel ใหม่เมื่อเปลี่ยนเพจ');
  profile.page=profile.page || s;
}
function lock(dir,fn) {
  fs.mkdirSync(dir,{recursive:true});
  const file=path.join(dir,'.busy');
  let fd;
  try {fd=fs.openSync(file,'wx');} catch(e) {
    if(e.code!=='EEXIST') throw e;
    throw Error('มีงานกำลังแก้เพจนี้ ตรวจโปรเซสก่อนจัดการ .busy');
  }
  try {fs.writeFileSync(fd,String(process.pid)); return fn();} finally {fs.closeSync(fd); fs.unlinkSync(file);}
}
function batches(dir) {
  if(!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(n=>/^[is]_[a-f0-9]{12}$/.test(n)).map(n=>read(path.join(dir,n,'job.json')))
    .sort((a,b)=>a.createdAt.localeCompare(b.createdAt));
}
function batch(dir,key) {
  check(/^[is]_[a-f0-9]{12}$/.test(key),'รหัสงานไม่ถูกต้อง');
  const job=read(path.join(dir,key,'job.json'));
  check(job.batch===key && job.channel===path.basename(dir),'ตรวจชุดงานและเพจ');
  return job;
}
const decoded=new Set();
function imageBytes(b,label) {
  const ext=b.subarray(0,3).toString('hex')==='ffd8ff'?'jpeg':
    b.subarray(0,8).toString('hex')==='89504e470d0a1a0a'?'png':
    b.toString('ascii',0,4)==='RIFF' && b.toString('ascii',8,12)==='WEBP'?'webp':'';
  const bad='ใช้รูป JPEG, PNG หรือ WebP ที่เปิดดูได้ ไม่เกิน 32 ล้านพิกเซล '+label;
  check(ext && b.length>32,bad);
  const sha256=crypto.createHash('sha256').update(b).digest('hex');
  if(!decoded.has(sha256)){
    try {require('../assets/media.cjs').decode(b,ext);} catch {throw Error(bad);}
    decoded.add(sha256);
  }
  return {ext,bytes:b,sha256,data:'data:image/'+ext+';base64,'+b.toString('base64')};
}
function picture(file) {
  return imageBytes(fs.readFileSync(file),path.basename(file));
}
function embedded(data,label) {
  check(typeof data==='string' && /^data:image\/(?:jpeg|png|webp);base64,/.test(data),'ขาดรูปฝังในไฟล์ '+label);
  const image=imageBytes(Buffer.from(data.slice(data.indexOf(',')+1),'base64'),label);
  check(image.data===data,'ชนิดรูปหรือข้อมูลรูปไม่ตรง '+label);
  return image.sha256;
}
const random = () => crypto.randomBytes(6).toString('hex');
const hasUrl = s => /(?:https?:|www\.|m\.me\/|(?:facebook|fb|shopee|lazada)\.(?:com|co\.th)\/|shp\.ee\/|(?:bit\.ly|lin\.ee|line\.me|s\.shopee\.in\.th)\/)/iu.test(s);
module.exports={root,read,save,check,text,number,id,address,channel,getProfile,bindPage,lock,batches,batch,picture,embedded,random,hasUrl,pageKey};
