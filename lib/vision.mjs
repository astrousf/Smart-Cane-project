import { createHash,timingSafeEqual } from 'node:crypto';
const digest=x=>createHash('sha256').update(x).digest();
const resp=(status,body)=>({status,body});
const labels=new Set(['aeroplane','bicycle','bird','boat','bottle','bus','car','cat','chair','cow','diningtable','dog','horse','motorbike','person','pottedplant','sheep','sofa','train','tvmonitor']);
export async function handleVision({method,authorization,body},env=process.env,request=fetch){
 if(!['POST','GET'].includes(method))return resp(405,{error:'Method not allowed'});
 const token=typeof authorization==='string'?/^Bearer ([^\s]+)$/i.exec(authorization)?.[1]:null;
 if(!token)return resp(401,{error:'Bearer authentication required'});
 const {PI_API_KEY,SUPABASE_URL,SUPABASE_SERVICE_ROLE_KEY,SUPABASE_ANON_KEY,DASHBOARD_USER_IDS}=env;
 if(!PI_API_KEY||!SUPABASE_URL||!SUPABASE_SERVICE_ROLE_KEY||!SUPABASE_ANON_KEY||!DASHBOARD_USER_IDS)return resp(503,{error:'Vision configuration incomplete'});
 const root=SUPABASE_URL.replace(/\/$/,'');
 const api=root+'/rest/v1/smart_cane_vision';
 const headers={apikey:SUPABASE_SERVICE_ROLE_KEY,'Content-Type':'application/json'};
 try{
 if(method==='POST'){
  if(!timingSafeEqual(digest(token),digest(PI_API_KEY)))return resp(401,{error:'Unauthorized Pi'});
  let data;
  try{const raw=typeof body==='string'?body:JSON.stringify(body);if(!raw||Buffer.byteLength(raw)>400000)return resp(400,{error:'Invalid payload size'});data=JSON.parse(raw);}catch{return resp(400,{error:'Invalid JSON'});}
  if(data?.device_id!=='smart-cane-pi-01'||!Array.isArray(data.objects)||data.objects.length>20||typeof data.image!=='string'||data.image.length>350000||!/^[A-Za-z0-9+/]+={0,2}$/.test(data.image))return resp(422,{error:'Invalid camera data'});
  const jpeg=Buffer.from(data.image,'base64');
  if(jpeg.length<4||jpeg[0]!==255||jpeg[1]!==216||jpeg.at(-2)!==255||jpeg.at(-1)!==217)return resp(422,{error:'JPEG required'});
  if(data.objects.some(x=>!x||!labels.has(x.label)||typeof x.confidence!=='number'||!Number.isFinite(x.confidence)||x.confidence<0||x.confidence>1))return resp(422,{error:'Invalid object detection'});
  const row={device_id:'smart-cane-pi-01',image:data.image,objects:data.objects.map(x=>({label:x.label,confidence:x.confidence})),received_at:new Date().toISOString()};
  const result=await request(api+'?on_conflict=device_id',{method:'POST',headers:{...headers,Prefer:'resolution=merge-duplicates,return=minimal'},body:JSON.stringify(row),signal:AbortSignal.timeout(8000)});
  if(!result.ok)throw Error('Vision storage failed');return resp(200,{ok:true,received_at:row.received_at});
 }
 const auth=await request(root+'/auth/v1/user',{headers:{apikey:SUPABASE_ANON_KEY,Authorization:'Bearer '+token},signal:AbortSignal.timeout(8000)});
 if(!auth.ok)return resp(auth.status===401||auth.status===403?401:503,{error:'Dashboard authorization failed'});
 const user=await auth.json();
 if(!DASHBOARD_USER_IDS.split(',').map(x=>x.trim()).includes(user.id))return resp(403,{error:'Dashboard access denied'});
 const result=await request(api+'?device_id=eq.smart-cane-pi-01&select=*&limit=1',{headers,cache:'no-store',signal:AbortSignal.timeout(8000)});
 if(!result.ok)throw Error('Vision query failed');const [latest=null]=await result.json();
 const age=latest?Math.max(0,Date.now()-Date.parse(latest.received_at)):null;
 return resp(200,{latest,status:!latest?'waiting':age>20000?'offline':'online',age_ms:age,source:latest?'live':null});
 }catch{return resp(503,{error:'Vision service unavailable'});}
}
