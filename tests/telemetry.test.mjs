import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {handleTelemetry} from '../lib/telemetry.mjs';
const env={SUPABASE_URL:'https://example.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'server',SUPABASE_ANON_KEY:'anon',DEVICE_API_KEY:'device',DASHBOARD_USER_IDS:'allowed'};
const sample=JSON.parse(readFileSync(new URL('../examples/telemetry.json',import.meta.url)));
const row={...sample,id:1,source:'live',received_at:new Date().toISOString()};
const json=(v,status=200)=>new Response(JSON.stringify(v),{status});
const mock=async(url,options)=>{
 if(url.includes('/auth/'))return json({id:options.headers.Authorization==='Bearer admin'?'allowed':'other'});
 if(options.method==='POST'){
  assert.equal(JSON.parse(options.body).source,'live');
  assert.equal(JSON.parse(options.body).ultrasonic_2,null);
  return json([row],201);
 }
 return json([row]);
};
const post=(body=sample,token='device',request=mock)=>handleTelemetry({method:'POST',authorization:'Bearer '+token,body},env,request);
const get=(token='admin',request=mock)=>handleTelemetry({method:'GET',authorization:'Bearer '+token,url:'/api/telemetry?limit=10'},env,request);
test('POST stores nullable readings and forces live source',async()=>assert.equal((await post({...sample,source:'simulated'})).status,200));
test('rejects incorrect device key',async()=>assert.equal((await post(sample,'wrong')).status,401));
test('rejects negative distance and missing fields',async()=>{
 assert.equal((await post({...sample,ultrasonic_1:-1})).status,422);
 const {wifi_rssi,...missing}=sample;
 assert.equal((await post(missing)).status,422);
});
test('database failure is not success',async()=>assert.equal((await post(sample,'device',async()=>json({},500))).status,503));
test('GET returns latest and history for allowlisted user',async()=>{
 const result=await get();assert.equal(result.status,200);assert.equal(result.body.latest.id,1);assert.equal(result.body.status,'online');
});
test('GET rejects nonallowlisted users',async()=>assert.equal((await get('other')).status,403));
test('GET rejects no bearer',async()=>assert.equal((await handleTelemetry({method:'GET'},env,mock)).status,401));
test('GET empty and stale states',async()=>{
 const makeRequest=rows=>async url=>url.includes('/auth/')?json({id:'allowed'}):json(rows);
 assert.equal((await get('admin',makeRequest([]))).body.status,'waiting');
 assert.equal((await get('admin',makeRequest([{...row,received_at:'2020-01-01T00:00:00Z'}]))).body.status,'offline');
});
