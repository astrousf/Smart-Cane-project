const $=id=>document.getElementById(id);
let activeToken='', running=false;
const clearImage=()=>{$('vision-image').hidden=true;$('vision-image').removeAttribute('src');$('vision-placeholder').hidden=false;};
function showObjects(target,objects,empty){
 const box=$(target);box.replaceChildren();
 if(!objects.length){const p=document.createElement('p');p.className='muted';p.textContent=empty;box.append(p);return;}
 for(const obj of objects){const row=document.createElement('div');row.className='alert';const text=document.createElement('div');const name=document.createElement('h3');name.textContent=obj.label.charAt(0).toUpperCase()+obj.label.slice(1);const confidence=document.createElement('p');confidence.textContent='AI confidence: '+Math.round(obj.confidence*100)+'%';text.append(name,confidence);row.append(text);box.append(row);}
}
function renderVision(data,message){
 const row=data?.latest;const online=data?.status==='online';
 $('vision-state').textContent=online?'Live':data?.status==='offline'?'Offline':'Waiting';
 $('vision-state').className='pill '+(online?'online':data?.status==='offline'?'danger':'neutral');
 $('vision-overview').textContent=online?'Connected · live camera and AI':message;
 $('vision-time').textContent=row?.received_at?'Last received: '+new Date(row.received_at).toLocaleString():'No image received.';
 if(online&&row?.image){$('vision-image').src='data:image/jpeg;base64,'+row.image;$('vision-image').hidden=false;$('vision-placeholder').hidden=true;}
 else{clearImage();$('vision-message').textContent=message;}
 const objects=online&&Array.isArray(row?.objects)?row.objects:[];
 $('vision-count').textContent=objects.length+' objects';
 const empty=online?'No objects detected by this model.':'No current AI results.';
 showObjects('vision-objects',objects,empty);showObjects('vision-activity',objects,empty);showObjects('vision-overview-objects',objects,empty);
}
async function update(){
 const token=sessionStorage.getItem('cane-token')||'';
 if(!token){activeToken='';renderVision(null,'Sign in to receive camera telemetry.');return;}
 if(running)return;running=true;activeToken=token;
 try{
  const res=await fetch('/api/vision',{headers:{Authorization:'Bearer '+token},cache:'no-store',signal:AbortSignal.timeout(12000)});
  if(sessionStorage.getItem('cane-token')!==token)return;
  if(!res.ok)throw Error('Vision API HTTP '+res.status);
  const data=await res.json();
  if(sessionStorage.getItem('cane-token')!==token)return;
  renderVision(data,data.status==='offline'?'Raspberry Pi offline; last image is stale.':'Waiting for Raspberry Pi camera.');
 }catch(e){if(sessionStorage.getItem('cane-token')===token)renderVision(null,e.message);}
 finally{running=false;}
}
update();setInterval(update,3000);
document.getElementById('signout').addEventListener('click',()=>{activeToken='';renderVision(null,'Sign in to receive camera telemetry.');});
