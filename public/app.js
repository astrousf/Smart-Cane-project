const $=id=>document.getElementById(id);
const titles={overview:['Overview','Monitor cane telemetry, sensor activity and safety alerts.'],sensors:['Sensors','Inspect individual sensor readings and hardware statuses.'],activity:['Activity & alerts','Review active warnings and recent telemetry history.'],camera:['Camera','View an optional camera feed from the Raspberry Pi.'],settings:['Settings','Manage dashboard access and review device configuration.']};
let mode='live', token=sessionStorage.getItem('cane-token')||'', email=sessionStorage.getItem('cane-email')||'', page='overview', data={latest:null,history:[],status:'waiting',source:null}, pollTimer, controller, cameraTimer, requestVersion=0, errorMessage='';
const labels=['Ultrasonic 1','Ultrasonic 2','Ultrasonic 3'];
const display=(v,dec=1)=>v===null||v===undefined?'—':Number(v).toFixed(dec);
const when=v=>v?new Date(v).toLocaleTimeString([],{hour12:false}):'—';
const bool=v=>v===true?'Active':v===false?'Inactive':'Unknown';
const activeRow=()=>data.status==='online'||mode==='demo'?data.latest:null;
function el(tag,cls,txt){const e=document.createElement(tag);if(cls)e.className=cls;if(txt!==undefined)e.textContent=txt;return e;}
function fill(id,children){$(id).replaceChildren(...children);}
function pill(id,label,cls='neutral'){$(id).textContent=label;$(id).className='pill '+cls;}
function statusAlerts(row){
 if(errorMessage&&mode==='live')return [{title:'Unable to retrieve live telemetry',desc:errorMessage,type:'danger'}];
 if(mode==='live'&&data.status==='offline')return [{title:'Cane offline',desc:'Last reading is older than 15 seconds. Current sensor state is unknown.',type:'danger'}];
 if(!row)return [];
 const a=[];
 if(row.water_detected)a.push({title:'Water detected',desc:'Water sensor exceeded its configured threshold.',type:'warning'});
 if(row.abnormal_tilt)a.push({title:'Abnormal tilt detected',desc:'MPU6050 reported an unusual cane angle.',type:'danger'});
 for(let i=1;i<=3;i++){const v=row['ultrasonic_'+i];if(v!==null&&v!==undefined&&v<=150)a.push({title:'Obstacle · Sensor '+i,desc:display(v)+' cm away'+(v<=20?' — critical proximity':''),type:v<=20?'danger':'warning'});}
 if(!row.mpu_connected)a.push({title:'MPU6050 unavailable',desc:'No verified orientation reading.',type:'warning'});
 const missing=[1,2,3].filter(i=>row['ultrasonic_'+i]==null);
 if(missing.length)a.push({title:'Ultrasonic reading unavailable',desc:'No echo from sensor '+missing.join(', ')+'. This does not mean the path is clear.',type:'warning'});
 return a;
}
function sensorCards(row){return labels.map((label,i)=>{
 const v=row?.['ultrasonic_'+(i+1)]??null;
 const card=el('article','sensor-card');const top=el('div','sensor-top');const title=el('div','sensor-title');title.append(el('span','sensor-icon','◉'),el('span','',label));
 const st=v==null?'Unavailable':v<=20?'Critical':v<=150?'Nearby':'Echo received';
 top.append(title,el('span','pill '+(v==null?'neutral':v<=20?'danger':v<=150?'warning':'online'),st));
 const val=el('div','big-number',display(v));val.append(el('small','',' cm'));
 const track=el('div','distance-track');const bar=el('div');bar.style.width=(v==null?0:Math.min(100,v/400*100))+'%';track.append(bar);
 card.append(top,val,track,el('p','muted',v==null?'No current distance reading':'Measured distance'));return card;
 });}
