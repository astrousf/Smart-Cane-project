import { handleVision } from '../lib/vision.mjs';
export default async function handler(req,res){
 res.setHeader('Cache-Control','private, no-store');res.setHeader('Vary','Authorization');res.setHeader('Allow','GET, POST');
 const r=await handleVision({method:req.method,authorization:req.headers.authorization,body:req.body});
 return res.status(r.status).json(r.body);
}
