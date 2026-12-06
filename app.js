'use strict';
const db=supabase.createClient('https://oeordhevuvjkkdjnvxoq.supabase.co','sb_publishable_FqV9wEy3ZKuiDN5ow98jeA_y5GwCOij');
const $=id=>document.getElementById(id); let user,room,dm=false,map=null,zoom=1,showGrid=true,channel,timer,dragging=false, busy=false; const urls=new Map();
function status(t=''){ $('status').textContent=t; }
function check(r){if(r.error)throw Error(r.error.message);return r.data;}
function action(id,fn){$(id).onclick=async()=>{try{status();await fn();}catch(e){status(e.message);}};}
function page(p){for(const id of ['auth','lobby','game'])$(id).hidden=id!==p;$('logout').hidden=!user;}
function option(s,v,t){const o=document.createElement('option');o.value=v;o.textContent=t;s.append(o);}
async function session(){user=(await db.auth.getSession()).data.session?.user;if(user){page('lobby');await lobby();}else page('auth');}
async function lobby(){const rows=check(await db.from('rooms').select('*'));$('rooms').replaceChildren();for(const r of rows){const b=document.createElement('button');b.textContent=r.name;b.onclick=()=>openRoom(r).catch(e=>status(e.message));$('rooms').append(b);}}
action('login',async()=>{check(await db.auth.signInWithPassword({email:$('email').value,password:$('password').value}));await session();});
action('signup',async()=>{const r=check(await db.auth.signUp({email:$('email').value,password:$('password').value,options:{emailRedirectTo:location.href.split('#')[0]}}));if(r.session)await session();else status('E-postandaki doğrulama bağlantısını aç, sonra giriş yap.');});
async function leave(){document.getElementById('characterDialog')?.close();clearInterval(timer);if(channel){await db.removeChannel(channel);channel=null;}room=null;map=null;urls.clear();renderEpoch++;movementEpoch++;$('tokens').replaceChildren();}
action('logout',async()=>{await leave();check(await db.auth.signOut());user=null;page('auth');});
function display(){return $('display').value.trim()||'Oyuncu';}
action('create',async()=>{const name=$('roomName').value.trim();if(!name)throw Error('Oda adı yaz.');const id=check(await db.rpc('create_room',{p_name:name,p_display_name:display()}));await openRoom(check(await db.from('rooms').select('*').eq('id',id).single()));});
action('join',async()=>{const id=check(await db.rpc('join_room',{p_invite_code:$('invite').value.trim(),p_display_name:display()}));await openRoom(check(await db.from('rooms').select('*').eq('id',id).single()));});
action('back',async()=>{await leave();page('lobby');await lobby();});
async function openRoom(r){await leave();room=r;dm=r.owner_id===user.id;page('game');$('roomTitle').textContent=r.name;$('role').textContent=dm?'DM':'Oyuncu';$('dm').hidden=!dm;zoom=1;await refresh();channel=db.channel('room-'+r.id);for(const table of ['maps','tokens','messages'])channel.on('postgres_changes',{event:'*',schema:'public',table,filter:'room_id=eq.'+r.id},()=>refresh().catch(e=>status(e.message)));channel.subscribe();timer=setInterval(()=>refresh().catch(e=>status(e.message)),5000);}
action('copy',async()=>{await navigator.clipboard.writeText(room.invite_code);status('Davet kodu kopyalandı.');});
action('refresh',refresh);
async function signed(path){if(!path)return '';const c=urls.get(path);if(c&&c.exp>Date.now())return c.url;const d=check(await db.storage.from('vtt-assets').createSignedUrl(path,3600));urls.set(path,{url:d.signedUrl,exp:Date.now()+3300000});return d.signedUrl;}
async function upload(file){if(!file)throw Error('Bir görsel seç.');if(file.size>10485760)throw Error('Görsel 10 MB sınırını aşıyor.');const ext={'image/png':'png','image/jpeg':'jpg','image/webp':'webp','image/gif':'gif'}[file.type];if(!ext)throw Error('Desteklenmeyen dosya tipi.');const path=`${room.id}/${user.id}/${crypto.randomUUID()}.${ext}`;check(await db.storage.from('vtt-assets').upload(path,file));return path;}
async function refresh(){if(!room||busy||dragging)return;busy=true;const rid=room.id;try{const [ms,mem,msg]=await Promise.all([db.from('maps').select('*').eq('room_id',rid).order('created_at'),db.from('room_members').select('*').eq('room_id',rid),db.from('messages').select('*').eq('room_id',rid).order('created_at',{ascending:false}).limit(100)]);if(room?.id!==rid)return;const maps=check(ms),members=check(mem),messages=check(msg);const prev=map?.id;map=maps.find(m=>m.id===prev)||maps.find(m=>m.is_active)||maps[0]||null;$('maps').replaceChildren();if(!maps.length)option($('maps'),'','Harita yok');for(const m of maps)option($('maps'),m.id,m.name+(m.is_active?' • Aktif':''));$('maps').value=map?.id||'';const owner=$('owner').value;$('owner').replaceChildren();option($('owner'),'','Sadece DM');for(const m of members)option($('owner'),m.user_id,m.display_name);if(members.some(m=>m.user_id===owner))$('owner').value=owner;$('members').textContent=members.map(m=>m.display_name+' ('+m.role+')').join(' · ');const names=new Map(members.map(m=>[m.user_id,m.display_name]));$('chat').replaceChildren();for(const m of messages.reverse()){const p=document.createElement('div');p.textContent=(names.get(m.user_id)||'Oyuncu')+': '+m.content;$('chat').append(p);}$('chat').scrollTop=$('chat').scrollHeight;await renderMap();}finally{busy=false;}}
$('maps').onchange=async()=>{try{map=check(await db.from('maps').select('*').eq('id',$('maps').value).single());await renderMap();}catch(e){status(e.message);}};
function grid(){ $('grid').style.display=showGrid&&map?.grid_enabled?'block':'none';$('grid').style.backgroundSize=`${map?.grid_size||50}px ${map?.grid_size||50}px`; }
function resize(){ $('board').style.zoom=zoom;grid(); }
action('zoomIn',()=>{zoom=Math.min(3,zoom+.2);resize();});action('zoomOut',()=>{zoom=Math.max(.3,zoom-.2);resize();});action('gridToggle',()=>{showGrid=!showGrid;grid();});
let renderEpoch=0, movementEpoch=0;
let lastTokenClick=null;
async function renderMap(){
 const epoch=++renderEpoch, movement=movementEpoch, current=map, rid=room?.id;
 const valid=()=>epoch===renderEpoch&&movement===movementEpoch&&!dragging&&room?.id===rid&&map?.id===current?.id;
 const img=$('mapImage'), layer=$('tokens');
 if(!current){layer.replaceChildren();$('tokenList').replaceChildren();img.removeAttribute('src');img.hidden=true;return;}
 const url=await signed(current.image_url);if(!valid())return;
 img.hidden=!url;
 if(url&&img.getAttribute('src')!==url){img.onload=()=>{if(map?.id!==current.id)return;$('board').style.width=img.naturalWidth+'px';$('board').style.height=img.naturalHeight+'px';};img.src=url;}
 resize();
 const rows=check(await db.from('tokens').select('*').eq('map_id',current.id));
 if(!valid())return;
 const prepared=await Promise.all(rows.map(async t=>({t,url:t.image_url?await signed(t.image_url):''})));
 if(!valid())return;
 const existing=new Map(Array.from(layer.children).map(el=>[el.dataset.tokenId,el]));
 const list=document.createDocumentFragment();
 for(const {t,url:tokenUrl} of prepared){
  let el=existing.get(t.id);existing.delete(t.id);
  if(!el){el=document.createElement('div');el.className='token';el.dataset.tokenId=t.id;const label=document.createElement('span');el.append(label);layer.append(el);}
  const label=el.querySelector('span');label.textContent=t.name;
  let im=el.querySelector('img');let fallback=el.querySelector('.token-initials');
  if(tokenUrl){if(fallback)fallback.remove();if(!im){im=document.createElement('img');im.draggable=false;el.prepend(im);}if(im.getAttribute('src')!==tokenUrl)im.src=tokenUrl;}
  else{if(im)im.remove();if(!fallback){fallback=document.createElement('div');fallback.className='token-initials';el.prepend(fallback);}fallback.textContent=t.name.slice(0,2);}
  el.style.left=t.x+'px';el.style.top=t.y+'px';const sz=current.grid_size*t.size;el.style.width=sz+'px';el.style.height=sz+'px';el.style.opacity=t.hidden?'.45':'';
  el.ondblclick=null;
  el.onpointerdown=null;
  if(dm||t.owner_id===user.id){el.onpointerdown=e=>{
   if(dragging||e.button!==0)return;e.preventDefault();dragging=true;movementEpoch++;el.setPointerCapture(e.pointerId);
   const sx=e.clientX,sy=e.clientY;let x=t.x,y=t.y,moved=false;
   el.onpointermove=m=>{if(!moved&&Math.hypot(m.clientX-sx,m.clientY-sy)<4)return;moved=true;x=Math.max(0,Math.min($('board').offsetWidth-sz,t.x+(m.clientX-sx)/zoom));y=Math.max(0,Math.min($('board').offsetHeight-sz,t.y+(m.clientY-sy)/zoom));el.style.left=x+'px';el.style.top=y+'px';};
   el.onpointerup=async()=>{el.onpointermove=null;el.onpointerup=null;el.onpointercancel=null;if(!moved){dragging=false;movementEpoch++;const now=performance.now();if(lastTokenClick?.id===t.id&&lastTokenClick.room===rid&&now-lastTokenClick.time<450){lastTokenClick=null;if(t.character_id)window.openCharacterSheet?.(t.character_id);else status('Bu tokena karakter bağlanmamış.');}else lastTokenClick={id:t.id,room:rid,time:now};return;}lastTokenClick=null;try{check(await db.rpc('move_token',{p_token_id:t.id,p_x:x,p_y:y}));}catch(e){el.style.left=t.x+'px';el.style.top=t.y+'px';status(e.message);}finally{dragging=false;movementEpoch++;}await refresh().catch(e=>status(e.message));};
   el.onpointercancel=()=>{lastTokenClick=null;el.onpointermove=null;el.onpointerup=null;el.onpointercancel=null;el.style.left=t.x+'px';el.style.top=t.y+'px';dragging=false;movementEpoch++;refresh().catch(e=>status(e.message));};
  };}
  if(dm){const b=document.createElement('button');b.textContent=t.name+' • Sil';b.onclick=async()=>{try{check(await db.from('tokens').delete().eq('id',t.id));await refresh();}catch(e){status(e.message);}};list.append(b);}
 }
 for(const el of existing.values())el.remove();$('tokenList').replaceChildren(list);
}
action('addMap',async()=>{if(!dm)return;const name=$('mapName').value.trim();const size=Number($('gridSize').value);if(!name||!Number.isInteger(size)||size<5||size>500)throw Error('Harita adı ve 5–500 arası grid boyutu gir.');const path=await upload($('mapFile').files[0]);map=check(await db.from('maps').insert({room_id:room.id,name,image_url:path,grid_size:size}).select().single());await refresh();});
action('activate',async()=>{if(!dm||!map)return;check(await db.from('maps').update({is_active:false}).eq('room_id',room.id));check(await db.from('maps').update({is_active:true}).eq('id',map.id));await refresh();});
action('addToken',async()=>{if(!dm||!map)throw Error('Önce harita seç.');const name=$('tokenName').value.trim();if(!name)throw Error('Token adı gir.');const file=$('tokenFile').files[0];const path=file?await upload(file):null;check(await db.from('tokens').insert({room_id:room.id,map_id:map.id,name,image_url:path,owner_id:$('owner').value||null,x:map.grid_size,y:map.grid_size}));await refresh();});
async function message(content,type='chat'){if(!content.trim())return;check(await db.from('messages').insert({room_id:room.id,user_id:user.id,content,message_type:type}));await refresh();}
action('send',async()=>{await message($('message').value);$('message').value='';});
for(const n of [4,6,8,10,12,20,100]){const b=document.createElement('button');b.textContent='d'+n;b.onclick=()=>message('d'+n+': '+(1+Math.floor(Math.random()*n)),'roll').catch(e=>status(e.message));$('dice').append(b);}
session().catch(e=>status(e.message));