function hardwareCards(row){return [['◈','MPU6050',row?row.mpu_connected?'Connected':'Unavailable':'Unknown'],['♪','Buzzer',bool(row?.buzzer_active)],['≈','Vibration motor 1',bool(row?.vibration_motor_1)],['≈','Vibration motor 2',row?.vibration_motor_2?'Active':'Not reported active']].map(([icon,name,state])=>{const c=el('article','hardware-card');const body=el('div');body.append(el('strong','',name),el('small','mini-state '+(!['Connected','Active'].includes(state)?'off':''),state));c.append(el('span','sensor-icon',icon),body);return c;});}
function alertElements(alerts,limited=false){
 if(!alerts.length){const x=el('div','empty-panel');x.append(el('span','','◎'),el('h3','',activeRow()?'No active alerts reported':'Waiting for readings'),el('p','',activeRow()?'Continue using normal mobility precautions.':'No current sensor data available.'));return [x];}
 return (limited?alerts.slice(0,4):alerts).map(a=>{const item=el('div','alert '+a.type);const text=el('div');text.append(el('h3','',a.title),el('p','',a.desc));item.append(el('span','alert-icon',a.type==='danger'?'!':'△'),text);return item;});
}
function listRows(items){return items.map(([label,value])=>{const d=el('div');d.append(el('span','',label),el('strong','',value));return d;});}
function tableRows(){if(!data.history.length){const tr=el('tr');const td=el('td','','No telemetry stored yet.');td.colSpan=7;tr.append(td);return [tr];}
 return data.history.slice(0,100).map(r=>{const tr=el('tr');const fields=[when(r.received_at),...Array.from({length:3},(_,i)=>r['ultrasonic_'+(i+1)]==null?'—':display(r['ultrasonic_'+(i+1)])+' cm'),r.water_detected?'Detected':'No alert',r.tilt_angle==null?'—':display(r.tilt_angle)+'°',r.buzzer_active?'On':'Off'];for(const v of fields)tr.append(el('td','',v));return tr;});}
