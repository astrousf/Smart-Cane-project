import { handleTelemetry } from '../lib/telemetry.mjs';
export default async function handler(req,res) {
  res.setHeader('Cache-Control','private, no-store');
  res.setHeader('Vary','Authorization');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Allow','GET, POST');
  const reply=await handleTelemetry({method:req.method, authorization:req.headers.authorization,url:req.url,body:req.body});
  return res.status(reply.status).json(reply.body);
}
