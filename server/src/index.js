import express from 'express';
import cors from 'cors';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import dotenv from 'dotenv';
import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import { analyzeConsultation, mergeAISuggestions } from './consultation.js';
dotenv.config();

const app = express();
app.use(cors({origin:true,credentials:true}));
app.use(express.json({limit:'5mb'}));
const PORT = Number(process.env.PORT || 5000);
const SECRET = process.env.JWT_SECRET;
if (!SECRET || SECRET.length < 32) {
 console.error('JWT_SECRET is missing or too short. Set a private secret of at least 32 characters.');
 process.exit(1);
}
const DB_FILE = process.env.LOCAL_DATA_FILE || path.resolve('data/carepilot-local.json');
const schema = new mongoose.Schema({type:String,doctorId:String,data:mongoose.Schema.Types.Mixed,createdAt:{type:Date,default:Date.now}});
const Record = mongoose.models.Record || mongoose.model('Record',schema);
const User = mongoose.models.User || mongoose.model('User',new mongoose.Schema({name:String,email:{type:String,unique:true},password:String,role:String,doctorId:String}));
let mongoReady = false;
let local = {users:[], records:[]};

const demoUsers = [
 {name:'Dr. Ayesha Khan',email:'doctor@carepilot.demo',password:'CarePilot123!',role:'doctor'},
 {name:'Sara Ahmed',email:'assistant@carepilot.demo',password:'CarePilot123!',role:'assistant',doctorId:'doctor@carepilot.demo'},
 {name:'Ali Raza',email:'patient@carepilot.demo',password:'CarePilot123!',role:'patient',doctorId:'doctor@carepilot.demo'}
];
const demoPatients = [
 {id:'P-1001',name:'Ali Raza',age:28,phone:'0300-0000001',gender:'Male',allergies:'None known',history:'Seasonal flu (2025), mild fever last winter'},
 {id:'P-1002',name:'Hira Noor',age:34,phone:'0300-0000002',gender:'Female',allergies:'Penicillin',history:'Migraine; previous CBC normal'},
 {id:'P-1003',name:'Usman Tariq',age:46,phone:'0300-0000003',gender:'Male',allergies:'None known',history:'Hypertension follow-up'}
];
async function saveLocal(){await fs.mkdir(path.dirname(DB_FILE),{recursive:true});await fs.writeFile(DB_FILE,JSON.stringify(local,null,2));}
async function loadLocal(){
 try { local=JSON.parse(await fs.readFile(DB_FILE,'utf8')); }
 catch { local={users:[],records:[]}; }
 for(const u of demoUsers){
  if(!local.users.some(x=>x.email===u.email)) local.users.push({...u,password:await bcrypt.hash(u.password,10)});
 }
 // Seed demo records only for a brand-new local data file; never overwrite existing records.
 if(local.records.length===0){
  const d='doctor@carepilot.demo', today=new Date().toISOString().slice(0,10);
  for(const p of demoPatients) local.records.push({type:'patient',doctorId:d,data:p,createdAt:new Date().toISOString()});
  for(let i=0;i<demoPatients.length;i++){
   const p=demoPatients[i];
   local.records.push({type:'appointment',doctorId:d,data:{id:'A-'+(201+i),patientId:p.id,patient:p.name,date:today,time:['09:30','10:15','11:00'][i],status:i===2?'Completed':'Upcoming',reason:['Fever and cough','Headache follow-up','Blood pressure review'][i]},createdAt:new Date().toISOString()});
   local.records.push({type:'transaction',doctorId:d,data:{id:'T-'+i,patient:p.name,amount:1500,date:today},createdAt:new Date().toISOString()});
  }
  local.records.push({type:'lab',doctorId:d,data:{id:'L-501',patientId:'P-1001',patient:'Ali Raza',test:'Complete Blood Count',status:'Report Ready',result:'Demo report: values within expected range. Clinician review required.',date:today},createdAt:new Date().toISOString()});
  local.records.push({type:'followup',doctorId:d,data:{id:'F-301',patient:'Hira Noor',patientId:'P-1002',due:today,status:'Due',channel:'WhatsApp'},createdAt:new Date().toISOString()});
 }
 await saveLocal();
}
const doctorFor = u => u.role==='doctor' ? u.email : (u.doctorId || 'doctor@carepilot.demo');
async function allRecords(doctorId,type){
 if(mongoReady) return (await Record.find({doctorId,...(type?{type}:{})}).sort({createdAt:-1}).lean()).map(x=>({type:x.type,data:x.data,createdAt:x.createdAt}));
 return local.records.filter(x=>x.doctorId===doctorId && (!type||x.type===type)).sort((a,b)=>new Date(b.createdAt)-new Date(a.createdAt));
}
async function addRecord(type,data,doctorId){
 if(mongoReady){await Record.create({type,data,doctorId});return data;}
 local.records.push({type,data,doctorId,createdAt:new Date().toISOString()});await saveLocal();return data;
}
function auth(req,res,next){try{const raw=req.headers['x-carepilot-token'] || req.headers.authorization || '';const token=String(raw).replace(/^Bearer\s+/i,'').trim();if(!token) throw new Error('Missing session token');req.user=jwt.verify(token,SECRET);next();}catch(err){return res.status(401).json({error:'Session expired or invalid. Please sign in again.'});}}
app.get('/api/health',(_,res)=>res.json({ok:true,db:mongoReady?'atlas':'local-file',speechUrl:process.env.SPEECH_SERVICE_URL||'http://127.0.0.1:8001',speech_proxy_configured:Boolean(process.env.SPEECH_INTERNAL_TOKEN)}));
app.post('/api/auth/login',async(req,res)=>{
 const email=String(req.body.email||'').toLowerCase();
 const u=mongoReady?await User.findOne({email}):local.users.find(x=>x.email===email);
 if(!u||!await bcrypt.compare(req.body.password||'',u.password)) return res.status(401).json({error:'Invalid login'});
 const user={id:u._id||u.email,name:u.name,email:u.email,role:u.role,doctorId:u.doctorId||u.email};
 const token=jwt.sign(user,SECRET,{expiresIn:'12h'});
 res.json({token,user:{name:u.name,email:u.email,role:u.role}});
});
app.get('/api/bootstrap',auth,async(req,res)=>{
 const rows=await allRecords(doctorFor(req.user));
 const result={user:req.user};
 for(const type of ['patient','appointment','note','lab','followup','transaction']) result[type==='patient'?'patients':type==='appointment'?'appointments':type==='followup'?'followups':type==='transaction'?'transactions':type==='note'?'notes':'labs']=rows.filter(x=>x.type===type).map(x=>x.data);
 res.json(result);
});
app.post('/api/records/:type',auth,async(req,res)=>{
 const allowed=['note','patient','appointment','lab','followup','transaction'];
 if(!allowed.includes(req.params.type)) return res.status(400).json({error:'Unsupported record type'});
 const data={...req.body};
 if(req.params.type==='note' && (data.status!=='Doctor approved' || req.user.role!=='doctor')) return res.status(403).json({error:'Only a signed-in doctor can approve and save clinical notes'});
 res.status(201).json(await addRecord(req.params.type,data,doctorFor(req.user)));
});
app.put('/api/records/:type/:id',auth,async(req,res)=>{
 const d=doctorFor(req.user), id=req.params.id;
 if(mongoReady){
  const x=await Record.findOne({type:req.params.type,doctorId:d,'data.id':id});
  if(!x)return res.status(404).json({error:'Record not found'});
  x.data={...x.data,...req.body};await x.save();return res.json(x.data);
 }
 const x=local.records.find(x=>x.type===req.params.type&&x.doctorId===d&&x.data.id===id);
 if(!x)return res.status(404).json({error:'Record not found'});
 x.data={...x.data,...req.body};await saveLocal();res.json(x.data);
});
app.post('/api/consultation/analyze',auth,async(req,res)=>{
 const rawSegments=Array.isArray(req.body?.segments)?req.body.segments:[];
 const analysis=analyzeConsultation(rawSegments);
 let source='clinical review rules';
 if(req.body?.useAI===true){
  const patientSegments=rawSegments.filter(item=>String(item?.speaker||'').toLowerCase().includes('patient'))
   .map(item=>({text:String(item?.text||'').slice(0,1200)})).filter(item=>item.text.trim()).slice(0,80);
  if(patientSegments.length){
   const prompt=`You are a cautious clinical documentation assistant. Read only the patient's quoted statements and suggest up to 5 simple clinical assessment or information-gathering actions for a licensed doctor to consider. Do not diagnose, prescribe, recommend medication, or create orders. Do not claim an action is completed. Every suggestion MUST include a trigger that is an exact substring copied from one of the supplied patient statements. Return only JSON in this exact shape: {"suggestions":[{"action":"short clinician-facing action","trigger":"exact patient quote substring"}]}. If no useful action is justified, return {"suggestions":[]}. Patient statements: ${JSON.stringify(patientSegments)}`;
   try{
    const response=await fetch(`${process.env.OLLAMA_URL||'http://127.0.0.1:11434'}/api/generate`,{
     method:'POST',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(25000),
     body:JSON.stringify({model:process.env.OLLAMA_MODEL||'qwen2.5:7b',prompt,format:'json',stream:false,options:{temperature:0.1}})
    });
    if(!response.ok)throw new Error(`Ollama returned HTTP ${response.status}`);
    const generated=await response.json();
    let parsed=JSON.parse(generated.response||'{}');
    if(typeof parsed==='string')parsed=JSON.parse(parsed);
    analysis.suggestions=mergeAISuggestions(analysis.suggestions,parsed.suggestions,patientSegments);
    source='AI + clinical review rules';
   }catch(error){
    console.warn('AI checklist enhancement unavailable; retaining grounded clinical rules:',error.message);
   }
  }
 }
 res.json({...analysis,source});
});

