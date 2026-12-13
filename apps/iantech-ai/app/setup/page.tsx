"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ShieldCheck } from "lucide-react";

export default function SetupPage() {
  const [status, setStatus] = useState<"checking"|"login"|"available"|"closed">("checking");
  const [secret, setSecret] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { fetch("/api/admin/setup", { cache:"no-store" }).then(async r => { if (r.status===401) { setStatus("login"); return; } const d=await r.json(); setStatus(d.bootstrapAvailable?"available":"closed"); if (!d.bootstrapAvailable) setMessage("An administrator already exists. Bootstrap cannot be repeated."); }).catch(()=>setMessage("Could not check setup status.")); }, []);
  async function submit(event:React.FormEvent) { event.preventDefault(); setBusy(true); setMessage(""); try { const response=await fetch("/api/admin/setup",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({setupSecret:secret})}); const data=await response.json(); if(!response.ok) throw new Error(data.error?.message||"Setup failed."); setStatus("closed"); setMessage("Administrator access enabled. Your dashboard is ready."); setSecret(""); } catch(e) { setMessage(e instanceof Error?e.message:"Setup failed."); } finally { setBusy(false); } }
  return <div className="content"><div className="page-heading"><div><div className="eyebrow">ONE-TIME SECURITY STEP</div><h1>Claim the administrator role.</h1><p>Bootstrap is available only while this platform has no administrator account.</p></div></div><section className="card card-pad" style={{maxWidth:640}}><div className="row-main" style={{marginBottom:16}}><span className="row-icon"><ShieldCheck size={17}/></span><div><strong>First administrator setup</strong><small>Requires a signed-in Manus account and the protected setup secret.</small></div></div>{status==="checking"&&<p>Checking instance status…</p>}{status==="login"&&<div className="alert">Sign in with Manus first. <Link href="/login" style={{fontWeight:700}}>Continue to sign-in</Link></div>}{status==="available"&&<form className="stack" onSubmit={submit}><div className="field"><label htmlFor="setup-secret">Administrator setup secret</label><input id="setup-secret" type="password" autoComplete="off" minLength={24} value={secret} onChange={e=>setSecret(e.target.value)} required/><span className="field-help">Set ADMIN_SETUP_SECRET through protected project secrets. Never paste it into a chat or commit it to source.</span></div><button className="btn btn-primary" disabled={busy}>{busy?"Setting up…":"Enable administrator access"}</button></form>}{message&&<div className={`alert ${status==="closed"?"alert-success":""}`} style={{marginTop:14}}>{message}</div>}</section></div>;
}
