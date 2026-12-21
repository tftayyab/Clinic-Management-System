
import express from 'express';
import cors from 'cors';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import morgan from 'morgan';
import dotenv from 'dotenv';
dotenv.config();
const app=express(); app.use(cors({origin:true,credentials:true})); app.use(express.json({limit:'5mb'})); app.use(morgan('dev'));
const PORT=process.env.PORT||5000, SECRET=process.env.JWT_SECRET||'prototype-secret-change-me';
const schema=new mongoose.Schema({type:String, doctorId:String, data:mongoose.Schema.Types.Mixed, createdAt:{type:Date,default:Date.now}});
const Record=mongoose.model('Record',schema);
const User=mongoose.model('User',new mongoose.Schema({name:String,email:{type:String,unique:true},password:String,role:String,doctorId:String}));
const demo=[
 {name:'Dr. Ayesha Khan',email:'doctor@carepilot.demo',password:'CarePilot123!',role:'doctor'},
 {name:'Sara Ahmed',email:'assistant@carepilot.demo',password:'CarePilot123!',role:'assistant',doctorId:'doctor@carepilot.demo'},
 {name:'Ali Raza',email:'patient@carepilot.demo',password:'CarePilot123!',role:'patient',doctorId:'doctor@carepilot.demo'}
];
async function seed(){for(const u of demo){if(!await User.findOne({email:u.email})){await User.create({...u,password:await bcrypt.hash(u.password,10)});}}}
function auth(req,res,next){try{const t=(req.headers.authorization||'').replace('Bearer ','');req.user=jwt.verify(t,SECRET);next()}catch{return res.status(401).json({error:'Please log in'})}}
function role(...roles){return(req,res,next)=>roles.includes(req.user.role)?next():res.status(403).json({error:'Not allowed'})}
const add=async(type,data,doctorId='doctor@carepilot.demo')=>Record.create({type,data,doctorId});
app.get('/api/health',(_,r)=>r.json({ok:true,db:mongoose.connection.readyState===1?'connected':'demo-mode'}));
app.post('/api/auth/login',async(req,res)=>{const u=await User.findOne({email:req.body.email});if(!u||!await bcrypt.compare(req.body.password,u.password))return res.status(401).json({error:'Invalid login'});const token=jwt.sign({id:u._id,name:u.name,email:u.email,role:u.role,doctorId:u.doctorId||u.email},SECRET,{expiresIn:'12h'});res.json({token,user:{name:u.name,email:u.email,role:u.role}})});
app.get('/api/bootstrap',auth,async(req,res)=>{const doctorId=req.user.role==='doctor'?req.user.email:(req.user.doctorId||'doctor@carepilot.demo');let rows=await Record.find({doctorId}).sort({createdAt:-1}).lean();if(!rows.length){await seedDemoRecords(doctorId);rows=await Record.find({doctorId}).sort({createdAt:-1}).lean()}res.json({user:req.user,patients:rows.filter(x=>x.type==='patient').map(x=>x.data),appointments:rows.filter(x=>x.type==='appointment').map(x=>x.data),notes:rows.filter(x=>x.type==='note').map(x=>x.data),labs:rows.filter(x=>x.type==='lab').map(x=>x.data),followups:rows.filter(x=>x.type==='followup').map(x=>x.data),transactions:rows.filter(x=>x.type==='transaction').map(x=>x.data)})});
async function seedDemoRecords(d){const p=[{id:'P-1001',name:'Ali Raza',age:28,phone:'0300-0000001',gender:'Male',allergies:'None known',history:'Seasonal flu (2025), mild fever last winter'},{id:'P-1002',name:'Hira Noor',age:34,phone:'0300-0000002',gender:'Female',allergies:'Penicillin',history:'Migraine; previous CBC normal'},{id:'P-1003',name:'Usman Tariq',age:46,phone:'0300-0000003',gender:'Male',allergies:'None known',history:'Hypertension follow-up'}];for(const x of p)await add('patient',x,d);
const today=new Date().toISOString().slice(0,10);for(const [i,x] of p.entries()){await add('appointment',{id:'A-'+(201+i),patientId:x.id,patient:x.name,date:today,time:['09:30','10:15','11:00'][i],status:i===2?'Completed':'Upcoming',reason:['Fever and cough','Headache follow-up','Blood pressure review'][i]},d);await add('transaction',{id:'T-'+i,patient:x.name,amount:1500,date:today},d)}
await add('lab',{id:'L-501',patientId:'P-1001',patient:'Ali Raza',test:'Complete Blood Count',status:'Report Ready',result:'Demo report: values within expected range. Clinician review required.',date:today},d);
await add('followup',{id:'F-301',patient:'Hira Noor',patientId:'P-1002',due:today,status:'Due',channel:'WhatsApp'},d)}
app.post('/api/records/:type',auth,async(req,res)=>{const d=req.user.role==='doctor'?req.user.email:(req.user.doctorId||'doctor@carepilot.demo');const x=await add(req.params.type,req.body,d);res.status(201).json(x.data)});
app.put('/api/records/:type/:id',auth,async(req,res)=>{const d=req.user.role==='doctor'?req.user.email:(req.user.doctorId||'doctor@carepilot.demo');const x=await Record.findOne({type:req.params.type,doctorId:d,'data.id':req.params.id});if(!x)return res.status(404).json({error:'Record not found'});x.data={...x.data,...req.body};await x.save();res.json(x.data)});
app.post('/api/ai/:task',auth,async(req,res)=>{const {text='',patient={}}=req.body;const prompts={
scribe:`Create a draft SOAP clinical note from this consultation transcript. Do not invent facts. Mark missing details as "Not stated". Keep it concise. Return headings Subjective, Objective, Assessment (doctor to confirm), Plan (doctor to confirm). Transcript:\n${text}`,
history:`Summarize this patient's supplied history for a clinician. Do not diagnose. Highlight allergies and prior tests. Data:\n${JSON.stringify(patient)}`,
recommend:`Read the consultation text and list only possible investigations a clinician may consider, with a short reason and uncertainty. Do not diagnose, prescribe, or place orders. Clearly say clinician approval is required.\n${text}`,
forecast:`Give a simple clinic demand planning insight from this historical sample. State that this is not a reliable prediction and list limitations.\n${text}`};
const prompt=prompts[req.params.task];if(!prompt)return res.status(404).json({error:'Unknown AI task'});
try{const r=await fetch(`${process.env.OLLAMA_URL||'http://127.0.0.1:11434'}/api/generate`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({model:process.env.OLLAMA_MODEL||'qwen2.5:7b',prompt,stream:false})});if(!r.ok)throw new Error('Ollama is not responding');const j=await r.json();res.json({result:j.response||'No response'})}catch(e){res.json({result:'AI service is unavailable. Start Ollama and load the configured model.\\n\\n'+e.message,offline:true})}});
app.get('/api/analytics',auth,async(req,res)=>{const d=req.user.role==='doctor'?req.user.email:(req.user.doctorId||'doctor@carepilot.demo');const rows=await Record.find({doctorId:d,type:'transaction'}).lean();const total=rows.reduce((s,x)=>s+Number(x.data.amount||0),0);res.json({revenue:total,visits:rows.length,average:rows.length?Math.round(total/rows.length):0,transactions:rows.map(x=>x.data)})});
app.get('/api/reports/:patientId',auth,async(req,res)=>{const d=req.user.role==='doctor'?req.user.email:(req.user.doctorId||'doctor@carepilot.demo');const rows=await Record.find({doctorId:d,type:'lab','data.patientId':req.params.patientId}).lean();res.json(rows.map(x=>x.data))});
app.listen(PORT,async()=>{try{if(process.env.MONGODB_URI){await mongoose.connect(process.env.MONGODB_URI);await seed();console.log('MongoDB connected')}else console.log('No MongoDB URI: database features require Atlas; API still starts.')}catch(e){console.error('MongoDB connection error:',e.message)}console.log(`API listening on ${PORT}`)});
