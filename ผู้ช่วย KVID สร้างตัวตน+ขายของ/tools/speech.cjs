'use strict';
const {check,text,hasUrl}=require('./io.cjs');
const clean=s=>s.replace(/[\p{Z}\s.!?…ฯ,]/gu,'').normalize('NFC');
const modeNames=['counted','meta','exact'];
const order=/ทัก(?:แช[ทต]|หา|มา|เพจ)|ส่งข้อความ|อินบ็อกซ์|แช[ทต]เพจ|สอบถาม(?:ทาง|ที่)เพจ/;
const link=/(?:พิกัด|ลิง[กค]์?|รายละเอียด|ราคา|รุ่น|ตัวเลือก|สินค้า|ดู)(?:.{0,20})(?:ใต้คลิป|ในคอมเมนต์|ในความคิดเห็น)|กดตะกร้า|ดูที่ตะกร้า/;
const defaultClose='สั่งสินค้าคลิกที่ลิงก์ในคอมเมนต์ได้เลยครับ';
const commentCTA=/(?:คลิ[กค]|กด)(?:ที่)?ลิ้?ง(?:[กค]์?)?(?:ที่|ตรง)?(?:ใน|ใต้|ตรง)?(?:ช่อง)?(?:คอมเม้?น(?:[ตท]์?)?|ความคิดเห็น)/;
const checkout=s=>commentCTA.test(clean(s));
const inSceneOnly=/กรอบ(?:รูป|ภาพ)(?:สินค้า)?เล็ก(?:ที่|ตรง)?มุม|(?:รูป|ภาพ)(?:สินค้า|อ้างอิง|ผลิตภัณฑ์)?(?:เป็น|แบบ|ใน|ใส่)?(?:สติ๊กเกอร์|สติกเกอร์|กรอบเล็ก|มุมจอ|ภาพซ้อน|รูปซ้อน)|(?:ใส่|แปะ|วาง|ซ้อน|แทรก|ติด)(?:ภาพ|รูป)(?:อ้างอิง|สินค้า|ผลิตภัณฑ์|เล็ก|ที่หนึ่ง|จริง|มุม|ทับ)|(?:รูป|ภาพ)(?:สินค้า)?(?:ที่|ตรง)?มุม(?:ขวา|ซ้าย)|ดู(?:จาก)?(?:ภาพ|รูป)(?:นี้|สินค้า|ข้างล่าง)|(?:ใน|ตาม|เทียบกับ|แบบใน)(?:รูป|ภาพ)(?:อ้างอิง|สินค้า|ข้างล่าง|ที่หนึ่ง|ที่1)/;
const deflect=/(?:ทัก|ลอง|ก่อนซื้อ|ก่อนสั่ง|อย่าลืม|แนะนำให้|ควร|กรุณา)?(?:เช็[กค]|เช[กค]|ตรวจสอบ|ถาม|เทียบ|ดู|วัด)(?:เรื่อง|ดู|ให้ตรงกับ)?(?:ขนาด|ไซ[ซส]์?)|ผลลัพธ์(?:อาจ|ขึ้นอยู่)|โปรดใช้วิจารณญาณ|ดิสเคลม|ไม่รับประกันผล|ขึ้นอยู่กับแต่ละบุคคล/;
const purchaseClaim=/การันตี(?:ผล|ขาย|หาย)|ยอดขายอันดับหนึ่ง|ขายดีอันดับหนึ่ง|รับรองผลร้อยเปอร์เซ็นต์|เห็นผลร้อยเปอร์เซ็นต์|(?:หมดโปร|โอกาสสุดท้าย|วันนี้วันสุดท้าย)/;
const rawCue=/(?:ชวน(?:ให้|ดู|ทัก|ซื้อ|กด)|ปิดการขาย|พูดปิด|คำปิด|บอกให้ลูกค้า|ใส่ลิงก์|CTA\b|อ่านตาม)/i;
function field(value,label) {
  const s=text(value,label);
  check(!hasUrl(s)&&!/(?:[\r\n«»“”]|\bkanit\b)/i.test(s),'ตรวจข้อความ '+label);
  return s;
}

// Correct common unmarked Thai words without changing the text spoken.
// Other compounds still need the author to indicate their pronunciation.
const known=new Map(['เว-ลา','วิ-ธี','ข-ยับ','ส-ลับ','ส-มุด','พิ-กัด','ข-นาด','ประ-ตู','กระ-จก',
  'ดิน-สอ','ปาก-กา','อุ-ป-กรณ์','โคม-ไฟ','กระ-ดาษ','ตะ-กร้า','ราย-ละ-เอียด','ส-วัส-ดี',
  'แปรง-ปัด-ฝุ่น','รถ-ยนต์','มอ-เตอร์-ไซค์','ตัว-อย่าง'].map(mark=>[mark.replaceAll('-',''),mark.split('-')]));
