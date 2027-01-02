import pool from "../config/db.js";
async function hack(req,id){const r=await pool.query("SELECT id,title,organizer_id FROM hackathons WHERE id=$1",[id]);if(!r.rows.length)return null;const h=r.rows[0];h.isOrganizer=req.user.role==="ADMIN"||(req.user.role==="ORGANIZER"&&req.user.id===h.organizer_id);return h;}
const rating=v=>{const n=Number(v);return Number.isInteger(n)&&n>=1&&n<=5?n:null;};
export async function myFeedback(req,res){try{const h=await hack(req,req.params.hackathonId);if(!h)return res.status(404).json({success:false,message:"Hackathon not found"});
 const r=await pool.query("SELECT * FROM event_feedback WHERE hackathon_id=$1 AND user_id=$2",[h.id,req.user.id]);
 res.json({success:true,hackathon:{id:h.id,title:h.title},feedback:r.rows[0]||null});}catch(e){console.error(e);res.status(500).json({success:false,message:"Unable to load feedback"});}}
export async function submitFeedback(req,res){try{const h=await hack(req,req.params.hackathonId);if(!h)return res.status(404).json({success:false,message:"Hackathon not found"});
 const b=req.body||{};const overall=rating(b.overall_rating);if(!overall)return res.status(400).json({success:false,message:"Please give an overall rating (1-5 stars)"});
 const team=(await pool.query(`SELECT t.id FROM teams t LEFT JOIN team_members tm ON tm.team_id=t.id WHERE t.hackathon_id=$1 AND (t.leader_id=$2 OR tm.user_id=$2) LIMIT 1`,[h.id,req.user.id])).rows[0];
 const r=await pool.query(`INSERT INTO event_feedback (hackathon_id,user_id,team_id,overall_rating,rounds_rating,platform_rating,support_rating,prizes_rating,would_join_again,suggestion)
  VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
  ON CONFLICT (hackathon_id,user_id) DO UPDATE SET team_id=EXCLUDED.team_id,overall_rating=EXCLUDED.overall_rating,rounds_rating=EXCLUDED.rounds_rating,platform_rating=EXCLUDED.platform_rating,support_rating=EXCLUDED.support_rating,prizes_rating=EXCLUDED.prizes_rating,would_join_again=EXCLUDED.would_join_again,suggestion=EXCLUDED.suggestion,updated_at=NOW() RETURNING *`,
  [h.id,req.user.id,team?.id||null,overall,rating(b.rounds_rating),rating(b.platform_rating),rating(b.support_rating),rating(b.prizes_rating),typeof b.would_join_again==="boolean"?b.would_join_again:null,String(b.suggestion||"").slice(0,2000)]);
 res.status(201).json({success:true,feedback:r.rows[0]});}catch(e){console.error(e);res.status(500).json({success:false,message:"Unable to submit feedback"});}}
export async function listFeedback(req,res){try{const h=await hack(req,req.params.hackathonId);if(!h)return res.status(404).json({success:false,message:"Hackathon not found"});
 if(!h.isOrganizer)return res.status(403).json({success:false,message:"Organizer only"});
 const rows=(await pool.query(`SELECT f.*,u.name AS student_name,u.email AS student_email,t.name AS team_name FROM event_feedback f
  LEFT JOIN users u ON u.id=f.user_id LEFT JOIN teams t ON t.id=f.team_id WHERE f.hackathon_id=$1 ORDER BY f.created_at DESC`,[h.id])).rows;
 const avg=k=>{const v=rows.map(r=>r[k]).filter(x=>x!=null);return v.length?Math.round(v.reduce((a,b)=>a+Number(b),0)/v.length*10)/10:null;};
 const distribution=[5,4,3,2,1].map(s=>({stars:s,count:rows.filter(r=>Number(r.overall_rating)===s).length}));
 const join=rows.filter(r=>r.would_join_again!=null);
 res.json({success:true,hackathon:{id:h.id,title:h.title},feedback:rows,summary:{count:rows.length,average:avg("overall_rating"),rounds:avg("rounds_rating"),platform:avg("platform_rating"),support:avg("support_rating"),prizes:avg("prizes_rating"),distribution,would_join_again_percent:join.length?Math.round(join.filter(r=>r.would_join_again).length/join.length*100):null}});}catch(e){console.error(e);res.status(500).json({success:false,message:"Unable to load feedback"});}}
