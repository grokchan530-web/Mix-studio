import {Capacitor,CapacitorHttp} from '@capacitor/core';
import {Filesystem,Directory} from '@capacitor/filesystem';
import {Share} from '@capacitor/share';
import {SoundTouch,SimpleFilter,WebAudioBufferSource} from 'soundtouchjs';
const SR=44100,$=s=>document.querySelector(s);
const ctx=new (window.AudioContext||window.webkitAudioContext)({sampleRate:SR});
let tracks=[],lib=[],res=[],tab='mix',playing=null,t0=0,from=0,master=1;
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const toast=m=>{const e=$('#toast');e.textContent=m;e.style.display='block';clearTimeout(toast.t);toast.t=setTimeout(()=>e.style.display='none',3500)};
const tm=s=>Math.floor(s/60)+':'+String(Math.floor(s%60)).padStart(2,'0');
const wait=()=>new Promise(r=>setTimeout(r,30));
/* ---------- library (IndexedDB) ---------- */
const db=new Promise(r=>{const q=indexedDB.open('mix',1);q.onupgradeneeded=()=>q.result.createObjectStore('l',{keyPath:'id'});q.onsuccess=()=>r(q.result)});
const st=async(m,fn)=>{const d=await db;return new Promise(r=>{const t=d.transaction('l',m);const o=fn(t.objectStore('l'));t.oncomplete=()=>r(o&&o.result)})};
async function importFiles(files,toMix){for(const f of files){const item={id:crypto.randomUUID(),name:f.name.replace(/\.[^.]+$/,''),blob:f};await st('readwrite',s=>s.put(item));lib.push(item);if(toMix)await addTrack(item)}render()}
async function addTrack(item){toast('Decoding…');try{const buf=await ctx.decodeAudioData(await item.blob.arrayBuffer());
 tracks.push({id:crypto.randomUUID(),name:item.name,buf,vol:1,speed:1,pitch:0,pan:0,in:0,out:buf.duration,start:0,mute:false,key:'1|0',proc:buf});render();toast('Added to mix')}catch{toast('Could not decode that file')}}
/* ---------- time-stretch / pitch (SoundTouch) ---------- */
function proc(t){const k=t.speed+'|'+t.pitch;if(t.key===k)return t.proc;let b=t.buf;
 if(t.speed!=1||t.pitch!=0){const s=new SoundTouch();s.tempo=t.speed;s.pitch=2**(t.pitch/12);
  const f=new SimpleFilter(new WebAudioBufferSource(t.buf),s),out=[],tmp=new Float32Array(8192);let n,total=0;
  while((n=f.extract(tmp,4096))>0){out.push(tmp.slice(0,n*2));total+=n}
  b=ctx.createBuffer(2,Math.max(1,total),SR);const L=b.getChannelData(0),R=b.getChannelData(1);let p=0;
  for(const c of out)for(let i=0;i<c.length;i+=2){L[p]=c[i];R[p++]=c[i+1]}}
 t.key=k;t.proc=b;return b}
const dur=t=>(t.out-t.in)/t.speed,mixLen=()=>Math.max(0,...tracks.map(t=>t.start+dur(t)));
/* ---------- mixing graph (same for playback + export) ---------- */
function schedule(c,dest,fr){const m=c.createGain();m.gain.value=master;m.connect(dest);const srcs=[],nodes={};
 for(const t of tracks){const d=dur(t);if(t.start+d<=fr)continue;const s=c.createBufferSource();s.buffer=proc(t);
  const g=c.createGain();g.gain.value=t.mute?0:t.vol;const p=c.createStereoPanner();p.pan.value=t.pan;s.connect(g);g.connect(p);p.connect(m);
  const off=Math.max(0,fr-t.start);s.start(c.currentTime+Math.max(0,t.start-fr),t.in/t.speed+off,d-off);srcs.push(s);nodes[t.id]={g,p}}
 return {m,srcs,nodes}}