function drawChart(){
 const canvas=$('chart'),box=canvas.getBoundingClientRect();if(!box.width||!box.height)return;const dpr=window.devicePixelRatio||1;canvas.width=box.width*dpr;canvas.height=box.height*dpr;
 const ctx=canvas.getContext('2d');ctx.scale(dpr,dpr);const w=box.width,h=box.height,l=37,r=10,t=12,b=25;
 const history=[...data.history].reverse();const values=history.flatMap(x=>[x.ultrasonic_1,x.ultrasonic_2,x.ultrasonic_3]).filter(x=>typeof x==='number');
 $('chart-empty').hidden=values.length>0;if(!values.length)return;
 const max=Math.max(100,Math.ceil(Math.max(...values)/100)*100);ctx.font='10px system-ui';ctx.fillStyle='#647584';ctx.strokeStyle='#dce4ea';ctx.lineWidth=1;
 for(let i=0;i<=4;i++){const y=t+(h-t-b)*i/4;ctx.beginPath();ctx.moveTo(l,y);ctx.lineTo(w-r,y);ctx.stroke();ctx.fillText(Math.round(max*(1-i/4)),0,y+3);}
 const colors=['#087b71','#4580c4','#d9963f'];
 for(let j=1;j<=3;j++){ctx.strokeStyle=colors[j-1];ctx.fillStyle=colors[j-1];ctx.lineWidth=2;ctx.beginPath();let pen=false,points=[];
 for(let i=0;i<history.length;i++){const v=history[i]['ultrasonic_'+j];if(typeof v!=='number'){pen=false;continue;}const x=l+(w-l-r)*(history.length===1?.5:i/(history.length-1)),y=t+(h-t-b)*(1-v/max);if(pen)ctx.lineTo(x,y);else ctx.moveTo(x,y);pen=true;points.push([x,y]);}ctx.stroke();for(const [x,y] of points){ctx.beginPath();ctx.arc(x,y,2,0,Math.PI*2);ctx.fill();}}
 ctx.fillStyle='#647584';ctx.fillText(when(history[0]?.received_at),l,h-6);ctx.textAlign='right';ctx.fillText(when(history.at(-1)?.received_at),w-r,h-6);
}
function render(){
 const row=activeRow(),last=data.latest, demo=mode==='demo', online=!!row, alerts=statusAlerts(row), valid=row?[row.ultrasonic_1,row.ultrasonic_2,row.ultrasonic_3].filter(x=>typeof x==='number'):[];
 const nearest=valid.length?Math.min(...valid):null;
 const state=demo?'Simulated readings':errorMessage?'Connection error':data.status==='offline'?'Device offline':online?'Device connected':token?'Waiting for device':'Awaiting connection';
 $('device-status').textContent=state;$('status-orb').className='status-orb '+(online?'online':data.status==='offline'||errorMessage?'danger':'');
 $('status-detail').textContent=demo?'Demo data only — no hardware connected.':online?'Receiving telemetry from the ESP32.':data.status==='offline'?'Current readings unavailable; last received timestamp shown.':'No verified current readings.';
 pill('connection',demo?'SIMULATED':online?'Live · online':data.status==='offline'?'Offline':errorMessage?'Error':token?'Waiting':'Not connected',demo?'demo':online?'online':errorMessage||data.status==='offline'?'danger':'neutral');
 const notice=$('notice');notice.className='notice '+(demo?'demo':errorMessage?'error':'');notice.textContent=demo?'SIMULATED DATA — values are generated locally and never stored in the live database.':errorMessage?errorMessage:online?'LIVE DATA — authenticated ESP32 telemetry.':data.status==='offline'?'Device offline. Sensor readings are not current.':token?'Signed in. Waiting for ESP32 telemetry.':'Sign in to receive real device telemetry, or choose Demo mode to explore the dashboard.';
 $('last-received').textContent=when(last?.received_at);$('hero-rssi').textContent=row?.wifi_rssi==null?'—':row.wifi_rssi+' dBm';$('nearest').textContent=display(nearest);$('nearest-detail').textContent=nearest==null?'No verified distance reading':nearest<=150?'Obstacle within warning range':'Echo beyond warning range';$('distance-fill').style.width=(nearest==null?0:Math.min(100,nearest/400*100))+'%';
 fill('distance-cards',sensorCards(row));fill('sensor-cards',sensorCards(row));fill('hardware-overview',hardwareCards(row));fill('hardware-sensors',hardwareCards(row));
 pill('chart-source',demo?'SIMULATED':data.history.length?'LIVE HISTORY':'No data',demo?'demo':'neutral');pill('history-source',demo?'SIMULATED':data.history.length?'LIVE HISTORY':'No data',demo?'demo':'neutral');
 fill('alerts-preview',alertElements(alerts,true));fill('alerts-all',alertElements(alerts));pill('alert-total',alerts.length+' active',alerts.length?'warning':'neutral');$('navcount').hidden=!alerts.length;$('navcount').textContent=alerts.length;
 fill('motion-values',listRows([['Acceleration X',display(row?.accel_x,3)+' g'],['Acceleration Y',display(row?.accel_y,3)+' g'],['Acceleration Z',display(row?.accel_z,3)+' g'],['Tilt angle',display(row?.tilt_angle)+'°'],['Abnormal tilt',row?row.abnormal_tilt?'Detected':'Not reported':'Unknown']]));
 pill('mpu-state',row?row.mpu_connected?'Connected':'Unavailable':'Unknown',row?.mpu_connected?'online':'neutral');
 $('water-value').textContent=display(row?.water_value,0);$('water-fill').style.width=(row?.water_value!=null?row.water_value/4095*100:0)+'%';pill('water-state',row?row.water_detected?'Detected':'No alert':'Unknown',row?.water_detected?'warning':'neutral');
 fill('diagnostics',listRows([['Wi-Fi RSSI',row?.wifi_rssi!=null?row.wifi_rssi+' dBm':'—'],['Uptime',row?.uptime_ms!=null?Math.floor(row.uptime_ms/1000)+' seconds':'—'],['Device timestamp',last?.timestamp||'—'],['Server received',last?.received_at?new Date(last.received_at).toLocaleString():'—']]));
 fill('history',tableRows());$('footer-source').textContent=demo?'SIMULATED · demonstration only':'Live data mode';$('settings-source').textContent=demo?'Simulated':'Live';$('account').textContent=token?(email||'Authorized user'):'Signed out';$('login-open').hidden=!!token;$('signout').hidden=!token;$('settings-login').hidden=!!token;
 $('mode-live').classList.toggle('selected',!demo);$('mode-demo').classList.toggle('selected',demo);$('mode-live').setAttribute('aria-pressed',String(!demo));$('mode-demo').setAttribute('aria-pressed',String(demo));
 drawChart();
}
let demoTick=0;
function generateDemo(){
 demoTick++;const now=new Date().toISOString(),v=90+Math.round(65*Math.sin(demoTick/4));
 const row={id:demoTick,device_id:'demo-only',source:'simulated',received_at:now,timestamp:now,ultrasonic_1:v,ultrasonic_2:180+Math.round(40*Math.sin(demoTick/7)),ultrasonic_3:demoTick%12<3?null:210+Math.round(25*Math.cos(demoTick/3)),accel_x:.12,accel_y:.04,accel_z:.99,tilt_angle:7+Math.round(4*Math.sin(demoTick/5)),mpu_connected:true,water_value:demoTick%13===0?620:160,water_detected:demoTick%13===0,abnormal_tilt:false,buzzer_active:v<=150,vibration_motor_1:v<=150,vibration_motor_2:false,wifi_rssi:-61,uptime_ms:demoTick*3000};
 data={latest:row,history:[row,...data.history].slice(0,100),status:'online',source:'simulated'};
}
function stopPolling(){clearTimeout(pollTimer);controller?.abort();requestVersion++;}
async function poll(){
 const version=requestVersion;
 if(mode==='demo'){generateDemo();render();pollTimer=setTimeout(poll,3000);return;}
 if(!token){render();return;}
 controller=new AbortController();const own=controller;
 try{
 const response=await fetch('/api/telemetry?limit=100',{headers:{Authorization:'Bearer '+token},cache:'no-store',signal:own.signal});
 if(version!==requestVersion)return;
 if(response.status===401||response.status===403){signOut('Session expired or access denied. Please sign in again.');return;}
 if(!response.ok)throw Error('Telemetry service returned HTTP '+response.status+'. Verify Vercel and Supabase settings.');
 const payload=await response.json();if(version!==requestVersion)return;data=payload;errorMessage='';
 }catch(e){if(version!==requestVersion||e.name==='AbortError')return;errorMessage=e.message||'Unable to reach the server.';data={...data,status:'offline'};}
 render();if(version===requestVersion)pollTimer=setTimeout(poll,3000);
}
function setMode(value){stopPolling();mode=value;data={latest:null,history:[],status:'waiting',source:null};errorMessage='';render();poll();}
function signOut(message=''){stopPolling();token='';email='';sessionStorage.removeItem('cane-token');sessionStorage.removeItem('cane-email');mode='live';data={latest:null,history:[],status:'waiting',source:null};errorMessage=message;render();}
function route(){page=location.hash.slice(1);if(!Object.hasOwn(titles,page))page='overview';for(const id of Object.keys(titles)){$('page-'+id).hidden=id!==page;const nav=document.querySelector('[data-page="'+id+'"]');nav.classList.toggle('active',id===page);if(id===page)nav.setAttribute('aria-current','page');else nav.removeAttribute('aria-current');}
 $('crumb').textContent=titles[page][0];$('page-title').textContent=titles[page][0];$('page-description').textContent=titles[page][1];if(page==='overview')requestAnimationFrame(drawChart);
}
window.addEventListener('hashchange',route);window.addEventListener('resize',drawChart);
$('mode-live').addEventListener('click',()=>{if(mode!=='live')setMode('live');});$('mode-demo').addEventListener('click',()=>{if(mode!=='demo')setMode('demo');});
const showLogin=()=>{$('login-error').textContent='';$('login-dialog').showModal();$('email').focus();};
$('login-open').addEventListener('click',showLogin);$('settings-login').addEventListener('click',showLogin);$('close-login').addEventListener('click',()=>$('login-dialog').close());$('signout').addEventListener('click',()=>signOut());
$('login-form').addEventListener('submit',async event=>{event.preventDefault();$('login-submit').disabled=true;$('login-error').textContent='Signing in…';try{
 const response=await fetch('/api/session',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:$('email').value,password:$('password').value})});const result=await response.json();if(!response.ok)throw Error(result.error||'Sign in failed');if(!result.access_token)throw Error('Invalid session');token=result.access_token;email=result.email||$('email').value;sessionStorage.setItem('cane-token',token);sessionStorage.setItem('cane-email',email);$('password').value='';$('login-dialog').close();setMode('live');
 }catch(e){$('login-error').textContent=e.message;}finally{$('login-submit').disabled=false;}});
