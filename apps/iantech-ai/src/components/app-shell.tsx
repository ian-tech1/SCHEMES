"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Activity, BookOpenCheck, Bot, ChevronDown, CircleHelp, FileText, KeyRound, LayoutDashboard, Library, LogOut, Settings2, ShieldCheck, SunMoon, Store } from "lucide-react";

const links = [
  { href: "/", label: "Overview", icon: LayoutDashboard },
  { href: "/catalogue", label: "API Hub", icon: Store },
  { href: "/keys", label: "API keys", icon: KeyRound },
  { href: "/providers", label: "Providers & models", icon: Bot },
  { href: "/instructions", label: "Instruction profiles", icon: Settings2 },
  { href: "/knowledge", label: "Knowledge base", icon: Library },
  { href: "/documents", label: "Documents", icon: FileText },
  { href: "/playground", label: "API Playground", icon: Activity },
  { href: "/docs", label: "API reference", icon: BookOpenCheck },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [user, setUser] = useState<{ displayName: string; email: string; role: string } | null>(null);
  const [dark, setDark] = useState(false);
  useEffect(() => {
    fetch("/api/auth/me", { cache: "no-store" }).then((r) => r.ok ? r.json() : null).then((d) => setUser(d?.user || null)).catch(() => setUser(null));
    setDark(localStorage.getItem("itai-theme") === "dark");
  }, []);
  useEffect(() => { document.documentElement.dataset.theme = dark ? "dark" : "light"; localStorage.setItem("itai-theme", dark ? "dark" : "light"); }, [dark]);
  const active = links.find((item) => item.href === pathname)?.label || (pathname === "/setup" ? "Administrator setup" : "IAN TECH AI");
  const initials = user?.displayName.split(/\s+/).map((word) => word[0]).slice(0, 2).join("").toUpperCase() || "IA";
  return <div className="app-shell">
    <aside className="sidebar" aria-label="Main navigation">
      <Brand />
      <div><p className="nav-label">Workspace</p><nav className="nav-list">{links.map(({ href, label, icon: Icon }) => <Link className={`nav-link ${pathname === href ? "active" : ""}`} href={href} key={href}><Icon aria-hidden="true" />{label}</Link>)}</nav></div>
      <div><p className="nav-label">Account</p><nav className="nav-list"><Link className={`nav-link ${pathname === "/setup" ? "active" : ""}`} href="/setup"><ShieldCheck aria-hidden="true" />Administrator access</Link><Link className="nav-link" href="/docs#support"><CircleHelp aria-hidden="true" />Help & API status</Link></nav></div>
      <div className="sidebar-bottom"><div className="status-card"><div className="status-line"><span className="status-dot" />AI control plane</div><p className="status-sub">Independent service · API v1</p></div></div>
    </aside>
    <div className="mobile-bar"><Brand compact /><select aria-label="Navigate" value={pathname} onChange={(event) => { window.location.href = event.target.value; }}><option value="/">Overview</option>{links.slice(1).map((item) => <option key={item.href} value={item.href}>{item.label}</option>)}<option value="/setup">Administrator setup</option></select></div>
    <main className="main-area">
      <header className="topbar"><div className="topbar-title"><span>IAN TECH AI / {active}</span><strong>{active}</strong></div><div className="topbar-actions"><form className="top-search" onSubmit={(event) => { event.preventDefault(); const query = String(new FormData(event.currentTarget).get("q") || "").toLowerCase(); const match = links.find((item) => item.label.toLowerCase().includes(query)); if (match) window.location.href = match.href; }}><span aria-hidden="true">⌕</span><input name="q" aria-label="Search pages" placeholder="Go to page… (keys, documents, providers)" /></form><button type="button" className="icon-button" aria-label="Toggle color theme" onClick={() => setDark((value) => !value)}><SunMoon size={16} /></button>{user ? <><Link className="user-chip" href="/setup" title={`${user.displayName} — ${user.role}`}>{initials}</Link><form method="post" action="/api/auth/logout"><button type="submit" className="icon-button" aria-label="Sign out" title="Sign out"><LogOut size={16} /></button></form></> : <Link className="btn btn-quiet" href="/login">Sign in <ChevronDown size={14} /></Link>}</div></header>
      {children}
    </main>
  </div>;
}

function Brand({ compact = false }: { compact?: boolean }) {
  return <div className="brand"><div className="brand-mark" aria-hidden="true">IA</div>{!compact && <div className="brand-copy"><strong>IAN TECH AI</strong><span>AI control plane</span></div>}</div>;
}
