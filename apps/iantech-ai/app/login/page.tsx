"use client";

import Link from "next/link";
import { ArrowRight, ShieldCheck } from "lucide-react";
import { useState } from "react";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function localLogin(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/auth/local/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error?.message || "Sign-in failed.");
      window.location.assign("/");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Sign-in failed.");
      setBusy(false);
    }
  }

  return <div className="content"><section className="card auth-card"><div className="brand-mark" aria-hidden="true">IA</div><div className="eyebrow" style={{marginTop:18}}>SECURE ADMIN ACCESS</div><h1 style={{fontSize:30,marginTop:8}}>Sign in to your control room.</h1><p style={{color:"var(--muted)",lineHeight:1.7,marginTop:12}}>Administrator tools are available only to authenticated accounts with an approved IAN TECH AI role. API users authenticate separately with scoped platform keys.</p><a className="btn btn-primary" style={{marginTop:8}} href="/api/auth/login">Continue with Manus <ArrowRight size={15}/></a><a className="btn btn-secondary" style={{marginTop:8}} href="/api/auth/google/login">Continue with Google <ArrowRight size={15}/></a><div className="divider" style={{margin:"18px 0"}}>or use standalone administrator access</div><form className="stack" onSubmit={localLogin}><div className="field"><label htmlFor="email">Administrator email</label><input id="email" type="email" autoComplete="username" value={email} onChange={e=>setEmail(e.target.value)} required/></div><div className="field"><label htmlFor="password">Password</label><input id="password" type="password" autoComplete="current-password" minLength={12} value={password} onChange={e=>setPassword(e.target.value)} required/></div>{message&&<div className="alert">{message}</div>}<button className="btn btn-primary" disabled={busy}>{busy?"Signing in…":"Sign in securely"} <ArrowRight size={15}/></button></form><div className="alert" style={{marginTop:18}}><ShieldCheck size={15} style={{verticalAlign:"middle",marginRight:6}}/>Standalone passwords are salted and hashed server-side and are never sent to the AI provider.</div><p style={{fontSize:11,color:"var(--muted)",marginTop:18}}>New instance? <Link href="/setup" style={{color:"var(--teal)",fontWeight:700}}>Complete administrator setup</Link></p></section></div>;
}