// The author marks word / syllable boundaries. Do not send markup to Meta.
// These counts validate the written plan, not the speech in the rendered clip.
function readSpeech(spoken,range,n,unit='syllable') {
  check(Array.isArray(spoken)&&spoken.length===n,'เขียน spoken ให้ครบทุกซีน');
  const [min,max]=range.split('–').map(Number);
  const words=unit==='word',syllables=[],counts=[],lines=spoken.map((v,i)=>{
    const label='บทซีน '+(i+1);
    const phrases=field(v,label).split(/\s+\/\s+/);
    check(phrases.length<=5&&!phrases.some(x=>x.includes('/')),
      label+' ใช้ช่องว่างคั่น / ระหว่างวลีที่พูดต่อกัน ไม่เกิน 5 วลี');
    const groups=phrases.map(s=>s.split(/\s+/));
    const parts=groups.map(phrase=>(words?phrase.flatMap(g=>g.split('-')):phrase).flatMap(x=>known.get(x)||[x]));
    const units=parts.flat();
    const total=words?groups.flat().length:units.length;
    const noun=words?'คำ':'พยางค์';
    check(units.every(x=>/^[ก-ฮะ-ฺเ-ํ]+$/u.test(x)&&/[ก-ฮ]/u.test(x)||x==='ๆ'),
      label+' เขียนเป็นเสียงอ่านไทย '+(words?'เว้นวรรคระหว่างคำ ใช้ขีดกลางระหว่างพยางค์ในคำเดียว':'แยกพยางค์ด้วยช่องว่าง'));
    check(!units.some((x,j)=>x==='ๆ'&&(j===0||units[j-1]==='ๆ'))&&!units.some((x,j)=>j>1&&x===units[j-1]&&x===units[j-2]),
      label+' อย่าเติมคำซ้ำเพื่อยืดเวลา');
    check(total>=min&&total<=max,label+' นับได้ '+total+' '+noun+' ต้องการ '+range+' ให้เขียนใหม่ทั้งประโยค อย่าตัดท้าย');
    if(words&&max===40)check(units.length>=42&&units.length<=46,label+' แบบนับคำได้ '+total+' คำ '+units.length+' พยางค์ ปรับให้มี 42–46 พยางค์');
    counts.push(total);
    syllables.push(units.length);
    return parts.map(part=>part.join('')).join(' ').replace(/ๆ/g,' ๆ ').replace(/ +/g,' ').trim();
  });
  check(new Set(lines.map(clean)).size===n,'พบประโยคเดิมซ้ำข้ามซีน');
  return {lines,counts,syllables};
}

