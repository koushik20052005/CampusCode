import { useEffect, useState } from "react";

const API_URL = import.meta.env.VITE_API_URL || "http://localhost:5000/api";
async function api(path, options = {}) {
  const res = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${localStorage.getItem("token") || ""}`, ...(options.headers || {}) },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || `Request failed (${res.status})`);
  return data;
}
const S = {
  wrap: { padding: 20, maxWidth: 1100, margin: "0 auto" },
  hero: { background: "#0a0a0a", color: "#fff", borderRadius: 20, padding: 24, marginBottom: 18 },
  lime: { color: "#b6f09c" },
  grid: { display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(260px,1fr))", gap: 16 },
  card: { background: "#fff", border: "1px solid #e5e7eb", borderRadius: 18, padding: 20, boxShadow: "0 8px 24px rgba(0,0,0,.06)" },
  btn: { background: "#84cc16", color: "#0a0a0a", border: 0, borderRadius: 999, padding: "11px 20px", fontWeight: 800, cursor: "pointer", width: "100%" },
  grey: { background: "#e5e7eb", color: "#6b7280", border: 0, borderRadius: 999, padding: "11px 20px", fontWeight: 700, width: "100%" },
  input: { width: "100%", padding: "11px 14px", borderRadius: 12, border: "1px solid #d1d5db", marginBottom: 10, boxSizing: "border-box" },
  badge: { display: "inline-block", background: "#ecfccb", color: "#3f6212", borderRadius: 999, padding: "4px 12px", fontSize: 12, fontWeight: 800 },
};

export function StudentPrizes({ hackathonId }) {
  const [data, setData] = useState(null);
  const [err, setErr] = useState("");
  const [claiming, setClaiming] = useState(null);
  const [form, setForm] = useState({ claimant_name: "", whatsapp: "", upi_id: "", delivery_address: "" });
  const [busy, setBusy] = useState(false);
  const [claimed, setClaimed] = useState(null);
  const load = () => api(`/prizes/hackathon/${hackathonId}`).then(setData).catch(e => setErr(e.message));
  useEffect(() => { if (hackathonId) load(); }, [hackathonId]);
  if (err) return <div style={S.wrap}><p>{err}</p></div>;
  if (!data) return <div style={S.wrap}><p>Loading prizes…</p></div>;
  const submit = async () => {
    setBusy(true);
    try { const r = await api(`/prizes/${claiming.id}/claim`, { method: "POST", body: JSON.stringify(form) }); setClaimed({ title: claiming.title, claim_link: r.claim_link || "", description: r.description || "" }); setClaiming(null); await load(); }
    catch (e) { alert(e.message); } finally { setBusy(false); }
  };
  return (
    <div style={S.wrap}>
      <div style={S.hero}>
        <div style={S.lime}>PRIZES</div>
        <h2 style={{ margin: "6px 0" }}>{data.hackathon?.title} Prizes 🏆</h2>
        <p style={{ opacity: .85 }}>{data.my_team ? <>Team <b>{data.my_team.name}</b>{data.my_rank ? <> · Rank <b style={S.lime}>#{data.my_rank}</b></> : null}</> : "Join a team to claim prizes."}</p>
      </div>
      {!data.prizes.length && <div style={S.card}>Prizes will appear here once the organizer adds them.</div>}
      <div style={S.grid}>
        {data.prizes.map(p => (
          <div key={p.id} style={S.card}>
            <span style={S.badge}>{p.eligibility_type === "rank" ? `Rank ${p.rank_from}${p.rank_to && p.rank_to !== p.rank_from ? `–${p.rank_to}` : ""}` : p.eligibility_type === "team" ? (p.team_name || "Selected team") : "All participants"}</span>
            <h3 style={{ margin: "12px 0 6px" }}>{p.title}</h3>
            {p.prize_value && <div style={{ fontSize: 22, fontWeight: 900 }}>{p.prize_value}</div>}
            {p.my_claim
              ? <><button style={S.grey} disabled>✓ {p.my_claim.status === "DELIVERED" ? "Delivered" : p.my_claim.status === "APPROVED" ? "Approved" : "Claimed"}</button>{p.description && <p style={{ color: "#4b5563", wordBreak: "break-all" }}>{p.description}</p>}{p.claim_link && <a href={p.claim_link} target="_blank" rel="noreferrer" style={{ ...S.btn, display: "block", textAlign: "center", textDecoration: "none", marginTop: 10, boxSizing: "border-box" }}>Open Claim Link ↗</a>}</>
              : p.eligible
                ? <button style={S.btn} onClick={() => setClaiming(p)}>Claim Prize</button>
                : <button style={S.grey} disabled>Not eligible</button>}
          </div>
        ))}
      </div>
      {claiming && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.55)", display: "grid", placeItems: "center", zIndex: 9999, padding: 16 }}>
          <div style={{ ...S.card, width: "100%", maxWidth: 440 }}>
            <h3 style={{ marginTop: 0 }}>Check mail to claim 📩</h3><p style={{ color: "#4b5563" }}>Claim <b>{claiming.title}</b> — submit your details below, then check your mail to claim your prize. Your claim link will appear here after you submit.</p>
            {[["claimant_name","Full name *"],["whatsapp","WhatsApp number *"],["upi_id","UPI ID (for cash prize)"],["delivery_address","Delivery address (for goodies)"]].map(([k,label]) => (
              <input key={k} style={S.input} placeholder={label} value={form[k]} onChange={e => setForm({ ...form, [k]: e.target.value })} />
            ))}
            <button style={S.btn} disabled={busy} onClick={submit}>{busy ? "Submitting…" : "Submit Claim"}</button>
            <button style={{ ...S.grey, marginTop: 8 }} onClick={() => setClaiming(null)}>Cancel</button>
          </div>
        </div>
      )}
      {claimed && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.55)", display: "grid", placeItems: "center", zIndex: 9999, padding: 16 }}>
          <div style={{ ...S.card, width: "100%", maxWidth: 440 }}>
            <h3 style={{ marginTop: 0 }}>Check mail to claim 📩</h3>
            <p style={{ color: "#4b5563" }}>Your claim for <b>{claimed.title}</b> is submitted. Please check your mail to claim your prize.</p>
            {claimed.description && <p style={{ color: "#4b5563", wordBreak: "break-all" }}>{claimed.description}</p>}
            {claimed.claim_link && <a href={claimed.claim_link} target="_blank" rel="noreferrer" style={{ ...S.btn, display: "block", textAlign: "center", textDecoration: "none", boxSizing: "border-box" }}>Open Claim Link ↗</a>}
            <button style={{ ...S.grey, marginTop: 8 }} onClick={() => setClaimed(null)}>Close</button>
          </div>
        </div>
      )}
    </div>
  );
}

export function OrganizerPrizes({ hackathonId }) {
  const [data, setData] = useState(null);
  const [claims, setClaims] = useState([]);
  const [err, setErr] = useState("");
  const [form, setForm] = useState({ title: "", prize_value: "", description: "", claim_link: "", eligibility_type: "rank", rank_from: 1, rank_to: 1, quantity: 1 });
  const [editingLink, setEditingLink] = useState(null); // { id, value }
  const [deleting, setDeleting] = useState(null); // prize object pending inline confirm
  const [busy, setBusy] = useState(false);
  const [actionErr, setActionErr] = useState("");
  const load = async () => {
    try {
      setData(await api(`/prizes/hackathon/${hackathonId}`));
      setClaims((await api(`/prizes/hackathon/${hackathonId}/claims`)).claims || []);
    } catch (e) { setErr(e.message); }
  };
  useEffect(() => { if (hackathonId) load(); }, [hackathonId]);
  if (!hackathonId) return <div style={S.wrap}>Select a hackathon first.</div>;
  if (err) return <div style={S.wrap}><p>{err}</p></div>;
  if (!data) return <div style={S.wrap}>Loading prizes…</div>;
  const add = async () => {
    try { await api(`/prizes/hackathon/${hackathonId}`, { method: "POST", body: JSON.stringify(form) }); setForm({ ...form, title: "", prize_value: "", description: "", claim_link: "" }); load(); }
    catch (e) { alert(e.message); }
  };
  const setStatus = async (id, status) => { await api(`/prizes/claims/${id}`, { method: "PATCH", body: JSON.stringify({ status }) }); load(); };
  const del = async () => {
    if (!deleting) return;
    setBusy(true); setActionErr("");
    try { await api(`/prizes/${deleting.id}`, { method: "DELETE" }); setDeleting(null); await load(); }
    catch (e) { setActionErr(e.message); } finally { setBusy(false); }
  };
  const saveLink = async () => {
    if (!editingLink) return;
    setBusy(true); setActionErr("");
    try { await api(`/prizes/${editingLink.id}`, { method: "PATCH", body: JSON.stringify({ claim_link: editingLink.value.trim() }) }); setEditingLink(null); await load(); }
    catch (e) { setActionErr(e.message); } finally { setBusy(false); }
  };
  return (
    <div style={S.wrap}>
      <div style={S.hero}><div style={S.lime}>ORGANIZER</div><h2 style={{ margin: "6px 0" }}>Prizes — {data.hackathon?.title}</h2><p style={{ opacity: .85 }}>Create prizes, students claim, you approve &amp; deliver.</p></div>
      <div style={{ ...S.card, marginBottom: 18 }}>
        <h3>Add Prize</h3>
        <input style={S.input} placeholder="Title e.g. 1st Prize" value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} />
        <input style={S.input} placeholder="Value e.g. ₹5,000 + .xyz" value={form.prize_value} onChange={e => setForm({ ...form, prize_value: e.target.value })} />
        <input style={S.input} placeholder="Description (internal — hidden from students until they claim)" value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} />
        <input style={S.input} placeholder="Claim link (shown to student after claim) e.g. n8n / .xyz link" value={form.claim_link} onChange={e => setForm({ ...form, claim_link: e.target.value })} />
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <select style={{ ...S.input, width: 180 }} value={form.eligibility_type} onChange={e => setForm({ ...form, eligibility_type: e.target.value })}>
            <option value="rank">By Rank</option><option value="all">All Participants</option>
          </select>
          <input style={{ ...S.input, width: 120 }} type="number" min="1" placeholder="Rank from" value={form.rank_from} onChange={e => setForm({ ...form, rank_from: Number(e.target.value) })} />
          <input style={{ ...S.input, width: 120 }} type="number" min="1" placeholder="Rank to" value={form.rank_to} onChange={e => setForm({ ...form, rank_to: Number(e.target.value) })} />
          <input style={{ ...S.input, width: 120 }} type="number" min="1" placeholder="Quantity" value={form.quantity} onChange={e => setForm({ ...form, quantity: Number(e.target.value) })} />
        </div>
        <button style={S.btn} onClick={add}>+ Add Prize</button>
      </div>
      <div style={S.grid}>
        {data.prizes.map(p => (
          <div key={p.id} style={S.card}>
            <span style={S.badge}>{p.eligibility_type === "rank" ? `Rank ${p.rank_from}–${p.rank_to}` : p.eligibility_type}</span>
            <h3 style={{ margin: "12px 0 6px" }}>{p.title}</h3>
            <div style={{ fontWeight: 900 }}>{p.prize_value}</div>
            <p style={{ color: "#4b5563" }}>{p.description}</p>
            <p><b>{p.claimed_count}</b> claimed</p>{p.claim_link && <p style={{ wordBreak: "break-all" }}><a href={p.claim_link} target="_blank" rel="noreferrer">{p.claim_link}</a></p>}
            {editingLink?.id === p.id ? (
              <div style={{ marginBottom: 8 }}>
                <label style={{ display: "block", fontWeight: 700, marginBottom: 6 }}>Claim link (shown after student claims)</label>
                <input autoFocus style={S.input} placeholder="Paste claim link e.g. n8n / .xyz link" value={editingLink.value} onChange={e => setEditingLink({ ...editingLink, value: e.target.value })} onKeyDown={e => { if (e.key === "Enter") saveLink(); if (e.key === "Escape") setEditingLink(null); }} />
                <div style={{ display: "flex", gap: 8 }}>
                  <button style={{ ...S.btn, width: "auto", flex: 1 }} disabled={busy} onClick={saveLink}>{busy ? "Saving…" : "Save"}</button>
                  <button style={{ ...S.grey, width: "auto", flex: 1 }} disabled={busy} onClick={() => setEditingLink(null)}>Cancel</button>
                </div>
              </div>
            ) : (
              <button style={{ ...S.btn, marginBottom: 8 }} onClick={() => { setActionErr(""); setEditingLink({ id: p.id, value: p.claim_link || "" }); }}>{p.claim_link ? "Edit Claim Link" : "Add Claim Link"}</button>
            )}
            <button style={S.grey} onClick={() => { setActionErr(""); setDeleting(p); }}>Delete</button>
          </div>
        ))}
      </div>
      {actionErr && <p style={{ color: "#b91c1c", fontWeight: 700 }}>{actionErr}</p>}
      {deleting && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.55)", display: "grid", placeItems: "center", zIndex: 9999, padding: 16 }}>
          <div style={{ ...S.card, width: "100%", maxWidth: 440 }}>
            <h3 style={{ marginTop: 0 }}>Delete this prize?</h3>
            <p style={{ color: "#4b5563" }}><b>{deleting.title}</b>{deleting.prize_value ? <> — {deleting.prize_value}</> : null}. Students will no longer see or claim it.</p>
            <button style={{ ...S.btn, background: "#dc2626", color: "#fff" }} disabled={busy} onClick={del}>{busy ? "Deleting…" : "Yes, Delete Prize"}</button>
            <button style={{ ...S.grey, marginTop: 8 }} disabled={busy} onClick={() => setDeleting(null)}>Cancel</button>
          </div>
        </div>
      )}
      <h3 style={{ marginTop: 28 }}>Claims ({claims.length})</h3>
      {claims.map(c => (
        <div key={c.id} style={{ ...S.card, marginBottom: 12 }}>
          <b>{c.prize_title}</b> — {c.claimant_name} ({c.team_name || "—"}) · <span style={S.badge}>{c.status}</span>
          <div style={{ color: "#4b5563", margin: "8px 0" }}>WhatsApp: {c.whatsapp} · UPI: {c.upi_id || "—"} · {c.email}<br />Address: {c.delivery_address || "—"}</div>
          <div style={{ display: "flex", gap: 8 }}>
            <button style={{ ...S.btn, width: "auto" }} onClick={() => setStatus(c.id, "APPROVED")}>Approve</button>
            <button style={{ ...S.btn, width: "auto", background: "#0a0a0a", color: "#b6f09c" }} onClick={() => setStatus(c.id, "DELIVERED")}>Delivered</button>
            <button style={{ ...S.grey, width: "auto" }} onClick={() => setStatus(c.id, "REJECTED")}>Reject</button>
          </div>
        </div>
      ))}
      {!claims.length && <p>No claims yet.</p>}
    </div>
  );
}
