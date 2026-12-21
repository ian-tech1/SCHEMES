"use client";

import Link from "next/link";
import { ArrowRight, MailCheck, ShieldCheck } from "lucide-react";
import { useEffect, useState } from "react";

type Mode = "sign-in" | "register" | "forgot" | "reset" | "verify";

export default function LoginPage() {
  const [mode, setMode] = useState<Mode>("sign-in");
  const [email, setEmail] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [token, setToken] = useState("");
  const [message, setMessage] = useState("");
  const [isError, setIsError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [registrationEnabled, setRegistrationEnabled] = useState(true);
  const [emailConfigured, setEmailConfigured] = useState<boolean | null>(null);

  const notify = (text: string, error = false) => { setMessage(text); setIsError(error); };

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const verifyToken = params.get("verifyToken");
    const resetToken = params.get("resetToken");
    const error = params.get("error");
    if (verifyToken) {
      setMode("verify");
      setToken(verifyToken);
      setBusy(true);
      fetch("/api/auth/local/verify-email", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token: verifyToken }),
      }).then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error?.message || "Verification failed.");
        notify("Email verified. You can now sign in.");
        setMode("sign-in");
        window.history.replaceState(null, "", "/login");
      }).catch((failure) => {
        notify(failure instanceof Error ? failure.message : "Verification failed.", true);
      }).finally(() => setBusy(false));
    } else if (resetToken) {
      setMode("reset");
      setToken(resetToken);
      notify("Choose a new password for your account.");
    } else if (error) {
      notify("Sign-in with your identity provider did not complete. Try again or use email and password.", true);
    }
    fetch("/api/auth/me", { cache: "no-store" })
      .then((response) => response.json())
      .then((data) => {
        if (typeof data.registrationEnabled === "boolean") setRegistrationEnabled(data.registrationEnabled);
        if (typeof data.emailDeliveryConfigured === "boolean") setEmailConfigured(data.emailDeliveryConfigured);
      })
      .catch(() => undefined);
  }, []);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      if (mode === "sign-in") {
        const response = await fetch("/api/auth/local/login", {
          method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ email, password }),
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error?.message || "Sign-in failed.");
        window.location.assign("/");
        return;
      }
      if (mode === "register") {
        const response = await fetch("/api/auth/local/register", {
          method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ email, displayName, password }),
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error?.message || "Registration failed.");
        notify(data.message || "Account created.");
        if (response.status === 201) window.setTimeout(() => window.location.assign("/users"), 1200);
        return;
      }
      if (mode === "forgot") {
        const response = await fetch("/api/auth/local/forgot-password", {
          method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ email }),
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error?.message || "Request failed.");
        notify(data.message || "If an account exists, a reset link has been sent.");
        return;
      }
      if (mode === "reset") {
        const response = await fetch("/api/auth/local/reset-password", {
          method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ token, password }),
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error?.message || "Password reset failed.");
        notify(data.message || "Password updated. Sign in with your new password.");
        setMode("sign-in");
        setPassword("");
        window.history.replaceState(null, "", "/login");
      }
    } catch (error) {
      notify(error instanceof Error ? error.message : "Request failed.", true);
    } finally {
      setBusy(false);
    }
  }

  const heading = {
    "sign-in": "Sign in to your control room.",
    register: "Create your account.",
    forgot: "Reset your password.",
    reset: "Choose a new password.",
    verify: "Verifying your email…",
  }[mode];

  return (
    <div className="content">
      <section className="card auth-card">
        <div className="brand-mark" aria-hidden="true">IA</div>
        <div className="eyebrow" style={{ marginTop: 18 }}>IAN TECH AI ACCOUNT</div>
        <h1 style={{ fontSize: 30, marginTop: 8 }}>{heading}</h1>
        <p style={{ color: "var(--muted)", lineHeight: 1.7, marginTop: 12 }}>
          Administrators manage the platform; registered users get self-service access to their own
          API keys, documents and knowledge collections. API clients authenticate separately with scoped platform keys.
        </p>

        {mode === "sign-in" && (
          <>
            <div className="inline-actions" style={{ marginTop: 8 }}>
              <a className="btn btn-primary" href="/api/auth/login">Continue with Manus <ArrowRight size={15} /></a>
              <a className="btn btn-secondary" href="/api/auth/google/login">Continue with Google <ArrowRight size={15} /></a>
            </div>
            <div className="divider" style={{ margin: "18px 0" }}>or use email and password</div>
          </>
        )}

        {mode !== "verify" && (
          <form className="stack" onSubmit={submit}>
            {mode === "register" && (
              <div className="field">
                <label htmlFor="display-name">Display name</label>
                <input id="display-name" value={displayName} onChange={(event) => setDisplayName(event.target.value)} required minLength={2} maxLength={160} />
              </div>
            )}
            {mode !== "reset" && (
              <div className="field">
                <label htmlFor="email">Email</label>
                <input id="email" type="email" autoComplete="username" value={email}
                  onChange={(event) => setEmail(event.target.value)} required />
              </div>
            )}
            {mode !== "forgot" && (
              <div className="field">
                <label htmlFor="password">{mode === "reset" ? "New password" : "Password"}</label>
                <input id="password" type="password"
                  autoComplete={mode === "sign-in" ? "current-password" : "new-password"}
                  minLength={12} value={password} onChange={(event) => setPassword(event.target.value)} required />
                {mode !== "sign-in" && <span className="field-help">At least 12 characters. Stored only as a salted hash.</span>}
              </div>
            )}
            {message && <div className={`alert ${isError ? "alert-error" : "alert-success"}`}>{message}</div>}
            <button className="btn btn-primary" disabled={busy}>
              {busy ? "Working…" : {
                "sign-in": "Sign in securely",
                register: "Create account",
                forgot: "Send reset link",
                reset: "Set new password",
                verify: "Verifying…",
              }[mode]} <ArrowRight size={15} />
            </button>
          </form>
        )}
        {mode === "verify" && message && (
          <div className={`alert ${isError ? "alert-error" : "alert-success"}`} style={{ marginTop: 14 }}>{message}</div>
        )}

        {emailConfigured === false && (mode === "register" || mode === "forgot") && (
          <div className="alert" style={{ marginTop: 14 }}>
            <MailCheck size={15} style={{ verticalAlign: "middle", marginRight: 6 }} />
            Email delivery is not configured on this instance, so verification/reset emails cannot be sent yet.
            Accounts still work; an administrator can verify you or issue a one-time reset link from Users.
          </div>
        )}

        <div className="alert" style={{ marginTop: 18 }}>
          <ShieldCheck size={15} style={{ verticalAlign: "middle", marginRight: 6 }} />
          Passwords are salted and hashed server-side and are never sent to the AI provider.
        </div>

        <p style={{ fontSize: 12, color: "var(--muted)", marginTop: 18, lineHeight: 1.9 }}>
          {mode !== "sign-in" && (
            <><button type="button" className="btn btn-quiet btn-sm" onClick={() => { setMode("sign-in"); setMessage(""); }}>Back to sign in</button>{" "}</>
          )}
          {mode === "sign-in" && registrationEnabled && (
            <><button type="button" className="btn btn-quiet btn-sm" onClick={() => { setMode("register"); setMessage(""); }}>Create an account</button>{" "}</>
          )}
          {mode === "sign-in" && (
            <><button type="button" className="btn btn-quiet btn-sm" onClick={() => { setMode("forgot"); setMessage(""); }}>Forgot password?</button>{" "}</>
          )}
          <br />
          New instance? <Link href="/setup" style={{ color: "var(--teal)", fontWeight: 700 }}>Complete administrator setup</Link>
        </p>
      </section>
    </div>
  );
}