function salesPitch(plan,item,product,lines,customCTA){
  const info=item.pitch;
  if(product&&(!item.lines||info)) {
    const call=clean(customCTA||defaultClose);
    const byChat=plan.salesType==='direct'&&order.test(call);
    check(!deflect.test(call)&&!deflect.test(clean(String(info?.close||''))),
      'ปิดด้วยคำสั่งซื้อ ไม่ชวนเช็กขนาดหรืออ่านคำเตือนท้ายคลิป');
    const matches=call.match(new RegExp(commentCTA.source,'g'))||[];
    check(byChat?matches.length===0&&!link.test(call)&&(call.match(new RegExp(order.source,'g'))||[]).length===1:
      matches.length===1&&/สั่ง|ซื้อ/.test(call)&&!order.test(call)&&!/(?:ใต้คลิป|ตะกร้า)/.test(call)&&!rawCue.test(call),
      'ตรวจช่องทางปิดการขาย ให้สั่งซื้อโดยคลิกลิงก์ในคอมเมนต์ครั้งเดียว');
  }
  if(!info){
    check(!product||!item.spoken,'ขายของต้องมี pitch ระบุคนซื้อ จุดขาย หลักฐานและคำปิด');
    return;
  }
  check(product&&typeof info==='object','ใช้ pitch เฉพาะงานขาย');
  const brief={};
  for(const key of ['buyer','feature','benefit','proof','close'])brief[key]=field(info[key],'pitch.'+key);
  const {buyer,feature,benefit,proof,close}=brief;
  check([product.name,product.facts,product.variant].some(f=>f&&clean(f).includes(clean(feature)))&&clean(feature).length>=3,
    'เลือกจุดขายจากข้อเท็จจริงของสินค้ารุ่นนี้');
  check(new Set([buyer,feature,benefit,proof].map(clean)).size===4&&![buyer,benefit,proof].some(x=>clean(x).length<6),
    'ระบุคนใช้ ประโยชน์ และสิ่งที่กล้องจับได้ให้ต่างกัน');
  check(!/^(?:ทุกคน|คนทั่วไป|ทุกเพศทุกวัย|ใช้งานง่าย|ดีมาก|สะดวกมาก|คุ้มค่า|ของมันต้องมี|โชว์สินค้า|โชว์ผลลัพธ์|สาธิตสินค้า)(?:ครับ|ค่ะ)?$/.test(clean(benefit))&&
    !/^(?:ทุกคน|คนทั่วไป|ทุกเพศทุกวัย)$/.test(clean(buyer))&&!/^(?:โชว์สินค้า|โชว์ผลลัพธ์|สาธิตสินค้า)$/.test(clean(proof)),
    'ระบุประโยชน์ที่เห็นจริงกับคนซื้อ อย่าใช้คำชมลอย ๆ');
  check(!rawCue.test(clean(close)),'ใส่คำพูดจริงใน pitch.close อย่าใส่คำกำกับ');
  const explicit=customCTA&&clean(customCTA);
  const last=clean(close);
  const manual=plan.salesType==='direct'&&explicit&&order.test(explicit);
  const route=manual?order:commentCTA;
  const wrong=manual?link:order;
  const calls=last.match(new RegExp(route.source,'g'))||[];
  check(!wrong.test(last)&&calls.length===1&&(manual?last.includes(explicit)&&!checkout(last):/สั่ง|ซื้อ/.test(last)&&!/(?:ใต้คลิป|ตะกร้า)/.test(last)),
    'ตรวจช่องทางปิดการขายให้ตรงแผนและพูดเป็นภาษาคน');
  if(lines) {
    const body=lines.map(clean);
    if(item.spoken){
      check(!deflect.test(body.join(''))&&!/(?:ในรูป|ดูรูป|ตามรูป|ในภาพ|ภาพข้างล่าง|รูปข้างล่าง)/.test(body.join('')),
        'ใช้สินค้าจริงในฉาก ให้เห็นผลแล้วปิดการขาย ตัดคำกำกับรูป คำเตือนลอย ๆ และคำชวนเช็กขนาด');
    }
    const claims=body.join('').match(new RegExp(purchaseClaim.source,'g'))||[];
    check(claims.every(x=>[product.offer,product.facts].some(info=>info&&clean(info).includes(x))),
      'ตรวจหลักฐานคำรับรองหรือโปรก่อนนำมาใช้ในบทขาย');
    check(body.at(-1).endsWith(last)&&body.join('').split(last).length===2,
      'รวมคำปิดในท้ายบทซีนสุดท้ายเพียงครั้งเดียว');
    const before=body.slice(0,-1).join('')+body.at(-1).slice(0,-last.length);
    check(!order.test(before)&&!link.test(before)&&!checkout(before)&&!rawCue.test(body.join('')),
      'มีคำชวนซื้อก่อนเวลา คำกำกับหลุด หรือปิดซ้ำ');
  }
  return brief;
}

function prepareScript(plan,item,opts,product) {
  const n=item.beats.length;
  check(plan.scriptMode==null||modeNames.includes(plan.scriptMode),'ตรวจ scriptMode');
  check(item.spoken==null||item.lines==null,'ใช้ spoken หรือ lines อย่างใดอย่างหนึ่ง');
  check(!item.pitch||product,'สร้างตัวตนต้องไม่มีข้อมูลขาย');
  if(opts.speedEnabled&&plan.scriptMode==='counted')check(item.spoken!=null,'เขียนบท spoken ให้ครบก่อนส่งออก');
  if(opts.speedEnabled&&plan.scriptMode==='exact')check(item.lines!=null,'ระบุ lines ของผู้ใช้');
  if(plan.scriptMode==='meta')check(item.lines==null&&item.spoken==null,'โหมด Meta แต่งบทต้องไม่มีบทล็อก');
  if(item.spoken!=null)check(opts.speedEnabled,'ใช้ beats สำหรับเพลงและ ASMR');
  check(plan.speechUnit==null||['word','syllable'].includes(plan.speechUnit),'เลือก speechUnit เป็น word หรือ syllable');
  const {lines,counts,syllables}=item.spoken==null?{lines:item.lines}:readSpeech(item.spoken,opts.speed,n,plan.speechUnit||'word');
  const pitch=salesPitch(plan,item,product,lines,item.cta||plan.cta);
  if(counts)check(!lines.some(l=>rawCue.test(clean(l))),'พบคำกำกับในบทพูด');
  if(counts&&!product)check(!lines.some(l=>order.test(clean(l))||link.test(clean(l))||checkout(l)),'งานสร้างตัวตนไม่ปิดการขาย');
  return {lines,counts,syllables,pitch};
}
module.exports={prepareScript,readSpeech,checkout,defaultClose,inSceneOnly};