const pos=()=>playing?ctx.currentTime-t0:from;
function play(){if(playing||!tracks.length)return;ctx.resume();if(from>=mixLen())from=0;playing=schedule(ctx,ctx.destination,from);t0=ctx.currentTime-from;ui()}
function stop(){if(!playing)return;from=pos();playing.srcs.forEach(s=>{try{s.stop()}catch{}});playing.m.disconnect();playing=null;ui()}
const restart=()=>{const w=!!playing;stop();if(w)play()};
const ui=()=>{$('#pb').textContent=playing?'⏸':'▶';$('#time').textContent=tm(pos())+' / '+tm(mixLen())};
setInterval(()=>{if(playing&&pos()>=mixLen()){stop();from=0}ui()},250);
/* ---------- export ---------- */
function wav(b,g){const n=b.length,L=b.getChannelData(0),R=b.getChannelData(1),d=new DataView(new ArrayBuffer(44+n*4));
 const w=(o,s)=>[...s].forEach((c,i)=>d.setUint8(o+i,c.charCodeAt(0)));
 w(0,'RIFF');d.setUint32(4,36+n*4,true);w(8,'WAVEfmt ');d.setUint32(16,16,true);d.setUint16(20,1,true);d.setUint16(22,2,true);
 d.setUint32(24,SR,true);d.setUint32(28,SR*4,true);d.setUint16(32,4,true);d.setUint16(34,16,true);w(36,'data');d.setUint32(40,n*4,true);
 let o=44;for(let i=0;i<n;i++)for(const x of [L[i],R[i]]){d.setInt16(o,Math.max(-1,Math.min(1,x*g))*32767,true);o+=2}
 return new Blob([d],{type:'audio/wav'})}
const b64=u=>new Promise(r=>{const f=new FileReader();f.onload=()=>r(f.result.split(',')[1]);f.readAsDataURL(new Blob([u]))});
async function save(blob,name){
 if(!Capacitor.isNativePlatform()){const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;a.click();return}
 const buf=new Uint8Array(await blob.arrayBuffer()),C=3*256*1024;
 for(let i=0;i<buf.length;i+=C){const data=await b64(buf.subarray(i,i+C)),o={path:name,data,directory:Directory.Cache};
  i?await Filesystem.appendFile(o):await Filesystem.writeFile(o)}
 const {uri}=await Filesystem.getUri({path:name,directory:Directory.Cache});await Share.share({title:name,url:uri})}
async function exportMix(){const len=mixLen();if(!len)return toast('Add tracks first');stop();toast('Rendering mix…');await wait();
 try{const oc=new OfflineAudioContext(2,Math.ceil(len*SR),SR);schedule(oc,oc.destination,0);const r=await oc.startRendering();
  let pk=0;for(let c=0;c<2;c++){const d=r.getChannelData(c);for(let i=0;i<d.length;i++)pk=Math.max(pk,Math.abs(d[i]))}
  await save(wav(r,pk>.98?.98/pk:1),'mix-'+Date.now()+'.wav');toast('Done – choose where to save')}catch(e){toast('Export failed: '+e.message)}}
/* ---------- YouTube Music search (Piped API) ---------- */
const INST=['https://pipedapi.kavin.rocks','https://pipedapi.adminforge.de','https://api.piped.private.coffee'];
async function jget(path){for(const i of [localStorage.inst,...INST].filter(Boolean)){try{const r=await CapacitorHttp.get({url:i.replace(/\/$/,'')+path});
 if(r.status==200)return typeof r.data=='string'?JSON.parse(r.data):r.data}catch{}}throw new Error('no server')}
async function search(){const q=$('#q').value.trim();if(!q)return;toast('Searching…');
 try{res=(await jget('/search?q='+encodeURIComponent(q)+'&filter=music_songs')).items||[];render()}catch{toast('Search failed – set another Piped server below')}}
async function get(i){const x=res[i];toast('Downloading…');try{const id=new URLSearchParams(x.url.split('?')[1]).get('v'),s=await jget('/streams/'+id);
 const a=(s.audioStreams||[]).filter(z=>/mp4|m4a/.test(z.mimeType)).sort((p,q)=>q.bitrate-p.bitrate)[0]||s.audioStreams[0];
 const r=await CapacitorHttp.get({url:a.url,responseType:'blob'});const bytes=Uint8Array.from(atob(r.data),c=>c.charCodeAt(0));
 const item={id:crypto.randomUUID(),name:x.title,blob:new Blob([bytes],{type:a.mimeType})};await st('readwrite',z=>z.put(item));lib.push(item);toast('Saved to Library')}
 catch{toast('Download failed – the server may be blocked')}}