// The speech service is kept behind this authenticated same-origin proxy.
// Its internal token is never placed in the browser bundle or exposed as a Colab link.
app.use('/api/speech',auth,(req,res)=>{
 if(req.user.role!=='doctor')return res.status(403).json({error:'Only a signed-in doctor can use the consultation recording service.'});
 const proxyHeaders={...req.headers};
 // Forward only the audio request metadata. The browser's session token/cookies
 // are not needed by FastAPI and must not leave the authenticated API boundary.
 delete proxyHeaders['x-carepilot-token'];
 delete proxyHeaders.authorization;
 delete proxyHeaders.cookie;
 delete proxyHeaders.connection;
 proxyHeaders.host='127.0.0.1';
 proxyHeaders['x-carepilot-internal-token']=process.env.SPEECH_INTERNAL_TOKEN||'';
 proxyHeaders['x-carepilot-doctor-id']=String(req.user.email||req.user.doctorId||'').toLowerCase();
 const proxyReq=http.request({
  hostname:'127.0.0.1',port:Number(process.env.SPEECH_SERVICE_PORT||8001),
  path:req.url,method:req.method,headers:proxyHeaders,
 },proxyRes=>{
  res.status(proxyRes.statusCode||502);
  for(const [name,value] of Object.entries(proxyRes.headers)){
   if(value!==undefined && name.toLowerCase()!=='transfer-encoding')res.setHeader(name,value);
  }
  proxyRes.pipe(res);
 });
 proxyReq.on('error',error=>{
  console.error('Speech service proxy failed:',error.message);
  if(!res.headersSent)res.status(503).json({error:'Speech service is unavailable. Check that the speech service is running.'});
  else res.end();
 });
 req.pipe(proxyReq);
});

