"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ShieldCheck } from "lucide-react";

type Mode = "checking" | "local" | "manus-login" | "manus-available" | "closed";


export default function SetupPage() {
  const [mode, setMode] = useState<Mode>("checking");
  const [secret, setSecret] = useState("");
  const [email, setEmail] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [instanceNote, setInstanceNote] = useState("");

  useEffect(() => {
    fetch("/api/auth/local/setup", { cache: "no-store" }).then(async response => {
      const local = await response.json();
      setInstanceNote(`Self-service registration is ${local.registrationEnabled === false ? "closed (ALLOW_REGISTRATION=false)" : "open"} · email delivery is ${local.emailDeliveryConfigured ? "configured" : "not configured (SMTP_HOST/SMTP_USER/SMTP_PASS/MAIL_FROM)"}.`);
      if (!local.bootstrapAvailable) { setMode("closed"); setMessage("An administrator already exists. Bootstrap cannot be repeated."); return; }
      if (!local.oauthConfigured) { setMode("local"); return; }
      const manuscript = await fetch("/api/admin/setup", { cache: "no-store" });
      if (manuscript.status === 401) setMode("manus-login");
      else setMode((await manuscript.json()).bootstrapAvailable ? "manus-available" : "closed");
    }).catch(() => setMessage("Could not check setup status."));
  }, []);

  async function submitLocal(event: React.FormEvent) {
    event.preventDefault(); setBusy(true); setMessage("");
    try {
      const response = await fetch("/api/auth/local/setup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, displayName, password, setupSecret: secret }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error?.message || "Setup failed.");
      window.location.assign("/");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Setup failed."); setBusy(false); }
  }

  async function submitManus(event: React.FormEvent) {
    event.preventDefault(); setBusy(true); setMessage("");
    try {
      const response = await fetch("/api/admin/setup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ setupSecret: secret }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error?.message || "Setup failed.");
      setMode("closed"); setMessage("Administrator access enabled. Your dashboard is ready."); setSecret("");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Setup failed."); } finally { setBusy(false); }
  }

  return <div className="content"><div className="page-heading"><div><div className="eyebrow">ONE-TIME SECURITY STEP</div><h1>Claim the administrator role.</h1><p>Bootstrap is available only while this platform has no administrator account.</p></div></div><section className="card card-pad" style={{maxWidth:640}}><div className="row-main" style={{marginBottom:16}}><span className="row-icon"><ShieldCheck size={17}/></span><div><strong>First administrator setup</strong><small>{mode === "local" ? "Standalone mode uses a protected setup secret and a salted password hash." : "Requires a signed-in Manus account and the protected setup secret."}</small></div></div>{mode === "checking"&&<p>Checking instance status…</p>}{mode === "manus-login"&&<div className="alert">Sign in with Manus first. <Link href="/login" style={{fontWeight:700}}>Continue to sign-in</Link></div>}{(mode === "local"||mode === "manus-available")&&<form className="stack" onSubmit={mode === "local" ? submitLocal : submitManus}>{mode === "local"&&<><div className="field"><label htmlFor="display-name">Display name</label><input id="display-name" value={displayName} onChange={e=>setDisplayName(e.target.value)} minLength={2} maxLength={160} required/></div><div className="field"><label htmlFor="email">Administrator email</label><input id="email" type="email" autoComplete="username" value={email} onChange={e=>setEmail(e.target.value)} required/></div><div className="field"><label htmlFor="password">Password</label><input id="password" type="password" autoComplete="new-password" minLength={12} value={password} onChange={e=>setPassword(e.target.value)} required/><span className="field-help">Use at least 12 characters. The password is never stored in plain text.</span></div></>}<div className="field"><label htmlFor="setup-secret">Administrator setup secret</label><input id="setup-secret" type="password" autoComplete="off" minLength={24} value={secret} onChange={e=>setSecret(e.target.value)} required/><span className="field-help">Read this protected value from the Vercel project environment settings. Never paste it into chat or commit it to source.</span></div><button className="btn btn-primary" disabled={busy}>{busy?"Setting up…":mode === "local" ? "Create administrator" : "Enable administrator access"}</button></form>}{mode === "closed"&&<div className="alert alert-success">{message || "An administrator already exists. Bootstrap cannot be repeated."}</div>}{message&&mode !== "closed"&&<div className="alert" style={{marginTop:14}}>{message}</div>}{instanceNote&&<p className="field-help" style={{marginTop:14}}>{instanceNote} Regular users register from the sign-in page; this page only claims the first administrator.</p>}</section></div>;
}
