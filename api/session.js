import {signIn} from '../lib/session.mjs';
export default async function handler(req,res){
 res.setHeader('Cache-Control','private, no-store');
 res.setHeader('Allow','POST');
 if(req.method!=='POST')return res.status(405).json({error:'Method not allowed'});
 const reply=await signIn(req.body);
 return res.status(reply.status).json(reply.body);
}
