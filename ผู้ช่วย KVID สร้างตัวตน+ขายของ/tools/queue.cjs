'use strict';
const fs=require('node:fs'),path=require('node:path');
const {read,save,check,text,batch,getProfile,number,address,random,hasUrl}=require('./io.cjs');
const {requireComplete}=require('./duration.cjs');
const {exists}=require('./returns.cjs');
// A shop may supply its checkout page at posting time. It never enters a video prompt.
function storeLink(value){
  const val=text(value,'ลิงก์สั่งซื้อของร้าน');
  const u=new URL(val);
  check(u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&u.hostname.includes('.')&&
    !/[\s\\]/.test(val)&&!/(?:^|\.)(?:localhost|invalid|example|test)$/.test(u.hostname),
    'ใช้ลิงก์ HTTPS สั่งซื้อสินค้าของร้านที่ตรวจแล้ว');
  return val;
}
function timestamp(iso){
  const ms=Date.parse(iso);
  check(/^\d{4}-\d\d-\d\dT\d\d:\d\d:00\+07:00$/.test(iso) && Number.isFinite(ms) &&
    new Date(ms+25200000).toISOString().slice(0,19)===iso.slice(0,19),'ใช้เวลาไทย YYYY-MM-DDTHH:mm:00+07:00');
  return ms;
}
function thai(ms) { return new Date(ms+25200000).toISOString().slice(0,19)+'+07:00'; }
function select(dir,keys,partial) {
  check(Array.isArray(keys)&&keys.length&&keys.length===new Set(keys).size,'ระบุชุดงานที่ไม่ซ้ำ');
  const profile=getProfile(dir);
  check(profile.page,'ผูกลิงก์เพจก่อนวางคิว');
  const selected=[];
  for(const key of keys){
    const j=batch(dir,key), ref=path.join(dir,key);
    check(!j.page||j.page===profile.page,'เพจในชุดไม่ตรงกัน');
    const r=read(path.join(ref,'returned.json'));
    check(r.batch===key&&r.ready.length&&!r.duplicates.length,'สแกนใหม่หรือตรวจไฟล์ซ้ำ '+key);
    check(partial===true||r.ready.length===j.clips.length,'ขาดไฟล์ ต้องรอหรือผู้เรียนเลือกเอาแค่นี้ '+key);
    for(const item of r.ready){
      const c=j.clips.find(x=>x.clip===item.clip);
      check(c&&exists(item.path)&&path.basename(item.path).toLowerCase()===c.filename,'สแกนไฟล์ใหม่ '+item.clip);
      requireComplete(item.path,c.beats.length);
      const product=j.products.find(x=>x.id===c.product);
      const needsLink=j.salesType==='affiliate';
      const directOrder=j.salesType==='direct'&&c.commentOrder===true;
      if(needsLink) check(product?.photo && exists(path.join(ref,product.photo)),'ตรวจรูปสินค้า '+c.clip);
      selected.push({batch:key,mode:j.mode,clip:c.clip,title:c.title,file:item.path,product:product?.name||'',
        kind:j.salesType||'identity',...(directOrder?{commentOrder:true,productId:product.id}:{}),source:product?.source||'',photo:needsLink?path.join(ref,product.photo):''});
    }
  }
  return selected;
}
function slots(dir,opts) {
  const {batches,start,times,partial=false}=opts;
  check(Array.isArray(times)&&times.length&&times.every((s,i)=>/^\d\d:\d\d$/.test(s)&&(!i||s>times[i-1])),'ลำดับเวลา HH:mm');
  const midnight=timestamp(start+'T00:00:00+07:00');
  const selected=select(dir,batches,partial);
  const pattern=opts.pattern||['identity','sales'];
  check(Array.isArray(pattern)&&pattern.length&&pattern.every(x=>['identity','sales'].includes(x))&&selected.every(r=>pattern.includes(r.mode)),'ตรวจรูปแบบสลับคลิป');
  const rows=[];
  for(let j=0;selected.length;j++){
    const index=selected.findIndex(x=>x.mode===pattern[j%pattern.length]);
    if(index===-1) continue;
    const r=selected.splice(index,1)[0], i=rows.length;
    const day=thai(midnight+Math.floor(i/times.length)*86400000).slice(0,10);
    const at=day+'T'+times[i%times.length]+':00+07:00';
    timestamp(at);
    const row={clip:r.clip,title:r.title,at,kind:r.kind,caption:''};
    if(r.kind==='affiliate') Object.assign(row,{source:r.source,captionLink:'',commentLink:'',linksChecked:false});
    if(r.commentOrder)Object.assign(row,{productId:r.productId,product:r.product,commentLink:'',linksChecked:false});
    rows.push(row);
  }
  const packet={page:getProfile(dir).page,pageId:'',pageVerified:false,authorized:false,batches,partial,rows};
  const file=path.join(dir,'plans','queue-'+random()+'.json');
  save(file,packet);
  return {file,count:rows.length,affiliate:rows.filter(r=>r.kind==='affiliate').length,first:rows[0].at,last:rows.at(-1).at};
}
const dbFile=dir=>path.join(dir,'queue.json');
function load(dir) { return fs.existsSync(dbFile(dir))?read(dbFile(dir)):[]; }
const sort=items=>items.sort((a,b)=>timestamp(a.at)-timestamp(b.at));
function prepare(dir,p,commit){
  const profile=getProfile(dir);
  check(profile.page===p.page&&/^[1-9]\d{3,}$/.test(text(p.pageId,'Page ID'))&&p.pageVerified===true,'ตรวจชื่อ URL และสิทธิ์เพจ');
  check(!profile.pageId||profile.pageId===p.pageId,'Page ID ไม่ตรงกับที่ผูกไว้');
  const original=select(dir,p.batches,p.partial);
  check(Array.isArray(p.rows)&&p.rows.length===original.length&&new Set(p.rows.map(r=>r.clip)).size===original.length,'คิวต้องครบทุกรายการที่เลือก');
  const db=load(dir), links=new Map(), pending=[], prepared=[];
  const seen=new Map(db.map(r=>[r.at,r.clip]));
  for(const r of db) for(const link of [r.commentLink,r.captionLink]) if(link) links.set(link,r.source);
  for(const row of p.rows){
    try {
      const src=original.find(x=>x.clip===row.clip);
      check(src && src.kind===row.kind,'งานไม่ตรงโหมด');
      timestamp(row.at);
      check(!seen.has(row.at)||seen.get(row.at)===src.clip,'เวลาซ้ำ โปรดปรับลำดับ');
      seen.set(row.at,src.clip);
      const caption=text(row.caption,'caption');
      check(!hasUrl(caption)&& !/พิกัด\s*[:：]?(\s|$)|shopee\s*aff|affiliate|ค่าคอม|คอมมิชชัน|คอมมิชชั่น/iu.test(caption),'แคปชั่นต้องไม่มี URL บรรทัดพิกัดหรือคำอธิบายคอมมิชชั่น');
      const data={...src,page:p.page,pageId:p.pageId,caption,at:row.at};
      if(src.kind==='affiliate') {
        check(row.source===src.source&&row.linksChecked===true,'ตรวจบัญชีและผลแปลงทั้งสองตำแหน่ง');
        for(const link of [row.captionLink,row.commentLink]){
          address(link,'shop');
          check(link!==src.source&&(!links.has(link)||links.get(link)===src.source),'ลิงก์แปลงไม่ตรงสินค้า');
          links.set(link,src.source);
        }
        Object.assign(data,{caption:caption+'\nพิกัด '+row.captionLink,captionLink:row.captionLink,commentLink:row.commentLink});
      } else if(src.commentOrder) {
        check(row.productId===src.productId&&row.product===src.product&&row.linksChecked===true,
          'ตรวจว่าลิงก์สั่งซื้อในคอมเมนต์ตรงกับสินค้าของร้าน');
        check(!row.source&&!row.captionLink&&!row.comment&&!row.photo,'ใส่ลิงก์สั่งซื้อของร้านใน commentLink เท่านั้น');
        data.commentLink=storeLink(row.commentLink);
      } else check(!row.captionLink&&!row.commentLink&&!row.source&&!row.photo&&!row.comment,'ห้ามพ่วงพิกัดกับคลิปนี้');
      const old=db.find(x=>x.clip===src.clip);
      if(old) check(Object.keys(data).every(k=>old[k]===data[k]),'มีคิวเดิมที่ต่างกัน ตรวจผลเดิมก่อน');
      else prepared.push({...data,state:'queued'});
    } catch(e) { pending.push({clip:row.clip,reason:e.message}); }
  }
  const summary={total:p.rows.length,ready:p.rows.length-pending.length,pending,opened:false};
  if(commit) {
    check(p.authorized===true,'รอคำสั่งโพสต์และเวลาของเจ้าของเพจ');
    check(!pending.length,'คิวยังไม่ถูกเปิด '+JSON.stringify(pending));
    save(path.join(dir,'profile.json'),{...profile,pageId:p.pageId});
    save(dbFile(dir),sort([...db,...prepared]));
    summary.opened=true;
    summary.added=prepared.length;
  }
  return summary;
}
function queue(dir,cmd,clip,value) {
  const db=sort(load(dir)), now=Date.now();
  const active=db.filter(r=>r.state!=='done'&&r.state!=='cancelled');
  if(cmd==='status') return db.map(({clip,kind,state,at,post,commentId})=>({clip,kind,state,at,post,commentId}));
  if(cmd==='due') return active.filter(r=>timestamp(r.at)<=now);
  if(cmd==='wakeups') return {due:active.filter(r=>timestamp(r.at)<=now).map(r=>r.clip),
    future:[...new Set(active.filter(r=>timestamp(r.at)>now).map(r=>r.at))]};
  const row=db.find(r=>r.clip===clip);
  check(row&&row.pageId===getProfile(dir).pageId,'ตรวจรหัสคลิปและเพจ');
  switch(cmd) {
    case 'claim':
      check(row.state==='queued' && timestamp(row.at)<=now && active[0]===row,'ยังไม่ถึงเวลา มีคิวเก่าค้าง หรือเริ่มส่งแล้ว');
      check(exists(row.file)&&(!row.photo||exists(row.photo)),'ตรวจไฟล์วิดีโอและรูป');
      requireComplete(row.file,batch(dir,row.batch).clips.find(c=>c.clip===clip)?.beats.length);
      row.state='posting'; break;
    case 'posted': {
      check(row.state==='posting','ต้อง claim และตรวจโพสต์ก่อน');
      const post=address(value);
      const postKey=new URL(post).pathname.replace(/\/+$/,'');
      check(/\/(?:reel|videos|posts)\/[^/]+/.test(postKey)&&!db.some(x=>x.post&&new URL(x.post).pathname.replace(/\/+$/,'')===postKey),'ตรวจลิงก์โพสต์จริง ไม่ใช้โปรไฟล์หรือลิงก์เดิม');
      row.post=post;
      row.state=row.kind==='affiliate'||row.commentOrder?'posted':'done'; break;
    }
    case 'claim-comment':
      check(row.state==='posted'&&((row.kind==='affiliate'&&exists(row.photo))||
        (row.kind==='direct'&&row.commentOrder&&storeLink(row.commentLink))),'ตรวจโพสต์จริงและข้อมูลสำหรับคอมเมนต์ก่อน');
      row.state='commenting';break;
    case 'done':
      check((row.kind==='affiliate'||row.kind==='direct'&&row.commentOrder)&&row.state==='commenting','ต้องตรวจคอมเมนต์ก่อน');
      check(/^\d+(?:_\d+)?$/.test(text(value,'comment id'))&&!db.some(x=>x.commentId===value),'ตรวจรหัสคอมเมนต์');
      row.commentId=value;row.state='done';break;
    case 'reschedule':
      check(row.state==='queued' && !db.some(x=>x.clip!==clip&&x.at===value),'เลื่อนได้เฉพาะงานรอที่เวลาไม่ซ้ำ');
      timestamp(value);row.at=value;break;
    case 'cancel':
      check(row.state==='queued','ยกเลิกเฉพาะคิวที่ยังไม่ส่ง');row.state='cancelled';break;
    case 'reconcile':
      check(['posting','commenting'].includes(row.state)&&value==='confirmed-absent','ตรวจว่าไม่มีผลส่งจริงก่อนคืนสถานะ');
      row.state=row.state==='posting'?'queued':'posted';break;
    default:throw Error('ไม่รู้จักคำสั่งคิว');
  }
  row.updatedAt=new Date().toISOString();
  save(dbFile(dir),sort(db));
  return row;
}
module.exports={slots,prepare,queue};
