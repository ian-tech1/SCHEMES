"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { KeyRound, MailCheck, RefreshCw, ScrollText, ShieldCheck, Users } from "lucide-react";

type Me = {
  userId: string; email: string; displayName: string; role: string;
  status: string; emailVerified: boolean; isAdmin: boolean; capabilities: string[];
};
type AdminUser = {
  user_id: string; email: string; display_name: string; role: string;
  status: string; email_verified_at: string | null; last_login_at: string | null;
  created_at: string; has_local_password: boolean;
  active_keys: number; documents: number; collections: number;
};
type AuditEvent = {
  id: number; actor_id: string | null; actor_email: string | null;
  action: string; target_type: string; target_id: string;
  metadata: Record<string, unknown> | string; created_at: string;
};

export default function UsersPage() {
  const [me, setMe] = useState<Me | null>(null);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [counts, setCounts] = useState<{ total: number; admins: number; suspended: number; unverified: number } | null>(null);
  const [auditEvents, setAuditEvents] = useState<AuditEvent[]>([]);
  const [auditByAction, setAuditByAction] = useState<{ action: string; events: number }[]>([]);
  const [search, setSearch] = useState("");
  const [auditSearch, setAuditSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [isError, setIsError] = useState(false);
  const [issuedLink, setIssuedLink] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newUser, setNewUser] = useState({ email: "", displayName: "", password: "", role: "user" });

  const notify = (text: string, error = false) => { setMessage(text); setIsError(error); };

  const load = useCallback(async () => {
    try {
      const meResponse = await fetch("/api/auth/me", { cache: "no-store" });
      const meData = await meResponse.json();
      setMe(meData.user || null);
      if (meData.user?.isAdmin) {
        const [usersResponse, auditResponse] = await Promise.all([
          fetch(`/api/admin/users?limit=200${search ? `&q=${encodeURIComponent(search)}` : ""}`, { cache: "no-store" }),
          fetch(`/api/admin/audit?limit=100${auditSearch ? `&q=${encodeURIComponent(auditSearch)}` : ""}`, { cache: "no-store" }),
        ]);
        const usersData = await usersResponse.json();
        const auditData = await auditResponse.json();
        if (usersResponse.ok) { setUsers(usersData.data || []); setCounts(usersData.counts); }
        if (auditResponse.ok) { setAuditEvents(auditData.data || []); setAuditByAction(auditData.byAction || []); }
      }
    } catch {
      notify("Could not load account information.", true);
    }
    // search/auditSearch are applied through the explicit refresh buttons.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function refreshLists() {
    setBusy(true);
    try {
      const [usersResponse, auditResponse] = await Promise.all([
        fetch(`/api/admin/users?limit=200${search ? `&q=${encodeURIComponent(search)}` : ""}`, { cache: "no-store" }),
        fetch(`/api/admin/audit?limit=100${auditSearch ? `&q=${encodeURIComponent(auditSearch)}` : ""}`, { cache: "no-store" }),
      ]);
      const usersData = await usersResponse.json();
      const auditData = await auditResponse.json();
      if (usersResponse.ok) { setUsers(usersData.data || []); setCounts(usersData.counts); }
      if (auditResponse.ok) { setAuditEvents(auditData.data || []); setAuditByAction(auditData.byAction || []); }
    } finally { setBusy(false); }
  }

  async function patchUser(user: AdminUser, patch: Record<string, unknown>, success: string) {
    setBusy(true);
    try {
      const response = await fetch(`/api/admin/users/${encodeURIComponent(user.user_id)}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(patch),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error?.message || "Update failed.");
      notify(success);
      await refreshLists();
    } catch (error) {
      notify(error instanceof Error ? error.message : "Update failed.", true);
    } finally { setBusy(false); }
  }

  async function userAction(user: AdminUser, action: string) {
    setBusy(true);
    setIssuedLink("");
    try {
      const response = await fetch(`/api/admin/users/${encodeURIComponent(user.user_id)}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error?.message || "Action failed.");
      notify(data.message || "Done.");
      if (data.link) setIssuedLink(data.link);
    } catch (error) {
      notify(error instanceof Error ? error.message : "Action failed.", true);
    } finally { setBusy(false); }
  }

  async function createUser(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      const response = await fetch("/api/admin/users", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(newUser),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error?.message || "User creation failed.");
      notify(`Account created for ${newUser.email}. Share the temporary password securely and ask them to change it.`);
      setNewUser({ email: "", displayName: "", password: "", role: "user" });
      await refreshLists();
    } catch (error) {
      notify(error instanceof Error ? error.message : "User creation failed.", true);
    } finally { setBusy(false); }
  }

  async function resendVerification() {
    setBusy(true);
    try {
      const response = await fetch("/api/auth/local/resend-verification", { method: "POST" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error?.message || "Could not resend verification.");
      notify(data.message || "Verification email sent.");
    } catch (error) {
      notify(error instanceof Error ? error.message : "Could not resend verification.", true);
    } finally { setBusy(false); }
  }

  async function changePassword(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      const response = await fetch("/api/auth/local/change-password", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error?.message || "Password change failed.");
      notify(data.message || "Password changed.");
      setCurrentPassword(""); setNewPassword("");
    } catch (error) {
      notify(error instanceof Error ? error.message : "Password change failed.", true);
    } finally { setBusy(false); }
  }

  if (!me) {
    return (
      <div className="content">
        <div className="page-heading"><div><div className="eyebrow">ACCOUNT</div><h1>Users &amp; account</h1>
          <p>Sign in to manage your account. Administrators also manage every user and the audit log here.</p></div></div>
        <section className="card card-pad"><Link className="btn btn-primary" href="/login">Sign in or register</Link></section>
      </div>
    );
  }

  return (
    <div className="content">
      <div className="page-heading">
        <div>
          <div className="eyebrow">{me.isAdmin ? "ADMINISTRATION" : "SELF-SERVICE ACCOUNT"}</div>
          <h1>Users &amp; account</h1>
          <p>
            {me.isAdmin
              ? "Manage roles, suspension and email verification, issue one-time reset links, and review the audit log."
              : "Your account is scoped to your own API keys, documents and knowledge collections, plus collections shared with you."}
          </p>
        </div>
        <span className="pill"><Users size={13} /> {me.role}</span>
      </div>

      {message && <div className={`alert ${isError ? "alert-error" : "alert-success"}`} style={{ marginBottom: 14 }}>{message}</div>}
      {issuedLink && (
        <div className="alert" style={{ marginBottom: 14 }}>
          One-time link (shown once, share it directly with the user):{" "}
          <code style={{ wordBreak: "break-all" }}>{issuedLink}</code>{" "}
          <button type="button" className="btn btn-quiet btn-sm" onClick={() => navigator.clipboard.writeText(issuedLink)}>Copy</button>
        </div>
      )}

      <div className="dashboard-grid">
        <section className="card card-pad">
          <div className="card-title"><div><h2>Your account</h2><p>{me.displayName} · {me.email}</p></div><ShieldCheck size={17} /></div>
          <div className="stack">
            <div className="inline-actions">
              <span className="pill">{me.role}</span>
              <span className={`pill ${me.status === "suspended" ? "pill-danger" : ""}`}>{me.status}</span>
              <span className={`pill ${me.emailVerified ? "" : "pill-warn"}`}>{me.emailVerified ? "email verified" : "email unverified"}</span>
            </div>
            {!me.emailVerified && (
              <button type="button" className="btn btn-secondary" disabled={busy} onClick={resendVerification}>
                <MailCheck size={14} />Resend verification email
              </button>
            )}
            <div className="inline-actions">
              <Link className="btn btn-quiet" href="/keys"><KeyRound size={14} />My API keys</Link>
              <Link className="btn btn-quiet" href="/documents">My documents</Link>
              <Link className="btn btn-quiet" href="/knowledge">My knowledge</Link>
              <Link className="btn btn-quiet" href="/billing">Billing</Link>
            </div>
            <p className="field-help">
              Capabilities: {me.capabilities.join(", ")}. Owner checks on the server keep every
              non-admin scoped to their own keys, documents and collections.
            </p>
          </div>
        </section>

        <section className="card card-pad">
          <div className="card-title"><div><h2>Change password</h2><p>Local accounts only. Other sessions are signed out.</p></div><KeyRound size={17} /></div>
          <form className="stack" onSubmit={changePassword}>
            <div className="field"><label htmlFor="current-password">Current password</label>
              <input id="current-password" type="password" autoComplete="current-password" value={currentPassword}
                onChange={(event) => setCurrentPassword(event.target.value)} required /></div>
            <div className="field"><label htmlFor="new-password">New password</label>
              <input id="new-password" type="password" autoComplete="new-password" minLength={12} value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)} required />
              <span className="field-help">At least 12 characters.</span></div>
            <button className="btn btn-primary" disabled={busy}>Change password</button>
          </form>
        </section>
      </div>

      {me.isAdmin && (
        <>
          {counts && (
            <div className="stats-grid" style={{ marginTop: 15 }}>
              <section className="card stat-card"><div className="stat-label">Total users</div><div className="stat-value">{counts.total}</div><div className="stat-note">{counts.admins} administrators</div></section>
              <section className="card stat-card"><div className="stat-label">Suspended</div><div className="stat-value">{counts.suspended}</div><div className="stat-note">sessions revoked on suspend</div></section>
              <section className="card stat-card"><div className="stat-label">Email unverified</div><div className="stat-value">{counts.unverified}</div><div className="stat-note">verify or issue a link below</div></section>
              <section className="card stat-card"><div className="stat-label">Audit events (30d)</div><div className="stat-value">{auditByAction.reduce((sum, item) => sum + Number(item.events), 0)}</div><div className="stat-note">{auditByAction[0] ? `top: ${auditByAction[0].action}` : "none yet"}</div></section>
            </div>
          )}

          <section className="card card-pad" style={{ marginTop: 15 }}>
            <div className="card-title"><div><h2>All users</h2><p>Role, suspension and verification take effect immediately.</p></div></div>
            <div className="toolbar">
              <div className="field" style={{ flex: 1 }}>
                <label htmlFor="user-search">Search users</label>
                <input id="user-search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Name, email or user ID" />
              </div>
              <button type="button" className="btn btn-quiet" disabled={busy} onClick={refreshLists}><RefreshCw size={14} />Refresh</button>
            </div>
            <div className="table-wrap">
              <table>
                <thead><tr><th>User</th><th>Role</th><th>Status</th><th>Email</th><th>Activity</th><th>Actions</th></tr></thead>
                <tbody>
                  {users.map((user) => (
                    <tr key={user.user_id}>
                      <td><strong>{user.display_name}</strong><br /><small>{user.email || user.user_id}</small>
                        {user.last_login_at && <><br /><small>last login {new Date(user.last_login_at).toLocaleString()}</small></>}</td>
                      <td><span className={`pill ${user.role === "admin" ? "pill-dark" : "pill-muted"}`}>{user.role}</span></td>
                      <td><span className={`pill ${user.status === "suspended" ? "pill-danger" : ""}`}>{user.status}</span></td>
                      <td>{user.email_verified_at ? "verified" : "unverified"}{user.has_local_password ? "" : " · OAuth"}</td>
                      <td>{user.active_keys} keys · {user.documents} docs · {user.collections} collections</td>
                      <td>
                        <div className="inline-actions">
                          <button type="button" className="btn btn-quiet btn-sm" disabled={busy}
                            onClick={() => patchUser(user, { role: user.role === "admin" ? "user" : "admin" }, "Role updated.")}>
                            {user.role === "admin" ? "Demote" : "Make admin"}
                          </button>
                          <button type="button" className={`btn btn-sm ${user.status === "suspended" ? "btn-secondary" : "btn-danger"}`} disabled={busy}
                            onClick={() => patchUser(user, { status: user.status === "suspended" ? "active" : "suspended" },
                              user.status === "suspended" ? "Account reactivated." : "Account suspended; sessions revoked.")}>
                            {user.status === "suspended" ? "Reactivate" : "Suspend"}
                          </button>
                          {!user.email_verified_at && (
                            <button type="button" className="btn btn-quiet btn-sm" disabled={busy}
                              onClick={() => patchUser(user, { emailVerified: true }, "Email marked verified.")}>Verify email</button>
                          )}
                          {user.has_local_password && (
                            <button type="button" className="btn btn-quiet btn-sm" disabled={busy}
                              onClick={() => userAction(user, "issue-password-reset")}>Reset link</button>
                          )}
                          <button type="button" className="btn btn-quiet btn-sm" disabled={busy}
                            onClick={() => userAction(user, "revoke-sessions")}>Revoke sessions</button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!users.length && <div className="empty"><Users size={20} /><strong>No users match</strong><p>Try a different search.</p></div>}
          </section>

          <div className="dashboard-grid">
            <section className="card card-pad">
              <div className="card-title"><div><h2>Create user</h2><p>Local account with a temporary password.</p></div><Users size={17} /></div>
              <form className="stack" onSubmit={createUser}>
                <div className="field"><label htmlFor="new-name">Display name</label>
                  <input id="new-name" value={newUser.displayName} onChange={(event) => setNewUser({ ...newUser, displayName: event.target.value })} required minLength={2} /></div>
                <div className="field"><label htmlFor="new-email">Email</label>
                  <input id="new-email" type="email" value={newUser.email} onChange={(event) => setNewUser({ ...newUser, email: event.target.value })} required /></div>
                <div className="field"><label htmlFor="new-user-password">Temporary password</label>
                  <input id="new-user-password" type="password" autoComplete="new-password" minLength={12} value={newUser.password}
                    onChange={(event) => setNewUser({ ...newUser, password: event.target.value })} required /></div>
                <div className="field"><label htmlFor="new-role">Role</label>
                  <select id="new-role" value={newUser.role} onChange={(event) => setNewUser({ ...newUser, role: event.target.value })}>
                    <option value="user">User (self-service)</option>
                    <option value="admin">Administrator</option>
                  </select></div>
                <button className="btn btn-primary" disabled={busy}>Create account</button>
              </form>
            </section>

            <section className="card card-pad">
              <div className="card-title"><div><h2>Audit log</h2><p>Who did what, newest first (last 90 days).</p></div><ScrollText size={17} /></div>
              <div className="toolbar">
                <div className="field" style={{ flex: 1 }}>
                  <label htmlFor="audit-search">Search audit log</label>
                  <input id="audit-search" value={auditSearch} onChange={(event) => setAuditSearch(event.target.value)} placeholder="action, actor email, target ID" />
                </div>
                <button type="button" className="btn btn-quiet" disabled={busy} onClick={refreshLists}><RefreshCw size={14} />Search</button>
              </div>
              {auditByAction.length > 0 && (
                <div className="inline-actions" style={{ marginBottom: 10 }}>
                  {auditByAction.slice(0, 6).map((item) => (
                    <button key={item.action} type="button" className="pill pill-muted" style={{ border: 0, cursor: "pointer" }}
                      onClick={() => { setAuditSearch(item.action); }}>
                      {item.action} · {item.events}
                    </button>
                  ))}
                </div>
              )}
              <div style={{ maxHeight: 520, overflow: "auto" }}>
                {auditEvents.length ? auditEvents.map((event) => (
                  <div className="list-row" key={event.id}>
                    <div className="row-main" style={{ alignItems: "flex-start" }}>
                      <span className="row-icon"><ScrollText size={14} /></span>
                      <div>
                        <strong>{event.action}</strong>
                        <small>
                          {event.actor_email || event.actor_id || "system"} · {event.target_type} {event.target_id} · {new Date(event.created_at).toLocaleString()}
                        </small>
                        <small style={{ whiteSpace: "normal", wordBreak: "break-word" }}>
                          {typeof event.metadata === "string" ? event.metadata : JSON.stringify(event.metadata)}
                        </small>
                      </div>
                    </div>
                  </div>
                )) : <div className="empty"><ScrollText size={20} /><strong>No audit events</strong><p>Admin and auth actions will appear here.</p></div>}
              </div>
            </section>
          </div>
        </>
      )}
    </div>
  );
}
