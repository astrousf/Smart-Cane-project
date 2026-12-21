import { createHash, timingSafeEqual } from 'node:crypto';

const digest = value => createHash('sha256').update(value).digest();
const sameSecret = (a,b) => typeof a === 'string' && typeof b === 'string' && timingSafeEqual(digest(a),digest(b));
const bearer = h => typeof h === 'string' ? /^Bearer ([^\s]+)$/i.exec(h)?.[1] : undefined;
const numeric = (v,min,max,integer=false) => v === null || (typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max && (!integer || Number.isInteger(v)));
const ranges = {
  ultrasonic_1:[0, 1000], ultrasonic_2:[0,1000], ultrasonic_3:[0,1000],
  accel_x:[-32,32], accel_y:[-32,32], accel_z:[-32,32], tilt_angle:[0,180],
  water_value:[0,4095,true], wifi_rssi:[-127,0,true], uptime_ms:[0,4294967295,true],
};
const flags = ['mpu_connected','water_detected','abnormal_tilt','buzzer_active','vibration_motor_1','vibration_motor_2'];
const fields = ['device_id',...Object.keys(ranges),...flags,'timestamp'];
export function validateTelemetry(data, deviceId) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return {error:'Expected a JSON object'};
  if (fields.some(k => !Object.hasOwn(data,k))) return {error:'Missing required fields', fields:fields.filter(k=>!Object.hasOwn(data,k))};
  if (data.device_id !== deviceId) return {error:'Invalid device_id'};
  for (const [k,r] of Object.entries(ranges)) {
    if (!numeric(data[k],...r) || (k === 'uptime_ms' && data[k] === null)) return {error:'Invalid '+k};
  }
  for (const k of flags) if (typeof data[k] !== 'boolean') return {error:'Invalid '+k};
  if (data.timestamp !== null && (typeof data.timestamp !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/.test(data.timestamp) || !Number.isFinite(Date.parse(data.timestamp)))) return {error:'timestamp must be UTC ISO 8601 or null'};
  if (data.mpu_connected === false && ['accel_x','accel_y','accel_z','tilt_angle'].some(k => data[k] !== null)) return {error:'Disconnected MPU readings must be null'};
  const row = Object.fromEntries(fields.map(k=>[k,data[k]]));
  return {row:{...row,source:'live'}};
}
const answer=(status,body)=>({status,body});
export async function handleTelemetry({method,authorization,url='/',body}, env=process.env, request=fetch) {
  if (!['GET','POST'].includes(method)) return answer(405,{error:'Method not allowed'});
  const token=bearer(authorization);
  if (!token) return answer(401,{error:'Bearer authentication required'});
  const {SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_ANON_KEY, DEVICE_API_KEY, DASHBOARD_USER_IDS}=env;
  const deviceId=env.DEVICE_ID||'smart-cane-01';
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY || !DEVICE_API_KEY || !SUPABASE_ANON_KEY || !DASHBOARD_USER_IDS) return answer(503,{error:'Backend configuration incomplete'});
  const root=SUPABASE_URL.replace(/\/$/,'');
  const headers={apikey:SUPABASE_SERVICE_ROLE_KEY,Authorization:'Bearer '+SUPABASE_SERVICE_ROLE_KEY,'Content-Type':'application/json'};
  const endpoint=root+'/rest/v1/smart_cane_telemetry';
  try {
    if (method==='POST') {
      if (!sameSecret(token,DEVICE_API_KEY)) return answer(401,{error:'Unauthorized device'});
      let data;
      try {
        const raw=typeof body==='string' ? body : JSON.stringify(body);
        if (!raw || Buffer.byteLength(raw)>16384) return answer(400,{error:'Missing or oversized request body'});
        data=JSON.parse(raw);
      } catch { return answer(400,{error:'Invalid JSON'}); }
      const validation=validateTelemetry(data,deviceId);
      if (validation.error) return answer(422,validation);
      const result=await request(endpoint,{method:'POST',headers:{...headers,Prefer:'return=representation'},body:JSON.stringify(validation.row),signal:AbortSignal.timeout(8000)});
      if (!result.ok) throw Error('database insert failed');
      const rows=await result.json();
      if (!rows[0]?.id) throw Error('database response incomplete');
      return answer(200,{ok:true,id:rows[0].id,received_at:rows[0].received_at,source:'live'});
    }
    const auth=await request(root+'/auth/v1/user',{headers:{apikey:SUPABASE_ANON_KEY,Authorization:'Bearer '+token},signal:AbortSignal.timeout(8000)});
    if (!auth.ok) return answer(auth.status===401||auth.status===403?401:503,{error:'Could not authorize dashboard'});
    const user=await auth.json();
    if (!DASHBOARD_USER_IDS.split(',').map(s=>s.trim()).includes(user.id)) return answer(403,{error:'Dashboard access denied'});
    const params=new URL(url,'http://localhost').searchParams;
    const limit=Number(params.get('limit')??1);
    if (!Number.isInteger(limit)||limit<1||limit>100) return answer(400,{error:'limit must be an integer from 1 to 100'});
    const query=new URLSearchParams({device_id:'eq.'+deviceId,select:'*',order:'received_at.desc,id.desc',limit:String(limit),source:'eq.live'});
    const result=await request(endpoint+'?'+query,{headers,cache:'no-store',signal:AbortSignal.timeout(8000)});
    if (!result.ok) throw Error('database query failed');
    const history=await result.json();
    const latest=history[0]??null;
    const age=latest?Math.max(0,Date.now()-Date.parse(latest.received_at)):null;
    return answer(200,{latest,history,source:latest?'live':null,status:!latest?'waiting':age>15000?'offline':'online',age_ms:age});
  } catch {
    return answer(503,{error:'Telemetry service unavailable'});
  }
}
