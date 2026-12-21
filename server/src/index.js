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
import { doctorFor, canManageClinic, canViewRevenue, canReleaseLabReport, hasAppointmentConflict, buildPatientPortalView } from './workspace.js';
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
const User = mongoose.models.User || mongoose.model('User',new mongoose.Schema({name:String,email:{type:String,unique:true},password:String,role:String,doctorId:String,patientId:String,clinicName:String,hospitalName:String,specialty:String}));
let mongoReady = false;
let local = {users:[], records:[]};

const demoUsers = [
 {name:'Dr. Ayesha Khan',email:'doctor@carepilot.demo',password:'CarePilot123!',role:'doctor'},
 {name:'Sara Ahmed',email:'assistant@carepilot.demo',password:'CarePilot123!',role:'assistant',doctorId:'doctor@carepilot.demo'},
 {name:'Ali Raza',email:'patient@carepilot.demo',password:'CarePilot123!',role:'patient',doctorId:'doctor@carepilot.demo',patientId:'P-1001'}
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
const makeId = prefix => `${prefix}-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2,6).toUpperCase()}`;
async function findPatient(doctorId, patientId){
 const rows=await allRecords(doctorId,'patient');
 return rows.find(row=>row.data.id===patientId)?.data || null;
}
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
 const user={id:u._id||u.email,name:u.name,email:u.email,role:u.role,doctorId:u.doctorId||u.email,patientId:u.patientId||(email==='patient@carepilot.demo'?'P-1001':null),clinicName:u.clinicName||'',hospitalName:u.hospitalName||'',specialty:u.specialty||''};
 const token=jwt.sign(user,SECRET,{expiresIn:'12h'});
 res.json({token,user:{name:u.name,email:u.email,role:u.role,clinicName:user.clinicName,hospitalName:user.hospitalName,specialty:user.specialty}});
});
app.post('/api/auth/register-doctor',async(req,res)=>{
 const name=String(req.body.name||'').trim();
 const email=String(req.body.email||'').trim().toLowerCase();
 const password=String(req.body.password||'');
 const clinicName=String(req.body.clinicName||'').trim();
 const hospitalName=String(req.body.hospitalName||'').trim();
 const specialty=String(req.body.specialty||'').trim();
 if(!name||!email.includes('@')||password.length<10||!clinicName) return res.status(400).json({error:'Doctor name, valid email, clinic name and a password of at least 10 characters are required.'});
 const existing=mongoReady?await User.findOne({email}):local.users.find(user=>user.email===email);
 if(existing) return res.status(409).json({error:'An account already uses this email address.'});
 const doctor={name,email,password:await bcrypt.hash(password,10),role:'doctor',doctorId:email,clinicName,hospitalName,specialty};
 if(mongoReady) await User.create(doctor); else {local.users.push(doctor);await saveLocal();}
 const user={id:email,name,email,role:'doctor',doctorId:email,patientId:null,clinicName,hospitalName,specialty};
 const token=jwt.sign(user,SECRET,{expiresIn:'12h'});
 res.status(201).json({token,user:{name,email,role:'doctor',clinicName,hospitalName,specialty}});
});
app.get('/api/bootstrap',auth,async(req,res)=>{
 const rows=await allRecords(doctorFor(req.user));
 const result={user:req.user};
 if(req.user.role==='patient'){
  // Patient accounts must never receive another patient's chart or the clinic's transactions.
  const patientId=String(req.user.patientId||'');
  const ownPatient=rows.find(x=>x.type==='patient' && x.data.id===patientId)?.data;
  const ownRows=rows.filter(x=>x.data?.patientId===patientId || (x.type==='patient' && x.data.id===patientId));
  result.patients=ownPatient?[ownPatient]:[];
  result.appointments=ownRows.filter(x=>x.type==='appointment').map(x=>x.data);
  result.notes=ownRows.filter(x=>x.type==='note' && x.data.status==='Doctor approved').map(x=>({id:x.data.id,patient:x.data.patient,patientId:x.data.patientId,content:x.data.content,approvedAt:x.data.approvedAt}));
  result.labs=ownRows.filter(x=>x.type==='lab' && x.data.status==='Report Ready').map(x=>x.data);
  result.followups=ownRows.filter(x=>x.type==='followup').map(x=>({id:x.data.id,due:x.data.due,status:x.data.status,channel:x.data.channel}));
  result.transactions=[];
  return res.json(result);
 }
 const visibleTypes=req.user.role==='doctor'?['patient','appointment','note','lab','followup','transaction']:['patient','appointment','note','lab','followup'];
 for(const type of visibleTypes) result[type==='patient'?'patients':type==='appointment'?'appointments':type==='followup'?'followups':type==='transaction'?'transactions':type==='note'?'notes':'labs']=rows.filter(x=>x.type===type).map(x=>x.data);
 if(req.user.role!=='doctor') result.transactions=[];
 if(req.user.role==='doctor'){
  result.assistants=local.users.filter(u=>u.role==='assistant' && u.doctorId===doctorFor(req.user)).map(({password,...u})=>u);
  if(mongoReady){ result.assistants=(await User.find({role:'assistant',doctorId:doctorFor(req.user)}).select('-password').lean()).map(u=>({name:u.name,email:u.email,role:u.role,doctorId:u.doctorId})); }
 } else result.assistants=[];
 res.json(result);
});
app.post('/api/records/:type',auth,async(req,res)=>{
 if(!canManageClinic(req.user)) return res.status(403).json({error:"Only the doctor's clinic team can create clinic records."});
 const allowed=['note','patient','appointment','lab','followup','transaction'];
 if(!allowed.includes(req.params.type)) return res.status(400).json({error:'Unsupported record type'});
 const data={...req.body};
 if(req.params.type==='note' && (data.status!=='Doctor approved' || req.user.role!=='doctor')) return res.status(403).json({error:'Only a signed-in doctor can approve and save clinical notes'});
 res.status(201).json(await addRecord(req.params.type,data,doctorFor(req.user)));
});
app.put('/api/records/:type/:id',auth,async(req,res)=>{
 if(!canManageClinic(req.user)) return res.status(403).json({error:"Only the doctor's clinic team can update clinic records."});
 if(req.params.type==='note' && req.user.role!=='doctor') return res.status(403).json({error:'Only the doctor can update clinical notes.'});
 if(req.params.type==='lab' && !canReleaseLabReport(req.user,req.body?.status)) return res.status(403).json({error:'Only the doctor can release a laboratory report to the patient portal.'});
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
// Doctor-owned patient intake, appointment, lab, follow-up, and assistant workflows.
app.post('/api/patients',auth,async(req,res)=>{
 if(!canManageClinic(req.user)) return res.status(403).json({error:'Clinic staff access required.'});
 const d=doctorFor(req.user);
 const name=String(req.body.name||'').trim();
 if(!name) return res.status(400).json({error:'Patient name is required.'});
 const patient={id:makeId('P'),name,age:Number(req.body.age)||null,dateOfBirth:String(req.body.dateOfBirth||''),phone:String(req.body.phone||''),email:String(req.body.email||'').trim().toLowerCase(),gender:String(req.body.gender||'Not stated'),allergies:String(req.body.allergies||'Not stated'),history:String(req.body.history||''),currentMedications:String(req.body.currentMedications||''),communicationConsent:Boolean(req.body.communicationConsent),createdAt:new Date().toISOString()};
 if(patient.email){
  const existing=mongoReady?await User.findOne({email:patient.email}):local.users.find(u=>u.email===patient.email);
  if(existing) return res.status(409).json({error:'An account already uses this email address.'});
  const initialPassword=String(req.body.portalPassword||'');
  if(initialPassword.length>=8){
   const user={name,email:patient.email,password:await bcrypt.hash(initialPassword,10),role:'patient',doctorId:d,patientId:patient.id};
   if(mongoReady) await User.create(user); else local.users.push(user);
  }
 }
 await addRecord('patient',patient,d);
 res.status(201).json({patient,portalAccountCreated:Boolean(patient.email && String(req.body.portalPassword||'').length>=8)});
});
app.post('/api/appointments',auth,async(req,res)=>{
 if(!canManageClinic(req.user)) return res.status(403).json({error:'Clinic staff access required.'});
 const d=doctorFor(req.user), patient=await findPatient(d,String(req.body.patientId||''));
 if(!patient) return res.status(404).json({error:"Select a patient from this doctor's clinic."});
 const date=String(req.body.date||''), time=String(req.body.time||''), reason=String(req.body.reason||'').trim();
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!/^\d{2}:\d{2}$/.test(time)||!reason) return res.status(400).json({error:'Date, time and visit reason are required.'});
 const rows=await allRecords(d,'appointment');
 if(hasAppointmentConflict(rows.map(x=>x.data),date,time)) return res.status(409).json({error:'This appointment slot is already booked.'});
 const appointment={id:makeId('A'),patientId:patient.id,patient:patient.name,date,time,reason,status:'Upcoming',createdAt:new Date().toISOString()};
 await addRecord('appointment',appointment,d);res.status(201).json(appointment);
});
app.post('/api/labs',auth,async(req,res)=>{
 if(!canManageClinic(req.user)) return res.status(403).json({error:'Clinic staff access required.'});
 const d=doctorFor(req.user), patient=await findPatient(d,String(req.body.patientId||''));
 if(!patient) return res.status(404).json({error:"Select a patient from this doctor's clinic."});
 const test=String(req.body.test||'').trim();if(!test)return res.status(400).json({error:'Test name is required.'});
 const lab={id:makeId('L'),patientId:patient.id,patient:patient.name,test,priority:['Routine','Urgent'].includes(req.body.priority)?req.body.priority:'Routine',clinicalReason:String(req.body.clinicalReason||''),status:'Requested',result:'',requestedBy:req.user.email,requestedAt:new Date().toISOString(),date:new Date().toISOString().slice(0,10)};
 await addRecord('lab',lab,d);res.status(201).json(lab);
});
app.post('/api/followups',auth,async(req,res)=>{
 if(!canManageClinic(req.user)) return res.status(403).json({error:'Clinic staff access required.'});
 const d=doctorFor(req.user), patient=await findPatient(d,String(req.body.patientId||''));
 if(!patient) return res.status(404).json({error:"Select a patient from this doctor's clinic."});
 const due=String(req.body.due||'');if(!/^\d{4}-\d{2}-\d{2}$/.test(due))return res.status(400).json({error:'A valid follow-up date is required.'});
 const item={id:makeId('F'),patientId:patient.id,patient:patient.name,phone:patient.phone,email:patient.email,due,channel:['WhatsApp','SMS','Email'].includes(req.body.channel)?req.body.channel:'WhatsApp',message:String(req.body.message||`Hello ${patient.name}, this is a reminder from your doctor's clinic about your follow-up appointment on ${due}.`),status:'Scheduled',consentToMessage:Boolean(patient.communicationConsent),createdAt:new Date().toISOString()};
 await addRecord('followup',item,d);res.status(201).json(item);
});
app.post('/api/followups/:id/send',auth,async(req,res)=>{
 if(!canManageClinic(req.user)) return res.status(403).json({error:'Clinic staff access required.'});
 const d=doctorFor(req.user),rows=await allRecords(d,'followup'),found=rows.find(x=>x.data.id===req.params.id);
 if(!found)return res.status(404).json({error:'Follow-up not found.'});
 const followup=found.data,patient=await findPatient(d,followup.patientId);
 if(!patient || !patient.communicationConsent)return res.status(409).json({error:'The patient has not opted in to clinic reminders. Obtain and record consent first.'});
 let delivery={sent:false,provider:'none',detail:'No messaging provider configured. Reminder has been prepared but not sent.'};
 try{
  if(followup.channel==='WhatsApp' && process.env.WHATSAPP_CLOUD_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID){
   const response=await fetch(`https://graph.facebook.com/v20.0/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`,{method:'POST',headers:{Authorization:`Bearer ${process.env.WHATSAPP_CLOUD_TOKEN}`,'Content-Type':'application/json'},body:JSON.stringify({messaging_product:'whatsapp',to:String(patient.phone||'').replace(/\D/g,''),type:'text',text:{body:followup.message}})});
   const payload=await response.json();if(!response.ok)throw new Error(payload.error?.message||`WhatsApp HTTP ${response.status}`);delivery={sent:true,provider:'WhatsApp Cloud API',detail:'Message accepted by WhatsApp provider.'};
  } else if(followup.channel==='SMS' && process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_FROM){
   const params=new URLSearchParams({To:String(patient.phone||''),From:process.env.TWILIO_FROM,Body:followup.message});
   const authHeader=Buffer.from(`${process.env.TWILIO_ACCOUNT_SID}:${process.env.TWILIO_AUTH_TOKEN}`).toString('base64');
   const response=await fetch(`https://api.twilio.com/2010-04-01/Accounts/${process.env.TWILIO_ACCOUNT_SID}/Messages.json`,{method:'POST',headers:{Authorization:`Basic ${authHeader}`,'Content-Type':'application/x-www-form-urlencoded'},body:params});
   const payload=await response.json();if(!response.ok)throw new Error(payload.message||`Twilio HTTP ${response.status}`);delivery={sent:true,provider:'Twilio SMS',detail:'Message accepted by Twilio.'};
  } else if(followup.channel==='Email' && process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS){
   const nodemailer=(await import('nodemailer')).default;const transporter=nodemailer.createTransport({host:process.env.SMTP_HOST,port:Number(process.env.SMTP_PORT||587),secure:process.env.SMTP_SECURE==='true',auth:{user:process.env.SMTP_USER,pass:process.env.SMTP_PASS}});
   await transporter.sendMail({from:process.env.SMTP_FROM||process.env.SMTP_USER,to:patient.email,subject:'Follow-up reminder from your clinic',text:followup.message});delivery={sent:true,provider:'SMTP email',detail:'Email accepted by SMTP server.'};
  }
 }catch(error){return res.status(502).json({error:`Reminder delivery failed: ${error.message}`});}
 const updated={...followup,status:delivery.sent?'Sent':'Scheduled',lastDelivery:delivery,updatedAt:new Date().toISOString()};
 if(mongoReady){const rec=await Record.findOne({type:'followup',doctorId:d,'data.id':followup.id});if(rec){rec.data=updated;await rec.save();}}
 else {const rec=local.records.find(x=>x.type==='followup'&&x.doctorId===d&&x.data.id===followup.id);if(rec){rec.data=updated;await saveLocal();}}
 await addRecord('notification',{id:makeId('MSG'),patientId:patient.id,followupId:followup.id,channel:followup.channel,...delivery,createdAt:new Date().toISOString()},d);
 res.json({followup:updated,delivery});
});
app.post('/api/team/assistants',auth,async(req,res)=>{
 if(req.user.role!=='doctor')return res.status(403).json({error:'Only the doctor can create clinic assistant accounts.'});
 const name=String(req.body.name||'').trim(),email=String(req.body.email||'').trim().toLowerCase(),password=String(req.body.password||'');
 if(!name||!email.includes('@')||password.length<8)return res.status(400).json({error:'Name, valid email, and a password of at least 8 characters are required.'});
 const exists=mongoReady?await User.findOne({email}):local.users.find(u=>u.email===email);if(exists)return res.status(409).json({error:'An account already uses this email.'});
 const assistant={name,email,password:await bcrypt.hash(password,10),role:'assistant',doctorId:doctorFor(req.user)};
 if(mongoReady)await User.create(assistant);else{local.users.push(assistant);await saveLocal();}
 res.status(201).json({name,email,role:'assistant',doctorId:doctorFor(req.user)});
});
app.get('/api/analytics',auth,async(req,res)=>{
 if(!canViewRevenue(req.user))return res.status(403).json({error:'Only the doctor can view clinic revenue analytics.'});
 const rows=await allRecords(doctorFor(req.user),'transaction'),total=rows.reduce((sum,x)=>sum+Number(x.data.amount||0),0);
 const byMonth=new Map();for(const row of rows){const month=String(row.data.date||'').slice(0,7)||'Undated';byMonth.set(month,(byMonth.get(month)||0)+Number(row.data.amount||0));}
 const months=[...byMonth.entries()].sort((a,b)=>a[0].localeCompare(b[0])).slice(-12).map(([month,revenue])=>({month,revenue}));
 const now=new Date(),thisMonth=now.toISOString().slice(0,7),previousDate=new Date(now.getFullYear(),now.getMonth()-1,1),lastMonth=previousDate.toISOString().slice(0,7);
 const current=byMonth.get(thisMonth)||0,previous=byMonth.get(lastMonth)||0;
 res.json({revenue:total,visits:rows.length,average:rows.length?Math.round(total/rows.length):0,transactions:rows.map(x=>x.data),months,currentMonth:{month:thisMonth,revenue:current},previousMonth:{month:lastMonth,revenue:previous},changePercent:previous?Math.round((current-previous)/previous*100):null});
});
app.post('/api/analytics/ask',auth,async(req,res)=>{
 if(!canViewRevenue(req.user))return res.status(403).json({error:'Only the doctor can view clinic revenue analytics.'});
 const question=String(req.body.question||'').trim();if(!question)return res.status(400).json({error:'Enter a revenue question.'});
 const rows=await allRecords(doctorFor(req.user),'transaction');
 const summary={totalRevenue:rows.reduce((sum,x)=>sum+Number(x.data.amount||0),0),paidVisits:rows.length,byMonth:{}};
 for(const row of rows){const month=String(row.data.date||'').slice(0,7)||'Undated';summary.byMonth[month]=(summary.byMonth[month]||0)+Number(row.data.amount||0);}
 const now=new Date(),current=now.toISOString().slice(0,7),priorDate=new Date(now.getFullYear(),now.getMonth()-1,1),prior=priorDate.toISOString().slice(0,7);
 const evidence={question,summary,currentMonth:{month:current,revenue:summary.byMonth[current]||0},previousMonth:{month:prior,revenue:summary.byMonth[prior]||0}};
 try{const response=await fetch(`${process.env.OLLAMA_URL||'http://127.0.0.1:11434'}/api/generate`,{method:'POST',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(18000),body:JSON.stringify({model:process.env.OLLAMA_MODEL||'qwen2.5:3b',prompt:`Answer the doctor's clinic revenue question using only this data. Do not invent figures. If the data cannot answer, say so. Show currency as Rs. Data: ${JSON.stringify(evidence)}\nQuestion: ${question}`,stream:false,options:{temperature:0.1}})});
  if(!response.ok)throw new Error(`Ollama HTTP ${response.status}`);const payload=await response.json();return res.json({answer:payload.response||'No answer generated.',source:'Ollama using recorded transaction totals',evidence});
 }catch(error){const change=evidence.previousMonth.revenue?Math.round((evidence.currentMonth.revenue-evidence.previousMonth.revenue)/evidence.previousMonth.revenue*100):null;return res.json({answer:`Recorded revenue is Rs ${summary.totalRevenue.toLocaleString()} across ${summary.paidVisits} transactions. ${current}: Rs ${evidence.currentMonth.revenue.toLocaleString()}; ${prior}: Rs ${evidence.previousMonth.revenue.toLocaleString()}. ${change===null?'There is no previous-month comparison baseline.':`The month-to-month change is ${change>=0?'up':'down'} ${Math.abs(change)}%.`} AI explanation is unavailable, so this is a direct calculation.`,source:'Calculated from clinic records',evidence});}
});

app.get('/api/forecast',auth,async(req,res)=>{
 if(!canManageClinic(req.user))return res.status(403).json({error:'Clinic planning is available to clinic staff.'});
 const d=doctorFor(req.user),rows=await allRecords(d,'appointment');
 const valid=rows.map(x=>x.data).filter(x=>/^\d{4}-\d{2}-\d{2}$/.test(x.date||''));
 const weekdayCounts=[0,0,0,0,0,0,0],totals=[0,0,0,0,0,0,0];
 const cutoff=Date.now()-56*86400000;
 for(const a of valid){const date=new Date(`${a.date}T00:00:00Z`),day=date.getUTCDay();if(date.getTime()>=cutoff){weekdayCounts[day]+=1;totals[day]+=1;}}
 const weekday=new Date(Date.now()+86400000).getUTCDay(),baseline=totals[weekday]?weekdayCounts[weekday]/8:valid.length/Math.max(1,8);
 let weather=null;
 const lat=Number(req.query.lat),lon=Number(req.query.lon);
 if(Number.isFinite(lat)&&Number.isFinite(lon)&&Math.abs(lat)<=90&&Math.abs(lon)<=180){
  try{const wr=await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&daily=temperature_2m_min,temperature_2m_max,precipitation_probability_max&forecast_days=3&timezone=auto`,{signal:AbortSignal.timeout(7000)});if(wr.ok){const w=await wr.json();weather={dates:w.daily?.time||[],min:w.daily?.temperature_2m_min||[],max:w.daily?.temperature_2m_max||[],rainProbability:w.daily?.precipitation_probability_max||[]};}}catch{}
 }
 const reasons=valid.map(x=>String(x.reason||'').toLowerCase());const feverShare=reasons.length?reasons.filter(x=>/fever|bukhar|بخار|cough|khansi|کھانسی/.test(x)).length/reasons.length:0;
 const coldForecast=weather?.min?.some(t=>Number(t)<15)||false;
 const weatherSignal=coldForecast&&feverShare>=0.2?'Cold forecast plus historical fever/cough visits: consider keeping flexible acute-care capacity.':coldForecast?'Cold weather forecast; historical symptom data is limited, so do not assume higher demand.':'No strong cold-weather signal in the available forecast.';
 res.json({baselineNextDay:Math.round(baseline*10)/10,weekday:['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'][weekday],sampleAppointments:valid.length,feverCoughShare:Math.round(feverShare*100),weather,weatherSignal,limitations:'Planning estimate from this clinic\'s recorded appointments and public weather forecast. It is not a validated prediction and must not be used to triage patients.'});
});
app.get('/api/patient/portal',auth,async(req,res)=>{
 if(req.user.role!=='patient')return res.status(403).json({error:'Patient portal access only.'});
 const patientId=String(req.user.patientId||''),rows=await allRecords(doctorFor(req.user));
 const portal=buildPatientPortalView(rows,patientId);
 if(!portal.patient)return res.status(404).json({error:'Patient profile not found. Contact the clinic.'});
 res.json(portal);
});

app.post('/api/consultation/analyze',auth,async(req,res)=>{
 if(!canManageClinic(req.user)) return res.status(403).json({error:'Clinical assistant access is restricted to the doctor and assigned clinic staff.'});
 const rawSegments=Array.isArray(req.body?.segments)?req.body.segments:[];
 const analysis=analyzeConsultation(rawSegments);
 let source='clinical review rules';
 if(req.body?.useAI===true){
  const patientSegments=rawSegments.filter(item=>String(item?.speaker||'').toLowerCase().includes('patient'))
   .map(item=>({text:String(item?.text||'').slice(0,1200)})).filter(item=>item.text.trim()).slice(0,80);
  if(patientSegments.length){
   const prompt=`You are a cautious multilingual clinical documentation assistant. Patient statements may be in Urdu script, Roman Urdu, English, or mixed Urdu-English. Understand the original wording directly; do not require it to be translated into English first. Suggest up to 5 simple clinical assessment or information-gathering actions for a licensed doctor to consider. Do not diagnose, prescribe, recommend medication, or create orders. Do not claim an action is completed. Every suggestion MUST include a trigger that is an exact substring copied unchanged from one of the supplied patient statements, preserving Urdu script or Roman Urdu when used. Return only JSON in this exact shape: {"suggestions":[{"action":"short clinician-facing action in English","trigger":"exact original patient quote substring"}]}. If no useful action is justified, return {"suggestions":[]}. Patient statements: ${JSON.stringify(patientSegments)}`;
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
 if(!canManageClinic(req.user)) return res.status(403).json({error:'Clinical AI tools are restricted to the doctor and assigned clinic staff.'});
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
app.get('/api/reports/:patientId',auth,async(req,res)=>{
 if(req.user.role==='patient' && req.user.patientId!==req.params.patientId) return res.status(403).json({error:'You can only view your own reports.'});
 if(!canManageClinic(req.user) && req.user.role!=='patient') return res.status(403).json({error:'Access denied.'});
 const rows=await allRecords(doctorFor(req.user),'lab');res.json(rows.filter(x=>x.data.patientId===req.params.patientId && (req.user.role!=='patient'||x.data.status==='Report Ready')).map(x=>req.user.role==='patient'?({id:x.data.id,test:x.data.test,status:x.data.status,result:x.data.result,date:x.data.date}):x.data));
});
async function deliverAutomaticFollowup(followup, doctorId){
 const patient=await findPatient(doctorId,followup.patientId);
 if(!patient?.communicationConsent) return false;
 let provider='';
 if(followup.channel==='WhatsApp' && process.env.WHATSAPP_CLOUD_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID){
  const response=await fetch(`https://graph.facebook.com/v20.0/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`,{method:'POST',headers:{Authorization:`Bearer ${process.env.WHATSAPP_CLOUD_TOKEN}`,'Content-Type':'application/json'},body:JSON.stringify({messaging_product:'whatsapp',to:String(patient.phone||'').replace(/\D/g,''),type:'text',text:{body:followup.message}})});const payload=await response.json();if(!response.ok)throw new Error(payload.error?.message||`WhatsApp HTTP ${response.status}`);provider='WhatsApp Cloud API';
 } else if(followup.channel==='SMS' && process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_FROM){
  const params=new URLSearchParams({To:String(patient.phone||''),From:process.env.TWILIO_FROM,Body:followup.message});const authHeader=Buffer.from(`${process.env.TWILIO_ACCOUNT_SID}:${process.env.TWILIO_AUTH_TOKEN}`).toString('base64');const response=await fetch(`https://api.twilio.com/2010-04-01/Accounts/${process.env.TWILIO_ACCOUNT_SID}/Messages.json`,{method:'POST',headers:{Authorization:`Basic ${authHeader}`,'Content-Type':'application/x-www-form-urlencoded'},body:params});const payload=await response.json();if(!response.ok)throw new Error(payload.message||`Twilio HTTP ${response.status}`);provider='Twilio SMS';
 } else if(followup.channel==='Email' && process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS){
  const nodemailer=(await import('nodemailer')).default;const transporter=nodemailer.createTransport({host:process.env.SMTP_HOST,port:Number(process.env.SMTP_PORT||587),secure:process.env.SMTP_SECURE==='true',auth:{user:process.env.SMTP_USER,pass:process.env.SMTP_PASS}});await transporter.sendMail({from:process.env.SMTP_FROM||process.env.SMTP_USER,to:patient.email,subject:'Follow-up reminder from your clinic',text:followup.message});provider='SMTP email';
 } else return false;
 const updated={...followup,status:'Sent',lastDelivery:{sent:true,provider,detail:'Automatically sent on the follow-up due date.'},updatedAt:new Date().toISOString()};
 if(mongoReady){const rec=await Record.findOne({type:'followup',doctorId,'data.id':followup.id});if(rec){rec.data=updated;await rec.save();}}
 else {const rec=local.records.find(x=>x.type==='followup'&&x.doctorId===doctorId&&x.data.id===followup.id);if(rec){rec.data=updated;await saveLocal();}}
 await addRecord('notification',{id:makeId('MSG'),patientId:patient.id,followupId:followup.id,channel:followup.channel,sent:true,provider,createdAt:new Date().toISOString()},doctorId);
 return true;
}
async function processDueFollowups(){
 if(process.env.AUTO_FOLLOWUP_ENABLED!=='true') return;
 const today=new Date().toISOString().slice(0,10);
 const rows=mongoReady?await Record.find({type:'followup'}).lean():local.records.filter(x=>x.type==='followup');
 for(const row of rows){const followup=row.data,doctorId=row.doctorId;if(followup.status!=='Scheduled'||String(followup.due||'')>today)continue;try{await deliverAutomaticFollowup(followup,doctorId);}catch(error){console.error('Automatic follow-up delivery failed:',followup.id,error.message);}}
}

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
 app.listen(PORT,'127.0.0.1',()=>{console.log(`CarePilot API listening on 127.0.0.1:${PORT}`);if(process.env.AUTO_FOLLOWUP_ENABLED==='true'){console.log('Automatic follow-up scheduler enabled (15-minute interval).');processDueFollowups().catch(error=>console.error('Follow-up scheduler error:',error.message));setInterval(()=>processDueFollowups().catch(error=>console.error('Follow-up scheduler error:',error.message)),15*60*1000).unref();}});
}
start().catch(e=>{console.error(e);process.exit(1);});
