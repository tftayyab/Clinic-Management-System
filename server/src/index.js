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
import { buildInvestigationSuggestions, buildPatientHistorySummary, formatInvestigationSuggestions } from './ai.js';
import { doctorFor, canManageClinic, canViewRevenue, canReleaseLabReport, hasAppointmentConflict, buildPatientPortalView } from './workspace.js';
dotenv.config();

const app = express();
app.use(cors({origin:true,credentials:true}));
app.use(express.json({limit:'12mb'}));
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
 {id:'P-1001',name:'Ali Raza',age:28,phone:'0300-0000001',gender:'Male',allergies:'None known',history:'Seasonal flu (2025), mild fever last winter',currentMedications:'None reported'},
 {id:'P-1002',name:'Hira Noor',age:34,phone:'0300-0000002',gender:'Female',allergies:'Penicillin',history:'Migraine; previous CBC normal',currentMedications:'Medication history to verify'},
 {id:'P-1003',name:'Usman Tariq',age:46,phone:'0300-0000003',gender:'Male',allergies:'None known',history:'Hypertension follow-up',currentMedications:'Antihypertensive medication — verify name and dose'},
 {id:'P-1004',name:'Farah Siddiqui',age:29,phone:'0300-0000004',gender:'Female',allergies:'None known',history:'Iron deficiency noted in a prior visit; reports intermittent fatigue',currentMedications:'Oral iron — verify current use'},
 {id:'P-1005',name:'Bilal Ahmed',age:52,phone:'0300-0000005',gender:'Male',allergies:'Sulfa medicines — reaction not recorded',history:'Hypertension and raised cholesterol in previous clinic notes',currentMedications:'Medication list requires reconciliation'},
 {id:'P-1006',name:'Zainab Ali',age:41,phone:'0300-0000006',gender:'Female',allergies:'None known',history:'Type 2 diabetes follow-up; previous HbA1c report on file',currentMedications:'Diabetes medicines — verify names and doses'},
 {id:'P-1007',name:'Hamza Shah',age:19,phone:'0300-0000007',gender:'Male',allergies:'Dust sensitivity reported',history:'Intermittent wheeze; prior asthma assessment',currentMedications:'Inhaler use to verify'},
 {id:'P-1008',name:'Sana Malik',age:24,phone:'0300-0000008',gender:'Female',allergies:'None known',history:'Previous low haemoglobin; fatigue follow-up',currentMedications:'None recorded'},
 {id:'P-1009',name:'Imran Qureshi',age:63,phone:'0300-0000009',gender:'Male',allergies:'Aspirin sensitivity — verify reaction',history:'Cardiovascular risk review and previous ECG report',currentMedications:'Requires medication reconciliation'},
 {id:'P-1010',name:'Maryam Aslam',age:37,phone:'0300-0000010',gender:'Female',allergies:'None known',history:'Thyroid follow-up; previous thyroid function tests',currentMedications:'Thyroid medicine — verify dose'},
 {id:'P-1011',name:'Ahmed Raza',age:31,phone:'0300-0000011',gender:'Male',allergies:'None known',history:'Recurrent acidity and upper abdominal discomfort',currentMedications:'Occasional over-the-counter antacid reported'},
 {id:'P-1012',name:'Noor Fatima',age:55,phone:'0300-0000012',gender:'Female',allergies:'Latex sensitivity reported',history:'Knee pain and osteoarthritis assessment',currentMedications:'Pain medicines to verify'},
 {id:'P-1013',name:'Danish Iqbal',age:44,phone:'0300-0000013',gender:'Male',allergies:'None known',history:'Recurrent cough; previous chest examination recorded',currentMedications:'None recorded'},
 {id:'P-1014',name:'Areeba Khan',age:27,phone:'0300-0000014',gender:'Female',allergies:'None known',history:'Headache assessment; symptom diary recommended previously',currentMedications:'None recorded'},
 {id:'P-1015',name:'Omar Farooq',age:60,phone:'0300-0000015',gender:'Male',allergies:'None known',history:'Blood pressure and renal function monitoring',currentMedications:'Medication list requires verification'},
 {id:'P-1016',name:'Maham Tariq',age:32,phone:'0300-0000016',gender:'Female',allergies:'Amoxicillin — rash reported',history:'Recent urinary symptoms; previous urinalysis record',currentMedications:'None recorded'},
 {id:'P-1017',name:'Rehan Siddiqui',age:39,phone:'0300-0000017',gender:'Male',allergies:'None known',history:'Intermittent low back pain; previous physiotherapy referral',currentMedications:'None recorded'},
 {id:'P-1018',name:'Ayesha Noor',age:48,phone:'0300-0000018',gender:'Female',allergies:'None known',history:'Diabetes and blood pressure monitoring',currentMedications:'Medication list requires reconciliation'}
];
async function saveLocal(){await fs.mkdir(path.dirname(DB_FILE),{recursive:true});await fs.writeFile(DB_FILE,JSON.stringify(local,null,2));}
async function loadLocal(){
 try { local=JSON.parse(await fs.readFile(DB_FILE,'utf8')); }
 catch { local={users:[],records:[]}; }
 for(const u of demoUsers){
  if(!local.users.some(x=>x.email===u.email)) local.users.push({...u,password:await bcrypt.hash(u.password,10)});
 }
 // Versioned fictional sample dataset. A seed marker prevents duplicates on reruns,
 // while allowing existing users to receive additional demo records after upgrades.
 const seedVersion = Number(local.seedVersion || 0);
 if (seedVersion < 4) {
  const d='doctor@carepilot.demo';
  const today = new Date();
  const day = offset => { const date=new Date(today); date.setDate(date.getDate()+offset); return date.toISOString().slice(0,10); };
  const existingPatientIds = new Set(local.records.filter(row=>row.type==='patient' && row.doctorId===d).map(row=>row.data.id));
  for (const patient of demoPatients) {
   if (!existingPatientIds.has(patient.id)) local.records.push({type:'patient',doctorId:d,data:{...patient,communicationConsent:false,isDemo:true},createdAt:new Date().toISOString()});
  }
  const hasId = (type,id) => local.records.some(row=>row.type===type && row.doctorId===d && row.data.id===id);
  const appointmentReasons = ['Fever and cough review','Headache follow-up','Blood pressure review','Fatigue assessment','Diabetes follow-up','Breathing symptoms','Abdominal discomfort','Routine clinic review','Prescription review','Laboratory result discussion'];
  const timeSlots = ['09:00','09:30','10:00','10:30','11:00','11:30','12:00','12:30','14:00','14:30','15:00','15:30'];
  demoPatients.forEach((patient,index)=>{
   for (let visit=0; visit<3; visit++) {
    const id=`A-DEMO-${patient.id}-${visit}`;
    if (!hasId('appointment',id)) {
     const offset = visit===0 ? -((index*3+4)%24+1) : visit===1 ? -((index*2+1)%11+1) : (index%7)+1;
     const status = visit===0 ? 'Completed' : visit===1 ? (index%3===0?'No-show':'Completed') : 'Upcoming';
     local.records.push({type:'appointment',doctorId:d,data:{id,patientId:patient.id,patient:patient.name,date:day(offset),time:timeSlots[(index+visit*2)%timeSlots.length],status,reason:appointmentReasons[(index+visit)%appointmentReasons.length],isDemo:true},createdAt:new Date().toISOString()});
    }
   }
   const transactionId=`T-DEMO-${patient.id}`;
   if (!hasId('transaction',transactionId)) local.records.push({type:'transaction',doctorId:d,data:{id:transactionId,patientId:patient.id,patient:patient.name,amount:[1200,1500,1800,2000,2500][index%5],date:day(-((index*2)%28)),method:['Cash','Card','Bank transfer'][index%3],notes:'Fictional sample payment',isDemo:true},createdAt:new Date().toISOString()});
  });
  const labSeeds = [
   ['P-1001','Complete Blood Count','Report Ready','Sample values entered for UI demonstration only.'],
   ['P-1004','Ferritin','Report Ready','Fictional demo result. Not for clinical use.'],
   ['P-1006','HbA1c','Processing','Sample request for UI demonstration.'],
   ['P-1009','ECG','Report Ready','Fictional demonstration summary; not an actual ECG interpretation.'],
   ['P-1010','Thyroid Function Tests','Requested','Fictional sample request.'],
   ['P-1013','Chest X-ray','Processing','Fictional sample request; no image attached.'],
   ['P-1015','Renal Function Tests','Report Ready','Fictional demo report. Not for clinical use.'],
   ['P-1016','Urine Routine Examination','Requested','Fictional sample request.']
  ];
  labSeeds.forEach((entry,index)=>{
   const [patientId,test,status,result]=entry,patient=demoPatients.find(item=>item.id===patientId),id=`L-DEMO-${patientId}`;
   if(patient&&!hasId('lab',id))local.records.push({type:'lab',doctorId:d,data:{id,patientId,patient:patient.name,test,status,result,date:day(-((index*3)%15)),priority:index===3?'Urgent':'Routine',isDemo:true},createdAt:new Date().toISOString()});
  });
  demoPatients.slice(0,10).forEach((patient,index)=>{
   const id=`N-DEMO-${patient.id}`;
   if (!hasId('note',id)) local.records.push({type:'note',doctorId:d,data:{id,patientId:patient.id,patient:patient.name,content:`DEMO NOTE — fictional sample only.
Visit focus: ${appointmentReasons[index%appointmentReasons.length]}.
History: ${patient.history}.
Current medicines: ${patient.currentMedications||'Not recorded'}.
Examination, assessment and treatment: Not entered in this sample.
Doctor review required before any real-world use.`,status:'Doctor approved',approvedAt:day(-((index%12)+1)),isDemo:true},createdAt:new Date().toISOString()});
  });
  demoPatients.slice(2,11).filter((_,index)=>index%2===0).forEach((patient,index)=>{
   const id=`F-DEMO-${patient.id}`;
   if(!hasId('followup',id))local.records.push({type:'followup',doctorId:d,data:{id,patientId:patient.id,patient:patient.name,due:day(index-2),status:index===0?'Due':'Scheduled',channel:'WhatsApp',message:'DEMO ONLY — reminder preview, not sent.',consentToMessage:false,isDemo:true},createdAt:new Date().toISOString()});
  });
  const demoDocuments = [
   {id:'DOC-DEMO-P1001-RX',patientId:'P-1001',documentType:'Prescription',sourceName:'demo-prescription-ali.jpg',summary:'Fictional sample prescription uploaded for image-review interface testing. No real medicine order.',extractedText:'DEMO ONLY — not a real prescription. Handwritten medicine details intentionally omitted.',medications:[],labValues:[],uncertainFields:['Sample prescription fields require verification against an original image.'],status:'Needs doctor review'},
   {id:'DOC-DEMO-P1004-LAB',patientId:'P-1004',documentType:'Lab report',sourceName:'demo-ferritin-report.png',summary:'Fictional sample lab report for interface demonstration only.',extractedText:'DEMO ONLY — fictional report, no clinical value.',medications:[],labValues:[{test:'Ferritin',value:'35',unit:'ng/mL',referenceRange:'Sample range only',flag:'Demo'}],uncertainFields:['Sample data only — never use for clinical decisions.'],status:'Needs doctor review'},
   {id:'DOC-DEMO-P1006-RX',patientId:'P-1006',documentType:'Prescription',sourceName:'demo-diabetes-prescription.jpg',summary:'Fictional prescription-upload example. Medicine and dosage details are deliberately not provided.',extractedText:'DEMO ONLY — fictional prescription image metadata.',medications:[],labValues:[],uncertainFields:['Medication name and dose intentionally not supplied.'],status:'Patient submitted'}
  ];
  for(const item of demoDocuments){const patient=demoPatients.find(p=>p.id===item.patientId);if(patient&&!hasId('documentReview',item.id))local.records.push({type:'documentReview',doctorId:d,data:{...item,patient:patient.name,createdAt:new Date().toISOString(),isDemo:true},createdAt:new Date().toISOString()});}
  local.seedVersion=5;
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
  result.documents=ownRows.filter(x=>x.type==='documentReview').map(x=>({id:x.data.id,documentType:x.data.documentType,sourceName:x.data.sourceName,summary:x.data.summary,status:x.data.status,createdAt:x.data.createdAt}));
  result.transactions=[];
  return res.json(result);
 }
 const visibleTypes=req.user.role==='doctor'?['patient','appointment','note','lab','followup','transaction','documentReview']:['patient','appointment','note','lab','followup','documentReview'];
 for(const type of visibleTypes) result[type==='patient'?'patients':type==='appointment'?'appointments':type==='followup'?'followups':type==='transaction'?'transactions':type==='note'?'notes':type==='documentReview'?'documents':'labs']=rows.filter(x=>x.type===type).map(x=>x.data);
 if(req.user.role!=='doctor') result.transactions=[];
 if(req.user.role==='doctor'){
  result.assistants=local.users.filter(u=>u.role==='assistant' && u.doctorId===doctorFor(req.user)).map(({password,...u})=>u);
  if(mongoReady){ result.assistants=(await User.find({role:'assistant',doctorId:doctorFor(req.user)}).select('-password').lean()).map(u=>({name:u.name,email:u.email,role:u.role,doctorId:u.doctorId})); }
 } else result.assistants=[];
 res.json(result);
});
app.post('/api/records/:type',auth,async(req,res)=>{
 if(!canManageClinic(req.user)) return res.status(403).json({error:"Only the doctor's clinic team can create clinic records."});
 const allowed=['note','patient','appointment','lab','followup','transaction','documentReview'];
 if(!allowed.includes(req.params.type)) return res.status(400).json({error:'Unsupported record type'});
 const data={...req.body};
 if(req.params.type==='note' && (data.status!=='Doctor approved' || req.user.role!=='doctor')) return res.status(403).json({error:'Only a signed-in doctor can approve and save clinical notes'});
 if(req.params.type==='documentReview' && req.user.role!=='doctor') data.status='Needs doctor review';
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
  const patientSegments=rawSegments.filter(item=>String(item?.speaker||'').toLowerCase()!=='doctor')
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

// Clinical document review stores extracted fields only; uploaded image bytes are never persisted.
app.post('/api/documents',auth,async(req,res)=>{
 const doctorId=doctorFor(req.user);
 const patientId=req.user.role==='patient'?String(req.user.patientId||''):String(req.body.patientId||'');
 if(req.user.role!=='patient'&&!canManageClinic(req.user))return res.status(403).json({error:'Clinic access required.'});
 if(!patientId)return res.status(400).json({error:'A patient profile is required.'});
 const patient=await findPatient(doctorId,patientId);if(!patient)return res.status(404).json({error:'Patient record not found in this clinic.'});
 const analysis=req.body.analysis&&typeof req.body.analysis==='object'?req.body.analysis:{};
 const item={id:makeId('DOC'),patientId,patient:patient.name,documentType:String(analysis.documentType||req.body.documentType||'Medical document').slice(0,80),sourceName:String(req.body.sourceName||'Uploaded image').slice(0,180),summary:String(analysis.summary||'').slice(0,5000),extractedText:String(analysis.extractedText||'').slice(0,12000),medications:Array.isArray(analysis.medications)?analysis.medications.slice(0,30):[],labValues:Array.isArray(analysis.labValues)?analysis.labValues.slice(0,50):[],uncertainFields:Array.isArray(analysis.uncertainFields)?analysis.uncertainFields.slice(0,40):[],status:req.user.role==='patient'?'Patient submitted':'Needs doctor review',createdAt:new Date().toISOString(),reviewedBy:null,isDemo:false};
 await addRecord('documentReview',item,doctorId);res.status(201).json(item);
});
app.put('/api/documents/:id/review',auth,async(req,res)=>{
 if(req.user.role!=='doctor')return res.status(403).json({error:'Only the doctor can approve extracted medical document details.'});
 const doctorId=doctorFor(req.user),rows=await allRecords(doctorId,'documentReview'),found=rows.find(row=>row.data.id===req.params.id);
 if(!found)return res.status(404).json({error:'Document review not found.'});
 const updated={...found.data,status:'Doctor reviewed',reviewedBy:req.user.email,reviewedAt:new Date().toISOString(),reviewNote:String(req.body.reviewNote||'').slice(0,1000)};
 if(mongoReady){const record=await Record.findOne({type:'documentReview',doctorId,'data.id':req.params.id});record.data=updated;await record.save();}
 else{const record=local.records.find(row=>row.type==='documentReview'&&row.doctorId===doctorId&&row.data.id===req.params.id);record.data=updated;await saveLocal();}
 res.json(updated);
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

async function callTextModel(prompt, timeoutMs=90000){
 const response=await fetch(`${process.env.OLLAMA_URL||'http://127.0.0.1:11434'}/api/generate`,{
  method:'POST',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(timeoutMs),
  body:JSON.stringify({model:process.env.OLLAMA_MODEL||'qwen2.5:3b',prompt,stream:false,options:{temperature:0.15}})
 });
 if(!response.ok)throw new Error(`Ollama returned HTTP ${response.status}`);
 const payload=await response.json();return String(payload.response||'').trim();
}
function extractJsonObject(value){
 const text=String(value||'').trim().replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,'');
 try{return JSON.parse(text);}catch{}
 const first=text.indexOf('{'),last=text.lastIndexOf('}');
 if(first>=0&&last>first){try{return JSON.parse(text.slice(first,last+1));}catch{}}
 return null;
}

app.post('/api/ai/romanize',auth,async(req,res)=>{
 if(!canManageClinic(req.user))return res.status(403).json({error:'Clinic AI access required.'});
 const segments=Array.isArray(req.body.segments)?req.body.segments.slice(0,80):[];
 const safe=segments.map(item=>({id:String(item.id||''),text:String(item.text||'').slice(0,1200)})).filter(item=>item.text.trim());
 const hasUrdu=safe.some(item=>/[؀-ۿ]/u.test(item.text));
 if(!hasUrdu)return res.json({converted:false,segments:safe,note:'No Urdu-script text required transliteration.'});
 const prompt=`You are a faithful Urdu-to-Roman-Urdu transliterator for a clinical transcript. Convert ONLY Urdu-script portions into widely understandable Roman Urdu (Latin letters). Keep any English words, English medical terms, numbers, units, punctuation and speaker meaning unchanged. Do NOT translate Urdu into English, summarize, correct uncertain speech, add words, infer medicines or alter numbers. Do not use Urdu/Arabic script in the output. Preserve the same segment IDs and segment order. Return only JSON: {"segments":[{"id":"same-id","text":"Roman Urdu with original English retained"}]}. If a word is unclear, write [unclear] rather than guessing. Source segments: ${JSON.stringify(safe)}`;
 try{
  const raw=await callTextModel(prompt,60000),parsed=extractJsonObject(raw),returned=Array.isArray(parsed?.segments)?parsed.segments:[];
  const byId=new Map(returned.map(item=>[String(item.id||''),String(item.text||'').trim()]));
  const converted=safe.map(item=>({id:item.id,text:byId.get(item.id)||item.text}));
  const valid=converted.every(item=>item.text && !/[؀-ۿ]/u.test(item.text));
  if(!valid) return res.json({converted:false,segments:safe,note:'Roman Urdu conversion was incomplete; original recognized text was preserved for review.'});
  res.json({converted:true,segments:converted,note:'Urdu speech was transliterated to Roman Urdu; English words were preserved.'});
 }catch(error){res.json({converted:false,segments:safe,note:`Roman Urdu conversion is unavailable (${error.message}). Original transcription was preserved.`});}
});

app.post('/api/ai/image',auth,async(req,res)=>{
 if(req.user.role!=='patient'&&!canManageClinic(req.user))return res.status(403).json({error:'Clinic or patient portal access required.'});
 const doctorId=doctorFor(req.user),patientId=req.user.role==='patient'?String(req.user.patientId||''):String(req.body.patientId||'');
 if(!patientId)return res.status(400).json({error:'Select a patient before analyzing an image.'});
 const patient=await findPatient(doctorId,patientId);if(!patient)return res.status(404).json({error:'Patient record not found in this clinic.'});
 const mimeType=String(req.body.mimeType||'').toLowerCase();
 if(!['image/jpeg','image/png','image/webp'].includes(mimeType))return res.status(415).json({error:'Upload a JPG, PNG or WEBP image.'});
 const encoded=String(req.body.imageBase64||'').replace(/^data:image\/(?:jpeg|png|webp);base64,/i,'').replace(/\s/g,'');
 if(!encoded||encoded.length>9_000_000||!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded))return res.status(400).json({error:'Image is empty, invalid or exceeds the 6 MB upload limit.'});
 const imageBuffer=Buffer.from(encoded,'base64');if(!imageBuffer.length||imageBuffer.length>6*1024*1024)return res.status(413).json({error:'Image exceeds the 6 MB upload limit.'});
 const prompt=`You are a careful document-reading assistant in a doctor's clinic. Read this image and return JSON only. The document may contain Urdu, English, Roman Urdu, printed text or handwriting. Write extracted information in English; transliterate Urdu medicine/instruction text into readable Roman Urdu where translation is uncertain. Never guess illegible handwriting, medicine name, strength, route, dosage, frequency, duration, dates, units or lab values. Put unclear items in uncertainFields with a short reason. Classify as one of: prescription, lab_report, referral, clinical_photo, other. For prescription: extract only legible medicines and instructions as fields {name,strength,dose,route,frequency,duration,confidence,sourceText}; use null when not readable. For lab report: extract only visible test values as {test,value,unit,referenceRange,flag,confidence}. For clinical_photo: give only a neutral visual description; do not diagnose, grade disease, prescribe, or infer cause. Do not state this is authentic or verify the prescriber. Output schema: {"documentType":"...","summary":"brief plain English summary","extractedText":"faithful visible text; no guesses","medications":[],"labValues":[],"uncertainFields":[],"reviewRequired":true,"safetyNote":"Doctor must verify every extracted item against the original image."}. Patient context for routing only: ${JSON.stringify({name:patient.name,age:patient.age,gender:patient.gender})}.`;
 try{
  const response=await fetch(`${process.env.OLLAMA_URL||'http://127.0.0.1:11434'}/api/chat`,{
   method:'POST',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(180000),
   body:JSON.stringify({model:process.env.OLLAMA_VISION_MODEL||'qwen2.5vl:3b',messages:[{role:'user',content:prompt,images:[encoded]}],format:'json',stream:false,options:{temperature:0.1}})
  });
  if(!response.ok)throw new Error(`Vision model returned HTTP ${response.status}`);
  const payload=await response.json(),raw=payload.message?.content||'',analysis=extractJsonObject(raw);
  if(!analysis||!analysis.documentType)throw new Error('The vision model returned an unreadable structured response. Try a clearer, well-lit image.');
  analysis.reviewRequired=true;
  analysis.safetyNote='AI extraction is a draft. Verify medicine names, doses, routes, dates and every value against the original image. It is not a prescription or diagnosis.';
  res.json({analysis,model:process.env.OLLAMA_VISION_MODEL||'qwen2.5vl:3b',storedImage:false});
 }catch(error){
  console.error('Clinical image analysis failed:',error.message);
  res.status(503).json({error:'Image analysis is unavailable. Check that the vision model is installed and Ollama is running.',detail:error.message});
 }
});

app.post('/api/ai/:task',auth,async(req,res)=>{
 if(!canManageClinic(req.user)) return res.status(403).json({error:'Clinical AI tools are restricted to the doctor and assigned clinic staff.'});
 const taskAliases={summary:'history',summarize:'history',tests:'recommend','suggest-tests':'recommend'};
 const task=taskAliases[req.params.task]||req.params.task;
 const text=String(req.body.text||'').trim().slice(0,16000);
 const patient=req.body.patient&&typeof req.body.patient==='object'?req.body.patient:{};
 const patientId=String(req.body.patientId||patient.id||'');
 const doctorId=doctorFor(req.user);
 const all=patientId?await allRecords(doctorId):[];
 const patientRecord=patientId?all.find(row=>row.type==='patient'&&row.data.id===patientId)?.data:null;
 if(patientId&&!patientRecord)return res.status(404).json({error:'The selected patient could not be found in this clinic.'});
 const patientContext=patientRecord||patient;
 const related=all.filter(row=>row.data?.patientId===patientId && row.type!=='patient');
 const historyFallback=buildPatientHistorySummary(patientContext,related);
 const common=`You are CarePilot, a careful clinical documentation assistant. Input may contain English, Urdu script and Roman Urdu in the same conversation. Understand code-switching. Write the response in clear English. Do not invent facts. Do not diagnose or prescribe. Clearly distinguish reported symptoms, clinician observations and unknowns. Any investigation must be phrased as a possible consideration for the doctor, never as an order. Use only the supplied patient record and text.`;
 if(task==='history'){
  const prompt=`${common}
Summarize the actual recorded history for a doctor in short sections: Patient profile; Allergies; Known history; Current medicines to reconcile; Previous appointments; Prior tests/reports; Previous approved notes; Important missing information to verify. Do not fill missing details. Source records:
${historyFallback}`;
  try{const result=await callTextModel(prompt,90000);return res.json({result:result||historyFallback,source:'Ollama summary grounded in clinic records',fallback: false});}
  catch(error){return res.json({result:historyFallback,source:'Structured clinic-record summary (AI model unavailable)',fallback:true,note:error.message});}
 }
 if(task==='recommend'){
  const context=[text,patientContext.history||'',patientContext.allergies||''].filter(Boolean).join('\n');
  const ruleSuggestions=buildInvestigationSuggestions(context);
  const fallback=formatInvestigationSuggestions(ruleSuggestions);
  if(!context.trim())return res.status(400).json({error:'Select a patient and enter symptoms or consultation details before requesting possible tests.'});
  const prompt=`${common}
Review this consultation and suggest at most 5 investigations a licensed doctor may consider. Include a short rationale, and an exact trigger phrase copied from the text. Never suggest a test solely because of a keyword if it is not clinically justified. State when examination/history must come first. Return concise plain English with bullets. Source context:
${context}
Patient history:
${historyFallback}`;
  try{
   const generated=await callTextModel(prompt,90000);
   const result=generated?`${generated}

Rule-based prompts from the recognized text:
${fallback}`:fallback;
   return res.json({result,source:'Ollama suggestions plus rule-based clinical prompts',fallback:false});
  }catch(error){
   return res.json({result:fallback,source:'Rule-based clinical prompts (AI model unavailable)',fallback:true,note:error.message});
  }
 }
 const prompts={
  scribe:`${common}
Create structured English clinical documentation with these headings: Patient complaints; Symptoms and duration; Medical history; Current medications; Relevant examination findings; Doctor's assessment; Measurements; Suggested clinical actions; Diagnosis (only if explicitly confirmed); Recommended tests (only if discussed); Treatment plan (only if stated); Follow-up instructions. Preserve speaker attribution and mark missing values Not stated. Transcript and context:
${text}`,
  forecast:`Summarize this clinic demand planning sample, state assumptions and limitations, and do not claim it is a validated prediction.
${text}`
 };
 const prompt=prompts[task];if(!prompt)return res.status(404).json({error:'Unknown AI task'});
 try{const result=await callTextModel(prompt,120000);res.json({result:result||'No response returned.'});}
 catch(error){res.status(503).json({error:'AI service unavailable. Check that Ollama is running and the configured model is downloaded.',detail:error.message});}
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
