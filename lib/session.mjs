export async function signIn(body,env=process.env,request=fetch){
  const {SUPABASE_URL,SUPABASE_ANON_KEY,DASHBOARD_USER_IDS}=env;
  if(!SUPABASE_URL||!SUPABASE_ANON_KEY||!DASHBOARD_USER_IDS)return {status:503,body:{error:'Dashboard authentication is not configured'}};
  let credentials;
  try{const raw=typeof body==='string'?body:JSON.stringify(body);if(!raw||Buffer.byteLength(raw)>4096)throw Error();credentials=JSON.parse(raw);}catch{return {status:400,body:{error:'Invalid request'}};}
  if(typeof credentials?.email!=='string'||typeof credentials?.password!=='string'||!credentials.email||!credentials.password)return {status:400,body:{error:'Email and password required'}};
  try{
    const result=await request(SUPABASE_URL.replace(/\/$/,'')+'/auth/v1/token?grant_type=password',{method:'POST',headers:{apikey:SUPABASE_ANON_KEY,'Content-Type':'application/json'},body:JSON.stringify({email:credentials.email,password:credentials.password}),signal:AbortSignal.timeout(8000)});
    if(!result.ok)return {status:result.status===429?429:result.status>=500?503:401,body:{error:'Unable to sign in'}};
    const session=await result.json();
    if(!session.user?.id||!DASHBOARD_USER_IDS.split(',').map(v=>v.trim()).includes(session.user.id))return {status:403,body:{error:'Dashboard access denied'}};
    if(typeof session.access_token!=='string')return {status:503,body:{error:'Invalid authentication response'}};
    return {status:200,body:{access_token:session.access_token,expires_in:session.expires_in,email:session.user.email}};
  }catch{return {status:503,body:{error:'Authentication service unavailable'}};}
}
