import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {handleTelemetry} from '../lib/telemetry.mjs';
import {signIn} from '../lib/session.mjs';
const root=resolve('public');
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.png':'image/png'};
createServer(async(req,res)=>{
 try{
 const url=new URL(req.url,'http://localhost');
 if(url.pathname==='/api/telemetry'||url.pathname==='/api/session'){
  let body='';
  for await(const part of req){body+=part;if(body.length>16384){res.writeHead(413);res.end();return;}}
  const result=url.pathname==='/api/telemetry'?await handleTelemetry({method:req.method,authorization:req.headers.authorization,url:req.url,body}):req.method==='POST'?await signIn(body):{status:405,body:{error:'Method not allowed'}};
  res.writeHead(result.status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(result.body));return;
 }
 const path=resolve(root,'.'+(url.pathname==='/'?'/index.html':url.pathname));
 if(!path.startsWith(root+'/')){res.writeHead(403);res.end();return;}
 const data=await readFile(path);res.writeHead(200,{'Content-Type':types[extname(path)]||'application/octet-stream'});res.end(data);
 }catch{res.writeHead(404);res.end('Not found');}
}).listen(process.env.PORT||3000,()=>console.log('Smart Cane running at http://localhost:'+ (process.env.PORT||3000)));