$('endpoint').textContent=location.origin+'/api/telemetry';
$('copy-endpoint').addEventListener('click',async()=>{try{await navigator.clipboard.writeText($('endpoint').textContent);$('copy-result').textContent='API URL copied.';}catch{$('copy-result').textContent='Copy the URL manually.';}});
function stopCamera(){clearInterval(cameraTimer);$('camera-image').hidden=true;$('camera-image').removeAttribute('src');$('camera-placeholder').hidden=false;pill('camera-state','Not configured');$('camera-message').textContent='';}
$('camera-form').addEventListener('submit',e=>{e.preventDefault();stopCamera();let url;try{url=new URL($('camera-url').value);if(url.protocol!=='https:'||url.username||url.password)throw Error();}catch{$('camera-message').textContent='Enter an HTTPS camera URL without embedded credentials.';return;}const image=$('camera-image');image.hidden=false;$('camera-placeholder').hidden=true;pill('camera-state','Connecting');function update(){const source=new URL(url);if($('camera-mode').value==='snapshot')source.searchParams.set('_t',Date.now());image.src=source.toString();}update();if($('camera-mode').value==='snapshot')cameraTimer=setInterval(update,2000);});
$('camera-image').addEventListener('load',()=>{pill('camera-state','Feed loaded','online');$('camera-message').textContent='Image received. Camera object recognition is not connected.';});
$('camera-image').addEventListener('error',()=>{pill('camera-state','Feed unavailable','danger');$('camera-message').textContent='Could not load the camera image. Check HTTPS URL and network access.';});
$('stop-camera').addEventListener('click',stopCamera);
route();setMode('live');