app.post('/api/ai/:task',auth,async(req,res)=>{
 const {text='',patient={}}=req.body;
 const common=`You are a careful clinical documentation assistant. The source may contain Urdu (including Urdu script), English, and mixed Urdu-English. Understand the original meaning and write the entire medical note in clear English. Do not translate away uncertainty. Never invent symptoms, duration, history, medication names, examination findings, diagnosis, tests, or treatment. Distinguish patient-reported statements from clinician-observed findings. A diagnosis is included only if explicitly stated or confirmed by the doctor. Never prescribe medication. Mark missing information "Not stated" and ambiguous information "Unclear — doctor confirmation required". This is a draft for clinician review, not a diagnosis or order.`;
 const prompts={
 scribe:`${common}\nCreate structured English clinical documentation with these headings: Patient complaints; Symptoms and duration; Medical history; Current medications; Relevant examination findings; Doctor's assessment; Measurements (include only values explicitly spoken by the doctor and flag uncertain values for review); Suggested clinical actions (clearly label as suggestions, not orders); Diagnosis (only if explicitly stated/confirmed); Recommended tests (only if mentioned); Treatment plan (only if stated); Follow-up instructions. Preserve speaker attribution. Treat extracted measurements and checklist suggestions as unverified inputs for doctor review. Transcript and consultation context:\n${text}`,
 history:`${common}\nSummarize only the supplied patient history in English. Do not diagnose. Highlight allergies and prior tests. Data:\n${JSON.stringify(patient)}`,
 recommend:`${common}\nList only possible investigations a clinician may consider based on the supplied information. Give a short rationale and uncertainty. Do not diagnose, prescribe, or place orders. Clearly require clinician approval.\n${text}`,
 forecast:`Give a simple clinic demand planning insight from this historical sample. State that this is not a reliable prediction and list limitations.\n${text}`
 };
 const prompt=prompts[req.params.task];if(!prompt)return res.status(404).json({error:'Unknown AI task'});
 try{
  const r=await fetch(`${process.env.OLLAMA_URL||'http://127.0.0.1:11434'}/api/generate`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({model:process.env.OLLAMA_MODEL||'qwen2.5:7b',prompt,stream:false})});
  if(!r.ok)throw new Error(`Ollama returned HTTP ${r.status}`);
  const j=await r.json();res.json({result:j.response||'No response'});
 }catch(e){res.status(503).json({error:'AI service unavailable. Check that Ollama is running and the configured model is downloaded.',detail:e.message});}
});
app.get('/api/analytics',auth,async(req,res)=>{
 const rows=await allRecords(doctorFor(req.user),'transaction'),total=rows.reduce((s,x)=>s+Number(x.data.amount||0),0);
 res.json({revenue:total,visits:rows.length,average:rows.length?Math.round(total/rows.length):0,transactions:rows.map(x=>x.data)});
});
app.get('/api/reports/:patientId',auth,async(req,res)=>{
 const rows=await allRecords(doctorFor(req.user),'lab');res.json(rows.filter(x=>x.data.patientId===req.params.patientId).map(x=>x.data));
});
app.use((err,req,res,next)=>{
 console.error('Unhandled API error:',err);
 if(res.headersSent)return next(err);
 res.status(500).json({error:'Internal server error'});
});

