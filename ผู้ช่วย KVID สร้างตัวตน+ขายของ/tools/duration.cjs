'use strict';
// Read ISO BMFF metadata without executing a media player or loading a large mdat.
// A long audio track / container duration alone cannot prove that the video is complete.
const fs=require('node:fs');
const {check}=require('./io.cjs');
function probe(file) {
  const fd=fs.openSync(file,'r');
  try {
    const length=fs.fstatSync(fd).size;
    let budget=12000;
    function take(offset,size,end) {
      check(offset>=0&&offset+size<=end&&end<=length,'truncated');
      const b=Buffer.alloc(size);
      check(fs.readSync(fd,b,0,size,offset)===size,'read');
      return b;
    }
    function children({start,end}) {
      const result=[];
      for(let at=start;at<end;) {
        check(--budget>=0,'boxes');
        const h=take(at,8,end);
        let size=h.readUInt32BE(),header=8;
        if(size===1) {size=Number(take(at+8,8,end).readBigUInt64BE());header=16;}
        if(size===0) size=end-at;
        check(Number.isSafeInteger(size)&&size>=header&&size<=end-at,'size');
        result.push({type:h.toString('ascii',4,8),start:at+header,end:at+size});
        at+=size;
      }
      return result;
    }
    const need=(boxes,type)=>{
      const box=boxes.find(b=>b.type===type);
      check(box,'missing '+type);
      return box;
    };
    function seconds({start,end}) {
      const version=take(start,1,end)[0];
      check(version===0||version===1,'time header');
      const t=take(start+(version?20:12),version?12:8,end);
      const scale=t.readUInt32BE(),ticks=version?Number(t.readBigUInt64BE(4)):t.readUInt32BE(4);
      check(scale&&Number.isSafeInteger(ticks)&&ticks>0,'time');
      return ticks/scale;
    }
    const top=children({start:0,end:length});
    check(top.some(b=>b.type==='mdat'&&b.end>b.start),'no media');
    const movie=children(need(top,'moov'));
    const durations={container:seconds(need(movie,'mvhd'))};
    for(const track of movie.filter(box=>box.type==='trak')) {
      const media=children(need(children(track),'mdia'));
      const h=need(media,'hdlr');
      const kind=take(h.start+8,4,h.end).toString('ascii');
      if(kind!=='vide'&&kind!=='soun') continue;
      const key=kind==='vide'?'video':'audio';
      durations[key]=Math.max(durations[key]||0,seconds(need(media,'mdhd')));
    }
    check(durations.video,'missing video');
    return durations;
  } finally {fs.closeSync(fd);}
}
function inspect(file,scenes) {
  check(Number.isSafeInteger(scenes)&&scenes>0,'ตรวจจำนวนซีนของงาน');
  const expectedSeconds=scenes*10;
  let actual;
  try {actual=probe(file);}
  catch {return {expectedSeconds,reason:'unreadable'};}
  const {container,video,audio}=actual;
  let reason;
  if(Math.min(container,video)<expectedSeconds-1) reason='short';
  else if(Math.max(container,video)>expectedSeconds+1) reason='long';
  else if(!audio||Math.abs(audio-expectedSeconds)>1) reason='audio';
  return {expectedSeconds,...actual,reason};
}
function requireComplete(file,scenes) {
  const result=inspect(file,scenes);
  check(!result.reason,'ตรวจวิดีโอใหม่ก่อนเข้าคิว ต้องยาว '+result.expectedSeconds+' วินาที ('+result.reason+')');
}
module.exports={inspect,requireComplete};
