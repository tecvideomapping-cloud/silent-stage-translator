'use strict';
const crypto=require('crypto');
const express=require('express');
const LANGUAGES=['pt-BR','en','es','fr','de','it','ja'];
const hash=v=>crypto.createHash('sha256').update(v).digest('hex');
const fail=(status,message)=>Object.assign(new Error(message),{status});
const wrap=fn=>(req,res,next)=>Promise.resolve(fn(req,res)).catch(next);
const secret=()=>crypto.randomBytes(32).toString('hex');
const clean=(v,max)=>typeof v==='string'?v.trim().slice(0,max):'';
const voice=()=> 'male_deep';

class PingPong {
 constructor({commerce,translate,synthesize,transcribe,env=process.env,clock=Date.now}){Object.assign(this,{commerce,store:commerce.store,translate,synthesize,transcribe,env,clock});}
 async allowed(customerId){
  if(this.env.PING_PONG_ENABLED!=='true')return false;
  if(String(this.env.PING_PONG_TRIAL_CUSTOMERS||'').split(',').map(v=>v.trim()).includes(customerId))return true;
  const grant=await this.store.get('pingpong_entitlement',customerId);
  return !!grant&&grant.status==='active'&&Number(grant.expiresAt)>this.clock();
 }
 async create(customer,{mode='paired',name='Você',myLanguage='pt-BR',theirLanguage='en'}={}){
  if(!await this.allowed(customer.id))throw fail(403,'O Ping-pong ainda não está liberado para esta conta.');
  if(!['paired','shared'].includes(mode)||!LANGUAGES.includes(myLanguage)||!LANGUAGES.includes(theirLanguage)||myLanguage===theirLanguage)throw fail(400,'Escolha dois idiomas diferentes e um modo válido.');
  const id=crypto.randomUUID(),token=secret(),code=crypto.randomBytes(6).toString('base64url').toUpperCase();
  const session={id,customerId:customer.id,mode,createdAt:this.clock(),expiresAt:this.clock()+2*3600000,inviteExpiresAt:this.clock()+600000,codeHash:hash(code),members:[{name:clean(name,60)||'Você',language:myLanguage,tokenHash:hash(token)},{name:'Convidado',language:theirLanguage,tokenHash:null}],messages:[],busy:null,closed:false};
  await this.store.transaction(async tx=>{
   const previous=await tx.list('pingpong',{customerId:customer.id});
   if(previous.filter(v=>!v.closed&&v.expiresAt>this.clock()).length>=3)throw fail(409,'Encerre uma conversa antes de iniciar outra.');
   for(const old of previous.filter(v=>v.expiresAt<=this.clock())){await tx.remove('pingpong',old.id);await tx.remove('pingpong_invite',old.codeHash);}
   await tx.put('pingpong',id,session);await tx.put('pingpong_invite',session.codeHash,{id:session.codeHash,sessionId:id,expiresAt:session.inviteExpiresAt});
  });
  const base=this.commerce.baseUrl?.();
  const qr=base&&mode==='paired'?await require('qrcode').toDataURL(base+'/ping-pong.html#join='+code,{width:220,margin:2}):null;
  return {id,token,code,qr,session:this.view(session,0)};
 }
 async join(code,name){
  code=clean(code,20).toUpperCase();if(!/^[A-Z0-9_-]{8}$/.test(code))throw fail(400,'Código inválido ou expirado.');
  const token=secret();
  return this.store.transaction(async tx=>{
   const invite=await tx.get('pingpong_invite',hash(code));
   if(!invite||invite.expiresAt<=this.clock())throw fail(404,'Código inválido ou expirado.');
   const s=await tx.get('pingpong',invite.sessionId);
   if(!s||s.closed||s.expiresAt<=this.clock()||s.mode!=='paired'||s.members[1].tokenHash)throw fail(409,'Este convite não está disponível.');
   s.members[1].tokenHash=hash(token);s.members[1].name=clean(name,60)||'Convidado';await tx.put('pingpong',s.id,s);await tx.remove('pingpong_invite',hash(code));
   return {id:s.id,token,session:this.view(s,1)};
  });
 }
 member(s,token){
  if(!s||s.closed||s.expiresAt<=this.clock())throw fail(410,'Conversa encerrada ou expirada.');
  if(typeof token!=='string'||!/^[a-f0-9]{64}$/.test(token))throw fail(401,'Acesso à conversa inválido.');
  const side=s.members.findIndex(m=>m.tokenHash===hash(token));if(side<0)throw fail(401,'Acesso à conversa inválido.');return side;
 }
 view(s,side){return {id:s.id,mode:s.mode,side,recognitionAvailable:!!(this.env.GROQ_API_KEY||this.env.OPENAI_API_KEY||this.env.DEEPGRAM_API_KEY),expiresAt:s.expiresAt,connected:s.mode==='shared'||!!s.members[1].tokenHash,members:s.members.map(({name,language})=>({name,language})),busy:s.busy&&s.busy.until>this.clock()?{side:s.busy.side}:null,messages:s.messages};}
 async snapshot(id,token){const s=await this.store.get('pingpong',id);return this.view(s,this.member(s,token));}
 async turn(id,token,{text,requestId,side:requestedSide,audio,mime}){
  if(typeof requestId!=='string'||!/^[a-zA-Z0-9_-]{12,80}$/.test(requestId))throw fail(400,'Identificador de fala inválido.');
  if(!audio&&(typeof text!=='string'||!text.trim()||text.length>2000))throw fail(400,'Digite uma fala de até 2.000 caracteres.');
  const reservation=secret();
  const prepared=await this.store.transaction(async tx=>{
   const s=await tx.get('pingpong',id),actor=this.member(s,token);
   if(!await this.allowed(s.customerId))throw fail(403,'Acesso ao Ping-pong indisponível.');
   const side=s.mode==='shared'&&actor===0?Number(requestedSide??0):actor;
   if(![0,1].includes(side))throw fail(400,'Interlocutor inválido.');
   if(s.mode==='paired'&&!s.members[1].tokenHash)throw fail(409,'Aguarde o outro aparelho se conectar.');
   const previous=s.messages.find(m=>m.requestId===requestId&&m.side===side);if(previous)return {previous};
   if(s.busy&&s.busy.until>this.clock())throw fail(409,'Aguarde a tradução da fala anterior.');
   s.busy={reservation,side,until:this.clock()+45000};await tx.put('pingpong',id,s);return {side,from:s.members[side].language,to:s.members[1-side].language};
  });
  if(prepared.previous)return prepared.previous;
  const started=this.clock();
  try{
   const original=audio?await this.transcribe(audio,mime,prepared.from):text.trim();
   if(!original?.trim())throw fail(422,'Não foi possível reconhecer a fala. Tente novamente ou digite o texto.');
   if(original.length>2000)throw fail(413,'A fala ficou longa demais. Divida em trechos menores.');
   const translated=await this.translate(original,prepared.from,prepared.to);
   if(!translated||typeof translated!=='string')throw fail(503,'A tradução está indisponível. Sua fala não foi enviada.');
   const message={id:crypto.randomUUID(),requestId,side:prepared.side,original,translated,sourceLanguage:prepared.from,targetLanguage:prepared.to,createdAt:this.clock(),processingMs:this.clock()-started};
   await this.store.transaction(async tx=>{const s=await tx.get('pingpong',id);this.member(s,token);if(s.busy?.reservation!==reservation)throw fail(409,'A fala expirou. Tente novamente.');s.messages.push(message);s.messages=s.messages.slice(-60);s.busy=null;await tx.put('pingpong',id,s);});return message;
  }catch(e){await this.store.transaction(async tx=>{const s=await tx.get('pingpong',id);if(s?.busy?.reservation===reservation){s.busy=null;await tx.put('pingpong',id,s);}});throw e;}
 }
 async close(id,token){await this.store.transaction(async tx=>{const s=await tx.get('pingpong',id);this.member(s,token);await tx.remove('pingpong_invite',s.codeHash);await tx.remove('pingpong',id);});}
 async prune(){const expired=(await this.store.list('pingpong')).filter(s=>s.expiresAt<=this.clock());for(const s of expired)await this.store.transaction(async tx=>{const current=await tx.get('pingpong',s.id);if(current?.expiresAt<=this.clock()){await tx.remove('pingpong',s.id);await tx.remove('pingpong_invite',s.codeHash);}});}
 router(){
  const r=express.Router(),auth=this.commerce.requireSession.bind(this.commerce),csrf=this.commerce.csrf.bind(this.commerce),token=req=>req.get('x-pingpong-token');
  r.use((req,res,next)=>{res.setHeader('Cache-Control','no-store');if(this.env.PING_PONG_ENABLED!=='true')return res.status(404).json({error:'Ping-pong em preparação.'});next();});
  r.get('/access',auth,wrap(async(req,res)=>res.json({enabled:await this.allowed(req.customer.id),languages:LANGUAGES,billingAvailable:false})));
  r.post('/sessions',auth,csrf,this.commerce.throttle('pp-create',12),wrap(async(req,res)=>res.status(201).json(await this.create(req.customer,req.body))));
  r.post('/join',this.commerce.throttle('pp-join',10),wrap(async(req,res)=>res.json(await this.join(req.body?.code,req.body?.name))));
  r.get('/sessions/:id',wrap(async(req,res)=>res.json(await this.snapshot(req.params.id,token(req)))));
  r.post('/sessions/:id/messages',this.commerce.throttle('pp-turn',100,60000),wrap(async(req,res)=>res.json(await this.turn(req.params.id,token(req),req.body||{}))));
  r.post('/sessions/:id/audio',this.commerce.throttle('pp-audio',30,60000),express.raw({type:['audio/webm','audio/mp4','audio/wav','audio/ogg'],limit:'2mb'}),wrap(async(req,res)=>{
   if(!Buffer.isBuffer(req.body)||req.body.length<100)throw fail(400,'Áudio inválido.');
   res.json(await this.turn(req.params.id,token(req),{audio:req.body,mime:req.get('content-type').split(';')[0],requestId:req.get('x-turn-id'),side:req.get('x-turn-side')}));
  }));
  r.get('/sessions/:id/audio/:messageId',this.commerce.throttle('pp-voice',120,60000),wrap(async(req,res)=>{
   const s=await this.store.get('pingpong',req.params.id);this.member(s,token(req));if(!await this.allowed(s.customerId))throw fail(403,'Acesso indisponível.');
   const message=s.messages.find(m=>m.id===req.params.messageId);if(!message)throw fail(404,'Fala não encontrada.');
   const result=await this.synthesize(message.targetLanguage,message.translated,voice(message.targetLanguage));res.type('audio/mpeg').send(result.buffer||result);
  }));
  r.delete('/sessions/:id',wrap(async(req,res)=>{await this.close(req.params.id,token(req));res.json({closed:true});}));
  r.use((err,req,res,next)=>{if(res.headersSent)return next(err);const status=err.status||500;res.status(status).json({error:status<500?err.message:'Não foi possível concluir. Tente novamente.'});});
  return r;
 }
}
async function transcribeAudio(buffer,mime,language,{env=process.env,fetcher=fetch}={}){
 const lang=language.split('-')[0];
 const groq=env.GROQ_API_KEY,key=groq||env.OPENAI_API_KEY;
 if(key){
  const form=new FormData();const ext={'audio/webm':'webm','audio/mp4':'m4a','audio/wav':'wav','audio/ogg':'ogg'}[mime];
  form.append('file',new Blob([buffer],{type:mime}),'speech.'+ext);form.append('model',groq?'whisper-large-v3-turbo':'whisper-1');form.append('language',lang);form.append('response_format','json');
  const result=await fetcher(groq?'https://api.groq.com/openai/v1/audio/transcriptions':'https://api.openai.com/v1/audio/transcriptions',{method:'POST',headers:{Authorization:'Bearer '+key},body:form,signal:AbortSignal.timeout(12000)});
  if(result.ok)return String((await result.json()).text||'').trim();
 }
 if(env.DEEPGRAM_API_KEY){const result=await fetcher('https://api.deepgram.com/v1/listen?model=nova-2&smart_format=true&language='+encodeURIComponent(lang),{method:'POST',headers:{Authorization:'Token '+env.DEEPGRAM_API_KEY,'Content-Type':mime},body:buffer,signal:AbortSignal.timeout(12000)});if(result.ok)return String((await result.json()).results?.channels?.[0]?.alternatives?.[0]?.transcript||'').trim();}
 throw fail(503,'Reconhecimento de fala indisponível. Digite sua fala para continuar.');
}
module.exports={PingPong,transcribeAudio,LANGUAGES};
