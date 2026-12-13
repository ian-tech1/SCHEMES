import Link from "next/link";
import { ArrowRight, ShieldCheck } from "lucide-react";

export default function LoginPage() {
  return <div className="content"><section className="card auth-card"><div className="brand-mark" aria-hidden="true">IA</div><div className="eyebrow" style={{marginTop:18}}>SECURE ADMIN ACCESS</div><h1 style={{fontSize:30,marginTop:8}}>Sign in to your control room.</h1><p style={{color:"var(--muted)",lineHeight:1.7,marginTop:12}}>Administrator tools are available only to authenticated accounts with an approved IAN TECH AI role. API users authenticate separately with scoped platform keys.</p><a className="btn btn-primary" style={{marginTop:8}} href="/api/auth/login">Continue with Manus <ArrowRight size={15}/></a><div className="alert" style={{marginTop:18}}><ShieldCheck size={15} style={{verticalAlign:"middle",marginRight:6}}/>Your upstream AI key is never requested on this screen and is not sent to the browser.</div><p style={{fontSize:11,color:"var(--muted)",marginTop:18}}>New instance? <Link href="/setup" style={{color:"var(--teal)",fontWeight:700}}>Complete administrator setup</Link></p></section></div>;
}
