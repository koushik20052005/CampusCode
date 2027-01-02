import { useEffect, useState } from "react";
const API_URL = import.meta.env.VITE_API_URL || "http://localhost:5000/api";
async function api(path, options = {}) {
  const res = await fetch(`${API_URL}${path}`, { ...options, headers: { "Content-Type": "application/json", Authorization: `Bearer ${localStorage.getItem("token") || ""}`, ...(options.headers || {}) } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || `Request failed (${res.status})`);
  return data;
}
const S = {
  wrap:{padding:20,maxWidth:900,margin:"0 auto"},
  hero:{background:"#0a0a0a",color:"#fff",borderRadius:20,padding:24,marginBottom:18},
  lime:{color:"#b6f09c"},
  card:{background:"#fff",border:"1px solid #e5e7eb",borderRadius:18,padding:20,boxShadow:"0 8px 24px rgba(0,0,0,.06)",marginBottom:14},
  btn:{background:"#84cc16",color:"#0a0a0a",border:0,borderRadius:999,padding:"12px 22px",fontWeight:800,cursor:"pointer",width:"100%"},
  chip:on=>({background:on?"#84cc16":"#f3f4f6",color:"#0a0a0a",border:"1px solid #d1d5db",borderRadius:999,padding:"9px 20px",fontWeight:800,cursor:"pointer",marginRight:10}),
  input:{width:"100%",padding:"12px 14px",borderRadius:12,border:"1px solid #d1d5db",boxSizing:"border-box",fontFamily:"inherit"},
  label:{fontWeight:800,margin:"16px 0 6px"},
};
function Stars({value,onChange}){return <div>{[1,2,3,4,5].map(n=>(
  <button key={n} type="button" aria-label={`${n} star`} onClick={()=>onChange&&onChange(n)}
    style={{background:"none",border:0,fontSize:34,lineHeight:1,cursor:onChange?"pointer":"default",color:n<=(value||0)?"#eab308":"#d1d5db",padding:"0 2px"}}>★</button>))}</div>;}
const FIELDS=[["overall_rating","Overall experience *"],["rounds_rating","Rounds & problem statements"],["platform_rating","Platform / UI"],["support_rating","Support"],["prizes_rating","Prizes"]];
export function StudentFeedback({hackathonId}){
  const [data,setData]=useState(null),[err,setErr]=useState(""),[busy,setBusy]=useState(false),[msg,setMsg]=useState("");
  const [form,setForm]=useState({overall_rating:0,rounds_rating:0,platform_rating:0,support_rating:0,prizes_rating:0,would_join_again:null,suggestion:""});
  useEffect(()=>{if(!hackathonId)return;api(`/feedback/hackathon/${hackathonId}/my`).then(d=>{setData(d);if(d.feedback)setForm({...d.feedback,suggestion:d.feedback.suggestion||""});}).catch(e=>setErr(e.message));},[hackathonId]);
  if(err)return <div style={S.wrap}><p>{err}</p></div>;
  if(!data)return <div style={S.wrap}><p>Loading feedback…</p></div>;
  const submit=async()=>{if(!form.overall_rating){setMsg("Please give an overall rating ⭐");return;}setBusy(true);setMsg("");
    try{const r=await api(`/feedback/hackathon/${hackathonId}`,{method:"POST",body:JSON.stringify(form)});setData({...data,feedback:r.feedback});setMsg("Thank you! Your feedback is submitted ✅ You can edit it anytime.");}
    catch(e){setMsg(e.message);}finally{setBusy(false);}};
  return <div style={S.wrap}>
    <div style={S.hero}><div style={S.lime}>FEEDBACK</div><h2 style={{margin:"6px 0"}}>{data.hackathon?.title} Feedback ⭐</h2>
    <p style={{opacity:.85}}>Your honest feedback helps us make the next hackathon better.</p></div>
    <div style={S.card}>
      {FIELDS.map(([k,label])=><div key={k}><div style={S.label}>{label}</div><Stars value={form[k]} onChange={n=>setForm({...form,[k]:n})}/></div>)}
      <div style={S.label}>Would you join again?</div>
      <button type="button" style={S.chip(form.would_join_again===true)} onClick={()=>setForm({...form,would_join_again:true})}>Yes 👍</button>
      <button type="button" style={S.chip(form.would_join_again===false)} onClick={()=>setForm({...form,would_join_again:false})}>No</button>
      <div style={S.label}>Suggestions</div>
      <textarea style={S.input} rows={4} placeholder="What did you like? What should we improve?" value={form.suggestion} onChange={e=>setForm({...form,suggestion:e.target.value})}/>
      {msg&&<p style={{fontWeight:700}}>{msg}</p>}
      <button style={{...S.btn,marginTop:14}} disabled={busy} onClick={submit}>{busy?"Submitting…":data.feedback?"Update Feedback":"Submit Feedback"}</button>
    </div></div>;
}
export function OrganizerFeedback({hackathonId}){
  const [data,setData]=useState(null),[err,setErr]=useState("");
  useEffect(()=>{if(!hackathonId)return;setData(null);api(`/feedback/hackathon/${hackathonId}`).then(setData).catch(e=>setErr(e.message));},[hackathonId]);
  if(!hackathonId)return <div style={S.wrap}><p>Select a hackathon first.</p></div>;
  if(err)return <div style={S.wrap}><p>{err}</p></div>;
  if(!data)return <div style={S.wrap}><p>Loading feedback…</p></div>;
  const s=data.summary;
  const exportCsv=()=>{const rows=[["Student","Email","Team","Overall","Rounds","Platform","Support","Prizes","Join again","Suggestion","Date"],
    ...data.feedback.map(f=>[f.student_name||"",f.student_email||"",f.team_name||"",f.overall_rating,f.rounds_rating||"",f.platform_rating||"",f.support_rating||"",f.prizes_rating||"",f.would_join_again==null?"":f.would_join_again?"Yes":"No",(f.suggestion||"").replace(/\n/g," "),new Date(f.created_at).toLocaleDateString()])];
    const csv=rows.map(r=>r.map(c=>`"${String(c).replace(/"/g,'""')}"`).join(",")).join("\n");
    const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([csv],{type:"text/csv"}));a.download="feedback.csv";a.click();};
  return <div style={S.wrap}>
    <div style={S.hero}><div style={S.lime}>FEEDBACK</div><h2 style={{margin:"6px 0"}}>{data.hackathon?.title} Feedback ⭐</h2>
    <p style={{opacity:.85}}>{s.count} responses{s.average?<> · Average <b style={S.lime}>{s.average} / 5</b></>:null}{s.would_join_again_percent!=null?<> · {s.would_join_again_percent}% would join again</>:null}</p></div>
    <div style={S.card}>
      <div style={{display:"flex",gap:18,flexWrap:"wrap",fontWeight:700}}>
        <span>Overall {s.average??"—"}★</span><span>Rounds {s.rounds??"—"}★</span><span>Platform {s.platform??"—"}★</span><span>Support {s.support??"—"}★</span><span>Prizes {s.prizes??"—"}★</span>
      </div>
      <div style={{marginTop:14}}>{s.distribution.map(d=><div key={d.stars} style={{display:"flex",alignItems:"center",gap:10,marginBottom:6}}>
        <span style={{width:34,fontWeight:800}}>{d.stars}★</span>
        <div style={{flex:1,background:"#f3f4f6",borderRadius:999,height:12}}><div style={{width:s.count?`${d.count/s.count*100}%`:"0%",background:"#84cc16",borderRadius:999,height:12}}/></div>
        <span style={{width:40}}>{d.count}</span></div>)}</div>
      {s.count>0&&<button style={{...S.btn,marginTop:12}} onClick={exportCsv}>Export CSV</button>}
    </div>
    {!data.feedback.length&&<div style={S.card}>No feedback yet. Students can give feedback from their event Feedback tab.</div>}
    {data.feedback.map(f=><div key={f.id} style={S.card}>
      <b>{f.student_name||"Student"}</b>{f.team_name?<> · Team {f.team_name}</>:null} <span style={{color:"#6b7280"}}>{new Date(f.created_at).toLocaleDateString()}</span>
      <Stars value={f.overall_rating}/>
      <div style={{color:"#4b5563"}}>Rounds {f.rounds_rating??"—"}★ · Platform {f.platform_rating??"—"}★ · Support {f.support_rating??"—"}★ · Prizes {f.prizes_rating??"—"}★{f.would_join_again!=null?<> · Join again: {f.would_join_again?"Yes 👍":"No"}</>:null}</div>
      {f.suggestion&&<p style={{marginBottom:0}}>{f.suggestion}</p>}
    </div>)}
  </div>;
}
