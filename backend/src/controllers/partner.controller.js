import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import crypto from "crypto";
import pool from "../config/db.js";
import { generateTotpSecret, verifyTotp, encryptSecret, decryptSecret, otpauthUrl } from "../services/partnerTotp.service.js";

const CATEGORIES=["IDE","Official","Track","Media","Supportive","Prize","Community"];
const cleanUrl=(v,f)=>{if(v===undefined)return undefined;const u=String(v||"").trim();if(!u)return null;if(!/^https?:\/\//i.test(u))throw new Error(`${f} must start with http:// or https://.`);return u.slice(0,2048);};
const cleanPrizes=(v)=>{if(v===undefined)return undefined;const a=Array.isArray(v)?v:String(v||"").split("\n");return a.map(x=>String(x).trim()).filter(Boolean).slice(0,30).map(x=>x.slice(0,500));};
function parsePartner(body,partial=false){const o={};
 if(!partial||body.name!==undefined){o.name=String(body.name||"").trim().slice(0,160);if(!o.name)throw new Error("Partner name is required.");}
 if(!partial||body.category!==undefined){o.category=CATEGORIES.includes(body.category)?body.category:"Supportive";}
 if(body.logo_url!==undefined)o.logo_url=cleanUrl(body.logo_url,"Logo URL");else if(!partial)o.logo_url=null;
 if(body.website_url!==undefined)o.website_url=cleanUrl(body.website_url,"Website URL");else if(!partial)o.website_url=null;
 if(body.contact_name!==undefined)o.contact_name=String(body.contact_name||"").trim().slice(0,160)||null;
 if(body.contact_email!==undefined)o.contact_email=String(body.contact_email||"").trim().toLowerCase().slice(0,255)||null;
 if(body.assigned_event_id!==undefined)o.assigned_event_id=body.assigned_event_id||null;
 if(body.prizes!==undefined)o.prizes=cleanPrizes(body.prizes);else if(!partial)o.prizes=[];
 if(body.contribution!==undefined)o.contribution=String(body.contribution||"").trim().slice(0,1000)||null;
 return o;}
async function canManageEvent(req,eventId){if(!eventId)return req.user.role==="ADMIN"||req.user.role==="ORGANIZER";if(req.user.role==="ADMIN")return true;const{rows}=await pool.query(`SELECT organizer_id FROM hackathons WHERE id=$1`,[eventId]);return rows[0]&&String(rows[0].organizer_id)===String(req.user.id);}
async function loadPartner(req,id){const{rows}=await pool.query(`SELECT p.*,h.title AS assigned_event_title,m.file_name AS mou_file_name,m.uploaded_at AS mou_uploaded_at,h.organizer_id FROM partners p LEFT JOIN hackathons h ON h.id=p.assigned_event_id WHERE p.id=$1`,[id]);const p=rows[0];if(!p)return null;const ok=req.user.role==="ADMIN"||String(p.created_by)===String(req.user.id)||String(p.organizer_id)===String(req.user.id)||(!p.created_by&&!p.organizer_id);return ok?p:"FORBIDDEN";}
async function syncSponsorCard(p){if(!p.assigned_event_id||!p.website_url)return;const prizeText=(p.prizes||[]).join(" · ").slice(0,500)||p.contribution;
 await pool.query(`INSERT INTO hackathon_sponsors(hackathon_id,name,logo_url,website_url,prize_text,sort_order,partner_id,category,prizes)
 VALUES($1,$2,$3,$4,$5,10,$6,$7,$8::jsonb)
 ON CONFLICT(partner_id) WHERE partner_id IS NOT NULL DO UPDATE SET hackathon_id=EXCLUDED.hackathon_id,name=EXCLUDED.name,logo_url=EXCLUDED.logo_url,website_url=EXCLUDED.website_url,prize_text=EXCLUDED.prize_text,category=EXCLUDED.category,prizes=EXCLUDED.prizes,updated_at=NOW()`,
 [p.assigned_event_id,p.name,p.logo_url,p.website_url,prizeText,p.id,p.category,JSON.stringify(p.prizes||[])]);}

export async function listPartners(req,res){try{
 const{rows}=await pool.query(`SELECT p.*,h.title AS assigned_event_title,m.file_name AS mou_file_name,m.uploaded_at AS mou_uploaded_at,
  COALESCE((SELECT json_agg(json_build_object('id',a.id,'partner_login_id',a.partner_login_id,'name',a.name,'email',a.email,'category',a.category,'assigned_event_id',a.assigned_event_id,'is_active',a.is_active,'totp_enabled',a.totp_enabled,'last_login_at',a.last_login_at) ORDER BY a.created_at) FROM partner_accounts a WHERE a.partner_id=p.id),'[]') AS accounts
  FROM partners p LEFT JOIN hackathons h ON h.id=p.assigned_event_id LEFT JOIN partner_mou_uploads m ON m.partner_id=p.id
  WHERE $1='ADMIN' OR p.created_by=$2 OR h.organizer_id=$2 OR (p.created_by IS NULL AND h.organizer_id IS NULL)
  ORDER BY p.created_at DESC`,[req.user.role,req.user.id]);
 const sponsors=await pool.query(`SELECT s.*,h.title AS event_title FROM hackathon_sponsors s JOIN hackathons h ON h.id=s.hackathon_id WHERE $1='ADMIN' OR h.organizer_id=$2 ORDER BY h.title,s.sort_order`,[req.user.role,req.user.id]);
 const events=await pool.query(`SELECT id,title FROM hackathons WHERE $1='ADMIN' OR organizer_id=$2 ORDER BY created_at DESC`,[req.user.role,req.user.id]);
 res.json({success:true,partners:rows,sponsors:sponsors.rows,events:events.rows,categories:CATEGORIES});
}catch(e){console.error(e);res.status(500).json({success:false,message:"Could not load partners."});}}

export async function createPartner(req,res){try{const input=parsePartner(req.body||{});
 if(!(await canManageEvent(req,input.assigned_event_id)))return res.status(403).json({success:false,message:"Only this event's organizer can assign partners."});
 const{rows}=await pool.query(`INSERT INTO partners(name,category,logo_url,website_url,contact_name,contact_email,assigned_event_id,prizes,contribution,source,created_by)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,'Created from backend',$10) RETURNING *`,
 [input.name,input.category,input.logo_url,input.website_url,input.contact_name||null,input.contact_email||null,input.assigned_event_id||null,JSON.stringify(input.prizes||[]),input.contribution||null,req.user.id]);
 await syncSponsorCard(rows[0]);res.status(201).json({success:true,partner:rows[0],note:"Created from backend"});
}catch(e){res.status(e.code==="23505"?409:400).json({success:false,message:e.code==="23505"?"Partner already exists for this event.":e.message});}}

export async function updatePartner(req,res){try{const p=await loadPartner(req,req.params.id);if(!p)return res.status(404).json({success:false,message:"Partner not found"});if(p==="FORBIDDEN")return res.status(403).json({success:false,message:"Not your partner."});
 const input=parsePartner(req.body||{},true);if(input.assigned_event_id!==undefined&&!(await canManageEvent(req,input.assigned_event_id)))return res.status(403).json({success:false,message:"Only this event's organizer can assign partners."});
 const fields=Object.keys(input);if(!fields.length)return res.status(400).json({success:false,message:"Nothing to update."});
 const vals=fields.map(f=>f==="prizes"?JSON.stringify(input[f]):input[f]);
 const sets=fields.map((f,i)=>`${f}=$${i+1}${f==="prizes"?"::jsonb":""}`).join(",");
 const{rows}=await pool.query(`UPDATE partners SET ${sets},updated_at=NOW() WHERE id=$${fields.length+1} RETURNING *`,[...vals,req.params.id]);
 await syncSponsorCard(rows[0]);res.json({success:true,partner:rows[0]});
}catch(e){res.status(400).json({success:false,message:e.message});}}

export async function deletePartner(req,res){try{const p=await loadPartner(req,req.params.id);if(!p)return res.status(404).json({success:false,message:"Partner not found"});if(p==="FORBIDDEN")return res.status(403).json({success:false,message:"Not your partner."});
 await pool.query(`DELETE FROM partners WHERE id=$1`,[req.params.id]);res.json({success:true,message:"Partner removed."});
}catch(e){res.status(500).json({success:false,message:"Could not remove partner."});}}

const genPassword=()=>crypto.randomBytes(9).toString("base64url")+"!7";
const genLoginId=async()=>{for(let i=0;i<10;i++){const id="CC-PARTNER-"+crypto.randomBytes(3).toString("hex").toUpperCase();const{rows}=await pool.query(`SELECT 1 FROM partner_accounts WHERE partner_login_id=$1`,[id]);if(!rows.length)return id;}throw new Error("Could not generate partner ID");};

export async function createPartnerAccount(req,res){try{const p=await loadPartner(req,req.params.id);if(!p)return res.status(404).json({success:false,message:"Partner not found"});if(p==="FORBIDDEN")return res.status(403).json({success:false,message:"Not your partner."});
 const name=String(req.body?.name||p.contact_name||p.name).trim().slice(0,160);
 const email=String(req.body?.email||p.contact_email||"").trim().toLowerCase();
 if(!email||!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))return res.status(400).json({success:false,message:"Valid partner email is required to create ID/pass."});
 const password=String(req.body?.password||"").trim()||genPassword();if(password.length<8)return res.status(400).json({success:false,message:"Password must be at least 8 characters."});
 const secret=generateTotpSecret();const loginId=await genLoginId();
 const{rows}=await pool.query(`INSERT INTO partner_accounts(partner_id,partner_login_id,name,email,password_hash,totp_secret_encrypted,assigned_event_id,category,created_by)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id,partner_login_id,name,email,category,assigned_event_id,created_at`,
 [p.id,loginId,name,email,await bcrypt.hash(password,12),encryptSecret(secret),p.assigned_event_id,p.category,req.user.id]);
 // Credentials shown ONCE to organizer; never logged.
 res.status(201).json({success:true,account:rows[0],credentials:{partnerLoginId:loginId,email,password,totpSecret:secret,otpauthUrl:otpauthUrl(secret,email)},note:"Save now — password and 2FA key are shown only once. Created from backend."});
}catch(e){res.status(e.code==="23505"?409:400).json({success:false,message:e.code==="23505"?"Partner account email already exists.":e.message});}}

export async function resetPartnerAccount(req,res){try{const p=await loadPartner(req,req.params.id);if(!p||p==="FORBIDDEN")return res.status(403).json({success:false,message:"Not your partner."});
 const password=genPassword();const secret=generateTotpSecret();
 const{rows}=await pool.query(`UPDATE partner_accounts SET password_hash=$1,totp_secret_encrypted=$2,totp_enabled=TRUE,updated_at=NOW() WHERE id=$3 AND partner_id=$4 RETURNING id,partner_login_id,email`,
 [await bcrypt.hash(password,12),encryptSecret(secret),req.params.accountId,p.id]);
 if(!rows.length)return res.status(404).json({success:false,message:"Account not found"});
 res.json({success:true,credentials:{partnerLoginId:rows[0].partner_login_id,email:rows[0].email,password,totpSecret:secret,otpauthUrl:otpauthUrl(secret,rows[0].email)},note:"Shown only once."});
}catch(e){res.status(500).json({success:false,message:"Could not reset credentials."});}}

export async function partnerLogin(req,res){try{const login=String(req.body?.login||req.body?.email||"").trim().toLowerCase();const password=String(req.body?.password||"");const code=String(req.body?.totp||req.body?.code||"");
 const{rows}=await pool.query(`SELECT a.*,p.name AS partner_name,p.logo_url,p.prizes,p.contribution FROM partner_accounts a JOIN partners p ON p.id=a.partner_id WHERE LOWER(a.email)=$1 OR LOWER(a.partner_login_id)=$1`,[login]);
 const a=rows[0];if(!a||!a.is_active||!(await bcrypt.compare(password,a.password_hash)))return res.status(401).json({success:false,message:"Invalid partner ID/email or password."});
 if(a.totp_enabled&&!verifyTotp(decryptSecret(a.totp_secret_encrypted),code))return res.status(401).json({success:false,message:"Invalid 2FA code.",requiresTotp:true});
 await pool.query(`UPDATE partner_accounts SET last_login_at=NOW() WHERE id=$1`,[a.id]);
 const token=jwt.sign({partnerAccountId:a.id,role:"PARTNER",type:"partner"},process.env.JWT_SECRET,{expiresIn:"1d"});
 res.json({success:true,token,partner:{id:a.partner_id,name:a.partner_name,accountName:a.name,category:a.category,assignedEventId:a.assigned_event_id,logoUrl:a.logo_url,prizes:a.prizes}});
}catch(e){console.error(e);res.status(500).json({success:false,message:"Partner login failed."});}}

export async function requirePartner(req,res,next){try{const h=req.headers.authorization||"";if(!h.startsWith("Bearer "))return res.status(401).json({success:false,message:"Partner authentication required"});
 const d=jwt.verify(h.split(" ")[1],process.env.JWT_SECRET);if(d.type!=="partner")return res.status(401).json({success:false,message:"Partner authentication required"});
 const{rows}=await pool.query(`SELECT a.*,p.name AS partner_name,p.logo_url,p.website_url,p.prizes,p.contribution,h.title AS assigned_event_title FROM partner_accounts a JOIN partners p ON p.id=a.partner_id LEFT JOIN hackathons h ON h.id=a.assigned_event_id WHERE a.id=$1 AND a.is_active`,[d.partnerAccountId]);
 if(!rows.length)return res.status(401).json({success:false,message:"Partner account not found"});req.partner=rows[0];next();
}catch{res.status(401).json({success:false,message:"Partner authentication required"});}}

export async function partnerMe(req,res){const a=req.partner;res.json({success:true,partner:{name:a.partner_name,accountName:a.name,category:a.category,logoUrl:a.logo_url,websiteUrl:a.website_url,prizes:a.prizes,contribution:a.contribution,assignedEvent:{id:a.assigned_event_id,title:a.assigned_event_title},upcomingPlanning:1}});}

export async function partnerStudents(req,res){try{const a=req.partner;if(!a.assigned_event_id)return res.json({success:true,students:[],count:0});
 const{rows}=await pool.query(`SELECT u.name AS student_name,u.email,u.campus_code_id AS cc_id,u.college_name,
  (SELECT t.name FROM team_members tm JOIN teams t ON t.id=tm.team_id WHERE tm.user_id=u.id AND t.hackathon_id=hp.hackathon_id LIMIT 1) AS team_name,
  hp.status,hp.joined_at FROM hackathon_participants hp JOIN users u ON u.id=hp.user_id
  WHERE hp.hackathon_id=$1 AND hp.status<>'WITHDRAWN' ORDER BY team_name NULLS LAST,u.name`,[a.assigned_event_id]);
 res.json({success:true,event:{id:a.assigned_event_id,title:a.assigned_event_title},count:rows.length,students:rows});
}catch(e){console.error(e);res.status(500).json({success:false,message:"Could not load students."});}}

export async function partnerSubmissions(req,res){try{const a=req.partner;
 if(!a.assigned_event_id)return res.json({success:true,submissions:[],count:0,counts:{1:0,2:0,3:0}});
 const round=[1,2,3].includes(Number(req.query.round))?Number(req.query.round):1;
 const limit=Math.min(50,Math.max(1,Number(req.query.limit)||50));
 const offset=Math.max(0,Number(req.query.offset)||0);
 const search=String(req.query.search||"").trim().slice(0,100);
 const members=`COALESCE((SELECT json_agg(json_build_object('name',u.name,'cc_id',u.campus_code_id,'college_name',u.college_name,'role',CASE WHEN u.id=t.leader_id THEN 'LEADER' ELSE COALESCE(tm.role,'MEMBER') END) ORDER BY (u.id=t.leader_id) DESC,u.name)
   FROM team_members tm JOIN users u ON u.id=tm.user_id WHERE tm.team_id=t.id),'[]') AS members`;
 let sql;
 if(round===1)sql=`SELECT s.id,s.team_id,t.name AS team_name,s.status,s.submitted_at,s.problem_statement,s.github_url,s.demo_url,s.pdf_url,
   s.ai_score,s.ai_recommendation,s.ai_feedback,s.score_breakdown,s.theme_fit_score,s.innovation_score,s.feasibility_score,s.clarity_score,
   d.decision,${members}
   FROM round1_submissions s JOIN teams t ON t.id=s.team_id
   LEFT JOIN round1_decisions d ON d.hackathon_id=s.hackathon_id AND d.team_id=s.team_id
   WHERE s.hackathon_id=$1 AND ($2='' OR t.name ILIKE '%'||$2||'%')
   ORDER BY s.ai_score DESC NULLS LAST,s.submitted_at DESC NULLS LAST LIMIT $3 OFFSET $4`;
 else if(round===2)sql=`SELECT s.id,s.team_id,t.name AS team_name,s.status,s.submitted_at,s.github_url,s.pdf_url,s.pdf_file_name,s.demo_url,
   ai.overall_score AS ai_score,ai.recommendation AS ai_recommendation,ai.feedback AS ai_feedback,ai.score_breakdown,
   ai.theme_fit_score,ai.innovation_score,ai.feasibility_score,ai.clarity_score,d.decision,${members}
   FROM round2_submissions s JOIN teams t ON t.id=s.team_id
   LEFT JOIN round2_ai_analysis ai ON ai.round2_submission_id=s.id
   LEFT JOIN round2_decisions d ON d.hackathon_id=s.hackathon_id AND d.team_id=s.team_id
   WHERE s.hackathon_id=$1 AND ($2='' OR t.name ILIKE '%'||$2||'%')
   ORDER BY ai.overall_score DESC NULLS LAST,s.submitted_at DESC NULLS LAST LIMIT $3 OFFSET $4`;
 else sql=`SELECT s.id,s.team_id,t.name AS team_name,s.status,s.submitted_at,s.github_url,s.demo_url,s.pdf_url,s.project_description,
   s.score AS ai_score,s.decision,${members}
   FROM round3_submissions s JOIN teams t ON t.id=s.team_id
   WHERE s.hackathon_id=$1 AND ($2='' OR t.name ILIKE '%'||$2||'%')
   ORDER BY s.score DESC NULLS LAST,s.submitted_at DESC NULLS LAST LIMIT $3 OFFSET $4`;
 const{rows}=await pool.query(sql,[a.assigned_event_id,search,limit,offset]);
 const counts=await pool.query(`SELECT
   (SELECT COUNT(*)::int FROM round1_submissions WHERE hackathon_id=$1) AS r1,
   (SELECT COUNT(*)::int FROM round2_submissions WHERE hackathon_id=$1) AS r2,
   (SELECT COUNT(*)::int FROM round3_submissions WHERE hackathon_id=$1) AS r3`,[a.assigned_event_id]);
 res.json({success:true,event:{id:a.assigned_event_id,title:a.assigned_event_title},round,count:rows.length,
   counts:{1:counts.rows[0].r1,2:counts.rows[0].r2,3:counts.rows[0].r3},submissions:rows});
}catch(e){console.error(e);res.status(500).json({success:false,message:"Could not load submissions."});}}

// ---- Partner MoU: download draft (public PDF) + signed re-upload ----
export async function partnerMouStatus(req,res){try{
 const{rows}=await pool.query(`SELECT file_name,file_size,uploaded_at FROM partner_mou_uploads WHERE partner_id=$1`,[req.partner.partner_id]);
 res.json({success:true,status:rows.length?"SIGNED_UPLOADED":"PENDING_SIGNATURE",signed:rows[0]||null,downloadUrl:"/campuscode-nexuscode-mou.pdf"});
}catch(e){console.error(e);res.status(500).json({success:false,message:"Could not load MoU status."});}}

export async function partnerMouUpload(req,res){try{
 const buf=Buffer.isBuffer(req.body)?req.body:null;
 if(!buf||!buf.length)return res.status(400).json({success:false,message:"Choose a signed PDF to upload."});
 if(buf.length>10*1024*1024)return res.status(400).json({success:false,message:"PDF must be 10MB or smaller."});
 if(buf.subarray(0,4).toString()!=="%PDF")return res.status(400).json({success:false,message:"Only PDF files are allowed."});
 const name=String(req.headers["x-file-name"]||"signed-mou.pdf").slice(0,255).replace(/[^\w. -]/g,"_");
 const{rows}=await pool.query(`INSERT INTO partner_mou_uploads(partner_id,partner_account_id,file_name,mime_type,file_data,file_size,uploaded_at)
  VALUES($1,$2,$3,'application/pdf',$4,$5,NOW())
  ON CONFLICT(partner_id) DO UPDATE SET partner_account_id=EXCLUDED.partner_account_id,file_name=EXCLUDED.file_name,file_data=EXCLUDED.file_data,file_size=EXCLUDED.file_size,uploaded_at=NOW()
  RETURNING file_name,file_size,uploaded_at`,[req.partner.partner_id,req.partner.id,name,buf,buf.length]);
 res.json({success:true,status:"SIGNED_UPLOADED",signed:rows[0],message:"Signed MoU uploaded."});
}catch(e){console.error(e);res.status(500).json({success:false,message:"Could not upload signed MoU."});}}

async function sendSignedMou(res,partnerId){const{rows}=await pool.query(`SELECT file_name,file_data FROM partner_mou_uploads WHERE partner_id=$1`,[partnerId]);
 if(!rows.length)return res.status(404).json({success:false,message:"Signed MoU not uploaded yet."});
 res.setHeader("Content-Type","application/pdf");
 res.setHeader("Content-Disposition",`attachment; filename="${rows[0].file_name.replace(/"/g,"")}"`);
 return res.send(rows[0].file_data);}
export async function partnerMouDownloadSigned(req,res){try{await sendSignedMou(res,req.partner.partner_id);}catch(e){console.error(e);res.status(500).json({success:false,message:"Could not download signed MoU."});}}
export async function organizerMouDownloadSigned(req,res){try{
 const p=await loadPartner(req,req.params.id);if(!p)return res.status(404).json({success:false,message:"Partner not found"});
 if(p==="FORBIDDEN")return res.status(403).json({success:false,message:"Not your partner."});
 await sendSignedMou(res,p.id);
}catch(e){console.error(e);res.status(500).json({success:false,message:"Could not download signed MoU."});}}