async function start(){
 if(process.env.MONGODB_URI){
  try{
   await mongoose.connect(process.env.MONGODB_URI,{serverSelectionTimeoutMS:10000});mongoReady=true;
   for(const u of demoUsers) if(!await User.findOne({email:u.email})) await User.create({...u,password:await bcrypt.hash(u.password,10)});
   // Seed demo content only when this doctor's record collection is empty.
   if(!await Record.exists({doctorId:'doctor@carepilot.demo'})){
    const today=new Date().toISOString().slice(0,10);
    const seedRows=[];
    for(let i=0;i<demoPatients.length;i++){
     const p=demoPatients[i];seedRows.push({type:'patient',doctorId:'doctor@carepilot.demo',data:p});
     seedRows.push({type:'appointment',doctorId:'doctor@carepilot.demo',data:{id:'A-'+(201+i),patientId:p.id,patient:p.name,date:today,time:['09:30','10:15','11:00'][i],status:i===2?'Completed':'Upcoming',reason:['Fever and cough','Headache follow-up','Blood pressure review'][i]}});
     seedRows.push({type:'transaction',doctorId:'doctor@carepilot.demo',data:{id:'T-'+i,patient:p.name,amount:1500,date:today}});
    }
    seedRows.push({type:'lab',doctorId:'doctor@carepilot.demo',data:{id:'L-501',patientId:'P-1001',patient:'Ali Raza',test:'Complete Blood Count',status:'Report Ready',result:'Demo report: values within expected range. Clinician review required.',date:today}});
    seedRows.push({type:'followup',doctorId:'doctor@carepilot.demo',data:{id:'F-301',patient:'Hira Noor',patientId:'P-1002',due:today,status:'Due',channel:'WhatsApp'}});
    await Record.insertMany(seedRows);
   }
   console.log('MongoDB Atlas connected');
  }catch(e){console.error('MongoDB Atlas connection failed; continuing in local-file mode:',e.message);await loadLocal();}
 }else{await loadLocal();console.log('MongoDB URI not set; using local JSON storage.');}
 app.listen(PORT,'127.0.0.1',()=>console.log(`CarePilot API listening on 127.0.0.1:${PORT}`));
}
start().catch(e=>{console.error(e);process.exit(1);});
