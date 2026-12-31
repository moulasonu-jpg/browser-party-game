import { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { Client, Room } from 'colyseus.js';
import { Room as VoiceRoom, RoomEvent, createLocalAudioTrack } from 'livekit-client';
import { Mic, MicOff, Volume2, VolumeX, Send, Shield, Users, Music2, Radio, MessageCircle, LogOut, Gamepad2 } from 'lucide-react';

type PlayerData = { sessionId:string; name:string; characterId:string; x:number; y:number; z:number; rotationY:number; animation:string; zone:string };
type ChatLine = { id:string; sessionId:string; name:string; message:string; time:number };
type VideoData = { videoId:string; startedAt:number; isPlaying:boolean; seekSeconds:number; serverNow:number };
const ZONES = ['Plaza','Campfire','Cinema','Food Court','DJ Stage'];
const SERVER = import.meta.env.VITE_COLYSEUS_URL || 'ws://localhost:2567';
const API = SERVER.replace(/^wss:/,'https:').replace(/^ws:/,'http:');

function World({ room, myId, zone, mobileMode, speakers }: {room:Room;myId:string;zone:string;mobileMode:boolean;speakers:string[]}) {
  const mount = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<THREE.Scene|null>(null);
  const playerMeshes = useRef(new Map<string, {root:THREE.Group; target:THREE.Vector3; yaw:number; label:THREE.Sprite}>());
  const localPosition = useRef(new THREE.Vector3());
  const keys = useRef(new Set<string>());
  const [ready,setReady] = useState(false);

  useEffect(() => {
    if (!mount.current) return;
    const host = mount.current;
    const scene = new THREE.Scene(); scene.background = new THREE.Color('#11182b'); scene.fog = new THREE.Fog('#11182b', 22, 65); sceneRef.current=scene;
    const camera = new THREE.PerspectiveCamera(55, host.clientWidth/host.clientHeight, .1, 100);
    camera.position.set(0, 8, 13);
    const renderer = new THREE.WebGLRenderer({antialias:!mobileMode, powerPreference:'high-performance'});
    renderer.setSize(host.clientWidth,host.clientHeight); renderer.setPixelRatio(Math.min(window.devicePixelRatio,mobileMode?1.25:1.8));
    renderer.shadowMap.enabled=!mobileMode; renderer.shadowMap.type=THREE.PCFSoftShadowMap; host.appendChild(renderer.domElement);
    scene.add(new THREE.HemisphereLight(0xb8d9ff,0x263044,2));
    const sun=new THREE.DirectionalLight(0xffe2bb,2.3); sun.position.set(-5,12,8); sun.castShadow=!mobileMode; scene.add(sun);
    const floor=new THREE.Mesh(new THREE.CircleGeometry(34,64),new THREE.MeshStandardMaterial({color:'#202c3d',roughness:.95})); floor.rotation.x=-Math.PI/2; floor.position.y=-.12; floor.receiveShadow=true; scene.add(floor);
    const grid=new THREE.GridHelper(60,30,'#34445a','#29374a'); grid.position.y=-.1; scene.add(grid);
    const platform=(x:number,z:number,color:string,label:string)=>{
      const pad=new THREE.Mesh(new THREE.CylinderGeometry(3.4,3.8,.35,32),new THREE.MeshStandardMaterial({color,metalness:.2,roughness:.55}));pad.position.set(x,0,z);scene.add(pad);
      const ring=new THREE.Mesh(new THREE.TorusGeometry(3.2,.08,8,48),new THREE.MeshStandardMaterial({color:'#e9c77c',emissive:'#493414'}));ring.rotation.x=Math.PI/2;ring.position.set(x,.22,z);scene.add(ring);
      const sprite=makeLabel(label);sprite.position.set(x,2.1,z);scene.add(sprite);
    };
    platform(0,0,'#3b5370','PLAZA'); platform(10,10,'#455c48','CAMPFIRE'); platform(-12,8,'#45445f','CINEMA'); platform(12,-10,'#66513b','FOOD COURT'); platform(-10,-10,'#5a3d70','DJ STAGE');
    const fire=new THREE.Mesh(new THREE.IcosahedronGeometry(.7,1),new THREE.MeshStandardMaterial({color:'#ff793b',emissive:'#a32d08',emissiveIntensity:1.8}));fire.position.set(10,.8,10);scene.add(fire);
    const stage=new THREE.Mesh(new THREE.BoxGeometry(5,.6,3),new THREE.MeshStandardMaterial({color:'#6a4cb2',emissive:'#28174c'}));stage.position.set(-10,.35,-10);scene.add(stage);
    const onResize=()=>{if(!host.clientWidth)return;camera.aspect=host.clientWidth/host.clientHeight;camera.updateProjectionMatrix();renderer.setSize(host.clientWidth,host.clientHeight);};
    window.addEventListener('resize',onResize);
    const onDown=(e:KeyboardEvent)=>{if(['w','a','s','d','arrowup','arrowdown','arrowleft','arrowright'].includes(e.key.toLowerCase())){keys.current.add(e.key.toLowerCase());}};
    const onUp=(e:KeyboardEvent)=>keys.current.delete(e.key.toLowerCase());
    window.addEventListener('keydown',onDown);window.addEventListener('keyup',onUp);
    let frame=0,lastSend=0;
    const animate=(t:number)=>{
      frame=requestAnimationFrame(animate);
      const k=keys.current;let dx=0,dz=0;
      if(k.has('w')||k.has('arrowup'))dz-=1;if(k.has('s')||k.has('arrowdown'))dz+=1;if(k.has('a')||k.has('arrowleft'))dx-=1;if(k.has('d')||k.has('arrowright'))dx+=1;
      const len=Math.hypot(dx,dz); if(len){dx/=len;dz/=len;localPosition.current.x+=dx*.13;localPosition.current.z+=dz*.13;room.send('move',{dx:dx*.13,dz:dz*.13,rotationY:Math.atan2(dx,dz)}); }
      const me=playerMeshes.current.get(myId); if(me){me.root.position.lerp(localPosition.current,.9);me.root.rotation.y=me.yaw;}
      playerMeshes.current.forEach((entry,id)=>{if(id!==myId){entry.root.position.lerp(entry.target,.22);entry.root.rotation.y=THREE.MathUtils.damp(entry.root.rotation.y,entry.yaw,.18,1/60);}});
      const focus=me?.root.position||localPosition.current;camera.position.lerp(new THREE.Vector3(focus.x,focus.y+8,focus.z+13),.06);camera.lookAt(focus.x,focus.y+1,focus.z);
      renderer.render(scene,camera);
      if(t-lastSend>1000){lastSend=t;setReady(true);}
    };animate(0);
    return()=>{cancelAnimationFrame(frame);window.removeEventListener('resize',onResize);window.removeEventListener('keydown',onDown);window.removeEventListener('keyup',onUp);renderer.dispose();host.removeChild(renderer.domElement);sceneRef.current=null;};
  },[room,myId,mobileMode]);

  useEffect(()=>{
    const add=(id:string,p:PlayerData)=>{
      if(playerMeshes.current.has(id))return;
      const root=new THREE.Group(); const body=new THREE.Mesh(new THREE.CapsuleGeometry(.42,.7,4,8),new THREE.MeshStandardMaterial({color:avatarColor(p.characterId),roughness:.65}));body.position.y=.85;body.castShadow=true;root.add(body);
      const head=new THREE.Mesh(new THREE.SphereGeometry(.3,16,12),new THREE.MeshStandardMaterial({color:'#f1c49a'}));head.position.y=1.65;root.add(head);
      const label=makeLabel(p.name);label.position.y=2.25;root.add(label);
      sceneRef.current?.add(root);playerMeshes.current.set(id,{root,target:new THREE.Vector3(p.x,p.y,p.z),yaw:p.rotationY,label});
      if(id===myId)localPosition.current.set(p.x,p.y,p.z);
    };
    const update=(id:string,p:PlayerData)=>{let e=playerMeshes.current.get(id);if(!e){add(id,p);e=playerMeshes.current.get(id);}if(e){e.target.set(p.x,p.y,p.z);e.yaw=p.rotationY;e.label.material.map?.dispose();e.label.material.map=labelTexture(p.name);e.label.material.needsUpdate=true;}};
    const remove=(id:string)=>{const e=playerMeshes.current.get(id);if(e){sceneRef.current?.remove(e.root);e.root.traverse(o=>{if(o instanceof THREE.Mesh){o.geometry.dispose();(o.material as THREE.Material).dispose();}});playerMeshes.current.delete(id);}};
    const players:any=room.state.players;
    players.forEach((p:PlayerData,id:string)=>update(id,p));
    players.onAdd((p:PlayerData,id:string)=>update(id,p));
    players.onChange((p:PlayerData,id:string)=>update(id,p));
    players.onRemove((_p:PlayerData,id:string)=>remove(id));
    return()=>{playerMeshes.current.forEach((_e,id)=>remove(id));};
  },[room,myId,zone]);
  useEffect(()=>{playerMeshes.current.forEach((entry,id)=>{const p:any=room.state.players.get(id);if(p){entry.label.material.map?.dispose();entry.label.material.map=labelTexture(`${speakers.includes(id)?'🔊 ':''}${p.name}`);entry.label.material.needsUpdate=true;}});},[speakers,room]);
  return <div className="world-wrap"><div className="zone-chip">{zone}</div><div className="world-canvas" ref={mount}/><div className="world-help">W A S D / Arrow keys to move · Walk around and meet everyone</div></div>;
}
function labelTexture(text:string){const c=document.createElement('canvas');c.width=512;c.height=128;const ctx=c.getContext('2d')!;ctx.fillStyle='rgba(7,13,26,.82)';ctx.roundRect(4,8,504,112,32);ctx.fill();ctx.fillStyle='#fff';ctx.font='bold 44px Inter,Arial';ctx.textAlign='center';ctx.fillText(text.slice(0,18),256,80);const t=new THREE.CanvasTexture(c);return t;}
function makeLabel(text:string){const m=new THREE.SpriteMaterial({map:labelTexture(text),transparent:true,depthTest:false});const s=new THREE.Sprite(m);s.scale.set(2.5,.62,1);return s;}
function avatarColor(id:string){const colors=['#49b6a6','#e69a62','#8d83e8','#e06e98','#6ca6e5'];let n=0;for(const c of id)n+=c.charCodeAt(0);return colors[n%colors.length];}

export default function App(){
 const [name,setName]=useState('Guest'+Math.floor(Math.random()*900+100));
 const [room,setRoom]=useState<Room|null>(null);const [myId,setMyId]=useState('');const [zone,setZone]=useState('Plaza');
 const [online,setOnline]=useState(0);const [chat,setChat]=useState<ChatLine[]>([]);const [chatText,setChatText]=useState('');
 const [shout,setShout]=useState('');const [shoutouts,setShoutouts]=useState<any[]>([]);
 const [loading,setLoading]=useState(true);const [reconnecting,setReconnecting]=useState(false);
 const [muted,setMuted]=useState(false);const [blocked,setBlocked]=useState<string[]>([]);
 const [voice,setVoice]=useState<VoiceRoom|null>(null);const [voiceOn,setVoiceOn]=useState(false);const [voiceMuted,setVoiceMuted]=useState(false);
 const [mobileMode,setMobileMode]=useState(window.innerWidth<700);
 const [video,setVideo]=useState<Record<string,VideoData>>({});const [volume,setVolume]=useState(55);
 const [adminToken]=useState(new URLSearchParams(location.search).get('admin')||'');
 const [adminVideo,setAdminVideo]=useState('');const [adminZone,setAdminZone]=useState('DJ Stage');const [adminPlay,setAdminPlay]=useState(true);
 const [speakers,setSpeakers]=useState<string[]>([]);
 const roomRef=useRef<Room|null>(null);const videoFrame=useRef<HTMLIFrameElement>(null);const serverOffset=useRef(0);
 const [chatOpen,setChatOpen]=useState(true);
 const updateVideoState=useCallback((key:string,v:any)=>{serverOffset.current=(Number(v.serverNow)||Date.now())-Date.now();setVideo(old=>{const next={videoId:v.videoId,startedAt:v.startedAt,isPlaying:v.isPlaying,seekSeconds:v.seekSeconds||0,serverNow:v.serverNow||Date.now()};const prev=old[key];if(prev&&prev.videoId===next.videoId&&prev.startedAt===next.startedAt&&prev.isPlaying===next.isPlaying&&prev.seekSeconds===next.seekSeconds)return old;return {...old,[key]:next};});},[]);


 useEffect(()=>{let alive=true;const client=new Client(SERVER);client.joinOrCreate('party_room',{name,characterId:'avatar-'+(Math.floor(Math.random()*5)+1)}).then(r=>{
   if(!alive){r.leave();return;}roomRef.current=r;setRoom(r);setMyId(r.sessionId);setLoading(false);setOnline(r.state.onlineCount||1);
   r.state.listen('onlineCount',(v:number)=>setOnline(v));
   r.state.videos.forEach((v:VideoData,key:string)=>updateVideoState(key,v));
   r.state.videos.onAdd((v:VideoData,key:string)=>updateVideoState(key,v));
   r.state.videos.onChange((v:VideoData,key:string)=>updateVideoState(key,v));
   r.onMessage('chat',(m:ChatLine)=>setChat(old=>[...old.slice(-79),m]));
   r.onMessage('shoutout',(m:any)=>setShoutouts(old=>[m,...old].slice(0,8)));
   r.onMessage('video:update',(m:any)=>updateVideoState(m.zone,m));
   r.onLeave(()=>{setReconnecting(true);setRoom(null);setTimeout(()=>{if(alive)location.reload();},1800);});
 }).catch(err=>{console.error(err);setLoading(false);setReconnecting(true);});
 return()=>{alive=false;roomRef.current?.leave();};
 },[]);
 useEffect(()=>{const fn=()=>setMobileMode(window.innerWidth<700);window.addEventListener('resize',fn);return()=>window.removeEventListener('resize',fn);},[]);
 const moveZone=(next:string)=>{if(!roomRef.current)return;setZone(next);roomRef.current.send('zone',{zone:next});if(next!=='Campfire')leaveVoice();};
 const sendChat=()=>{if(!chatText.trim()||muted||!roomRef.current)return;roomRef.current.send('chat',{message:chatText});setChatText('');};
 const postShout=()=>{if(!shout.trim()||!roomRef.current)return;roomRef.current.send('shoutout',{message:shout});setShout('');};
 const leaveVoice=useCallback(async()=>{if(voice){await voice.disconnect();setVoice(null);}setVoiceOn(false);setVoiceMuted(false);},[voice]);
 const enableVoice=async()=>{if(zone!=='Campfire'||voiceOn||!roomRef.current)return;try{const response=await fetch(`${API}/api/livekit-token`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({zone,identity:roomRef.current.sessionId,name})});if(!response.ok)throw new Error((await response.json()).error||'Voice unavailable');const data=await response.json();const live=new VoiceRoom();live.on(RoomEvent.ActiveSpeakersChanged,(participants)=>setSpeakers(participants.map(p=>p.identity)));await live.connect(data.url,data.token);const track=await createLocalAudioTrack();await live.localParticipant.publishTrack(track);setVoice(live);setVoiceOn(true);}catch(e:any){alert(e.message||'Could not join voice.');}};
 const toggleVoiceMute=async()=>{if(!voice)return;const next=!voiceMuted;await voice.localParticipant.setMicrophoneEnabled(!next);setVoiceMuted(next);};
 const adminSend=()=>{const existing=video[adminZone];const seekSeconds=existing?(existing.isPlaying?Math.max(0,(Date.now()+serverOffset.current-existing.startedAt)/1000):existing.seekSeconds||0):0;roomRef.current?.send('admin:video',{token:adminToken,zone:adminZone,videoId:adminVideo,isPlaying:adminPlay,seekSeconds:adminVideo?0:seekSeconds});};
 useEffect(()=>{const frame=videoFrame.current;if(frame?.contentWindow)frame.contentWindow.postMessage(JSON.stringify({event:'command',func:'setVolume',args:[volume]}),'*');},[volume,video,zone]);
 const currentVideo=video[zone];const seek=currentVideo?.isPlaying?Math.max(0,(Date.now()+serverOffset.current-currentVideo.startedAt)/1000):currentVideo?.seekSeconds||0;
 const isMediaZone=zone==='DJ Stage'||zone==='Cinema';
 return <main className="app">
  <header className="topbar"><div className="brand"><div className="brand-mark"><Gamepad2 size={21}/></div><div><b>PARTY WORLD</b><small>3D SOCIAL HANGOUT</small></div></div><div className="online-pill"><span className="live-dot"/><Users size={16}/>{online} online</div><button className="icon-btn" onClick={()=>setChatOpen(!chatOpen)} title="Toggle chat"><MessageCircle/></button></header>
  {loading?<div className="loading"><div className="loader"/><h2>Entering Party World…</h2><p>Connecting to the realtime server</p></div>:<div className="layout">
   <section className="main-stage"><World room={room!} myId={myId} zone={zone} mobileMode={mobileMode} speakers={speakers}/>
    {reconnecting&&<div className="reconnect"><div className="loader small"/> Connection lost. Reconnecting…</div>}
    {zone==='Campfire'&&<div className="voice-card"><div><Radio size={17}/><b>Campfire voice</b><small>{voiceOn?'Connected to campfire-main':'Spatial voice · Join when ready'}</small></div>{!voiceOn?<button className="primary" onClick={enableVoice}><Mic size={16}/> Enable Mic</button>:<div className="voice-actions"><button className="round" onClick={toggleVoiceMute}>{voiceMuted?<MicOff/>:<Mic/>}</button><button className="round" onClick={leaveVoice}><LogOut/></button></div>}</div>}
    {isMediaZone&&<div className="media-card"><div className="media-head"><div><Music2 size={18}/><b>{zone==='DJ Stage'?'DJ Stage':'Cinema Room'}</b><small>Synced YouTube playback</small></div><div className="volume"><Volume2 size={16}/><input type="range" min="0" max="100" value={volume} onChange={e=>setVolume(Number(e.target.value))}/></div></div>{currentVideo?.videoId?<iframe ref={videoFrame} title="Synced YouTube" src={`https://www.youtube-nocookie.com/embed/${currentVideo.videoId}?autoplay=${currentVideo.isPlaying?1:0}&start=${Math.floor(seek)}&controls=1&enablejsapi=1&origin=${encodeURIComponent(location.origin)}`} allow="autoplay; encrypted-media; picture-in-picture" onLoad={()=>videoFrame.current?.contentWindow?.postMessage(JSON.stringify({event:"command",func:"setVolume",args:[volume]}),"*")} allowFullScreen/>:<div className="video-placeholder">Waiting for the admin to select a video…</div>}<small className="sync-note">{currentVideo?.isPlaying?'Playing · synced from server timestamp':'Playback paused by admin'}</small></div>}
   </section>
   {chatOpen&&<aside className="chat-panel"><div className="panel-title"><div><MessageCircle size={17}/><b>Public chat</b></div><span>Everyone</span></div><div className="chat-feed">{chat.filter(m=>!blocked.includes(m.sessionId)).map(m=><div className="chat-line" key={m.id}><div className="chat-meta"><b>{m.name}</b><time>{new Date(m.time).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}</time><button title="Block player" onClick={()=>setBlocked(b=>[...b,m.sessionId])}><Shield size={12}/></button></div><p>{m.message}</p></div>)}</div><div className="chat-compose"><input value={chatText} maxLength={180} disabled={muted} onChange={e=>setChatText(e.target.value)} onKeyDown={e=>e.key==='Enter'&&sendChat()} placeholder={muted?'You are muted':'Message everyone…'}/><button className="send" onClick={sendChat} disabled={muted}><Send size={16}/></button></div><div className="chat-foot"><button onClick={()=>setMuted(!muted)}>{muted?<MicOff size={13}/>:<Mic size={13}/>} {muted?'Unmute chat':'Mute chat'}</button><span>Be kind. Keep it friendly.</span></div></aside>}
  </div>}
  <nav className="bottom-nav">{ZONES.map((z,i)=><button key={z} className={zone===z?'active':''} onClick={()=>moveZone(z)}><span>{['◈','♨','▣','♧','♫'][i]}</span>{z}</button>)}</nav>
  <div className="shoutout"><div className="shout-title"><Music2 size={15}/> DJ SHOUTOUT BOARD</div><div className="shout-list">{shoutouts.length?shoutouts.map((s,i)=><span key={i}><b>{s.name}:</b> {s.message}</span>):<span className="muted">Drop a message for the party…</span>}</div><div className="shout-compose"><input value={shout} onChange={e=>setShout(e.target.value)} maxLength={90} placeholder="One short shoutout (once per visit)"/><button onClick={postShout}>Post</button></div></div>
  {adminToken&&<div className="admin-panel"><b>Admin · Video control</b><select value={adminZone} onChange={e=>setAdminZone(e.target.value)}><option>DJ Stage</option><option>Cinema</option></select><input value={adminVideo} onChange={e=>setAdminVideo(e.target.value)} placeholder="YouTube video ID (11 chars)"/><label><input type="checkbox" checked={adminPlay} onChange={e=>setAdminPlay(e.target.checked)}/> Playing</label><button onClick={adminSend}>Update zone video</button></div>}
  <div className="mobile-mode"><label><input type="checkbox" checked={mobileMode} onChange={e=>setMobileMode(e.target.checked)}/> Mobile performance mode</label></div>
 </main>;
}