/* ---------- UI ---------- */
const sl=(t,k,l,min,max,step,f)=>`<label>${l}<b>${f(t[k])}</b><input type=range data-id=${t.id} data-k=${k} min=${min} max=${max} step=${step} value=${t[k]}></label>`;
const FM={vol:v=>Math.round(v*100)+'%',speed:v=>(+v).toFixed(2)+'×',pitch:v=>(v>0?'+':'')+v+' st',pan:v=>(+v).toFixed(2),in:v=>(+v).toFixed(1)+'s',out:v=>(+v).toFixed(1)+'s',start:v=>(+v).toFixed(1)+'s'};
const card=t=>`<div class=card><div class=row><strong>${esc(t.name)}</strong><button data-a=mute data-id=${t.id}>${t.mute?'🔇':'🔊'}</button><button data-a=rm data-id=${t.id}>✕</button></div>
${sl(t,'vol','Volume',0,2,.01,FM.vol)}${sl(t,'speed','Speed',.5,2,.01,FM.speed)}${sl(t,'pitch','Pitch',-12,12,1,FM.pitch)}${sl(t,'pan','Pan L/R',-1,1,.01,FM.pan)}
${sl(t,'in','Clip start',0,t.buf.duration,.1,FM.in)}${sl(t,'out','Clip end',0,t.buf.duration,.1,FM.out)}${sl(t,'start','Start time in mix',0,300,.1,FM.start)}</div>`;
function render(){const v=$('#v');document.querySelectorAll('nav button').forEach(b=>b.classList.toggle('on',b.dataset.tab==tab));
 if(tab=='mix')v.innerHTML=`<label class=btn>＋ Add audio files<input type=file accept="audio/*" multiple hidden data-f=mix></label>`+
  (tracks.map(card).join('')||'<p><small>Add 2+ tracks (e.g. vocal + instrumental), then tune each one and hit Export.</small></p>');
 if(tab=='lib')v.innerHTML=`<label class=btn>＋ Import from device<input type=file accept="audio/*" multiple hidden data-f=lib></label>`+
  (lib.map(i=>`<div class=card><div class=row><span>${esc(i.name)}</span><button data-a=addmix data-id=${i.id}>＋ Mix</button><button data-a=del data-id=${i.id}>✕</button></div></div>`).join('')||'<p><small>Library is empty.</small></p>');
 if(tab=='yt')v.innerHTML=`<div class=row><input id=q placeholder="Search YouTube Music"><button data-a=search>Go</button></div>`+
  res.map((x,i)=>`<div class=card><div class=row><span>${esc(x.title)}<br><small>${esc(x.uploaderName||'')}</small></span><button data-a=get data-i=${i}>⬇</button></div></div>`).join('')+
  `<p><small>Uses a public Piped server (can be unreliable). Only download audio you have the rights to use.</small></p><input id=inst placeholder="Custom Piped API URL (optional)" value="${esc(localStorage.inst||'')}">`;
 ui()}
document.addEventListener('click',async e=>{const b=e.target.closest('button');if(!b)return;const a=b.dataset.a,id=b.dataset.id;
 if(b.dataset.tab){tab=b.dataset.tab;return render()}
 if(a=='play')playing?stop():play();
 if(a=='export')exportMix();
 if(a=='mute'){const t=tracks.find(x=>x.id==id);t.mute=!t.mute;render();restart()}
 if(a=='rm'){tracks=tracks.filter(x=>x.id!=id);render();restart()}
 if(a=='addmix')addTrack(lib.find(x=>x.id==id));
 if(a=='del'){await st('readwrite',s=>s.delete(id));lib=lib.filter(x=>x.id!=id);render()}
 if(a=='search')search();
 if(a=='get')get(+b.dataset.i)});
document.addEventListener('input',e=>{const el=e.target;if(el.id=='mv'){master=+el.value;if(playing)playing.m.gain.value=master;return}
 const k=el.dataset.k;if(!k)return;const t=tracks.find(x=>x.id==el.dataset.id);t[k]=+el.value;
 if(k=='in')t.in=Math.min(t.in,t.out-.1);if(k=='out')t.out=Math.max(t.out,t.in+.1);
 el.parentNode.querySelector('b').textContent=FM[k](t[k]);const n=playing&&playing.nodes[t.id];
 if(n){n.g.gain.value=t.mute?0:t.vol;n.p.pan.value=t.pan}});
document.addEventListener('change',async e=>{const el=e.target;
 if(el.dataset.f){await importFiles([...el.files],el.dataset.f=='mix');el.value='';return}
 if(el.id=='inst'){localStorage.inst=el.value.trim();return}
 if(['speed','pitch','in','out','start'].includes(el.dataset.k)){toast('Processing…');await wait();render();restart()}});
(async()=>{lib=(await st('readonly',s=>s.getAll()))||[];render()})();
