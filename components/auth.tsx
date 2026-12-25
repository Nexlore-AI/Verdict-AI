"use client";
// Log in / Sign up for Verdict, using the one Nexlore AI account (Supabase Auth).
// Email code first (no password needed); a password login stays available.
import { useEffect, useRef, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";

type View = "login" | "signup" | "code" | "password" | "newpass" | "account";
type Pending = { email: string; create: boolean; data?: Record<string, unknown> };

function friendly(m: string) {
  if (/invalid login credentials/i.test(m)) return "That email and password do not match.";
  if (/signups? not allowed|user not found/i.test(m)) return "We could not find an account with that email. Please sign up first.";
  if (/expired|invalid.*(otp|token)|token.*(expired|invalid)/i.test(m)) return "That code is wrong or has expired. Check it, or send a new one.";
  if (/rate limit|too many|security purposes/i.test(m)) return "Too many tries just now. Please wait a minute and try again.";
  if (/password/i.test(m)) return "Please use a longer password (8 characters or more).";
  return "Something went wrong. Please try again in a minute.";
}

export function AuthButtons() {
  const [user, setUser] = useState<User | null>(null);
  const [view, setView] = useState<View>("login");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<Pending | null>(null);
  const dlg = useRef<HTMLDialogElement>(null);
  const here = () => location.origin + location.pathname;

  useEffect(() => {
    const { data } = supabase().auth.onAuthStateChange((event, session) => {
      setUser(session?.user ?? null);
      if (event === "PASSWORD_RECOVERY") open("newpass");
    });
    return () => data.subscription.unsubscribe();
  }, []);

  function open(v: View) { setView(v); setNote(""); if (!dlg.current?.open) dlg.current?.showModal(); }

  async function sendCode(p: Pending) {
    const { error } = await supabase().auth.signInWithOtp({ email: p.email, options: { shouldCreateUser: p.create, emailRedirectTo: here(), ...(p.data ? { data: p.data } : {}) } });
    if (error) throw error;
  }

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const d = new FormData(e.currentTarget), email = String(d.get("email") || "").trim(), password = String(d.get("password") || "");
    const auth = supabase().auth;
    setBusy(true); setNote("One moment…");
    try {
      if (view === "signup") {
        const optin = d.get("optin") === "on";
        const p = { email, create: true, data: { full_name: String(d.get("name") || "").trim(), signup_site: "verdict", marketing_opt_in: optin } };
        await sendCode(p); setPending(p);
        if (optin) await supabase().rpc("subscribe_newsletter", { p_email: email, p_source: "signup:verdict" });
        setView("code");
      } else if (view === "login") {
        const p = { email, create: false };
        await sendCode(p); setPending(p); setView("code");
      } else if (view === "code" && pending) {
        const { error } = await auth.verifyOtp({ email: pending.email, token: String(d.get("code") || "").trim(), type: "email" });
        if (error) throw error;
        setPending(null); dlg.current?.close();
      } else if (view === "password") {
        const { error } = await auth.signInWithPassword({ email, password });
        if (error) throw error;
        dlg.current?.close();
      } else if (view === "newpass") {
        const { error } = await auth.updateUser({ password });
        if (error) throw error;
        dlg.current?.close();
      }
      setNote("");
    } catch (err) { setNote(friendly((err as Error)?.message || "")); }
    finally { setBusy(false); }
  }

  async function resend() {
    if (!pending) return;
    setNote("Sending a new code…");
    try { await sendCode(pending); setNote("A new code is on its way."); } catch (err) { setNote(friendly((err as Error)?.message || "")); }
  }

  const initial = (user?.user_metadata?.full_name || user?.email || "?").trim().charAt(0).toUpperCase();
  const title = { signup: "Create your free account", login: "Log in", code: "Enter your code", password: "Log in with a password", newpass: "Set a new password", account: "Your account" }[view];
  return (
    <>
      {user
        ? <button type="button" className="nx-auth me" aria-label="Your account" onClick={() => open("account")}>{initial}</button>
        : <><button type="button" className="nx-auth" onClick={() => open("login")}>Log in</button>
            <button type="button" className="nx-auth solid" onClick={() => open("signup")}>Sign up</button></>}
      <dialog ref={dlg} className="nx-dlg" aria-labelledby="nx-h" onClick={(e) => { if (e.target === dlg.current) {
        const r = dlg.current.getBoundingClientRect();
        if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dlg.current.close(); } }}>
        <button type="button" className="nx-x" aria-label="Close" onClick={() => dlg.current?.close()}>×</button>
        {view === "account" && user ? (<>
          <h2 id="nx-h">Your account</h2>
          <p className="nx-sub">{user.user_metadata?.full_name ? `${user.user_metadata.full_name} · ` : ""}{user.email}</p>
          <p className="nx-sub">You are signed in on every Nexlore AI site.</p>
          <button type="button" className="btn ghost" onClick={async () => { await supabase().auth.signOut(); dlg.current?.close(); }}>Log out</button>
        </>) : (
          <form onSubmit={submit} className="nx-form" key={view}>
            <h2 id="nx-h">{title}</h2>
            {view === "signup" && <p className="nx-sub">One account for Verdict, Folio, Beacon, the Academy and nexloreai.com. No password needed: we email you a code.</p>}
            {view === "login" && <p className="nx-sub">We will email you a 6-digit code.</p>}
            {view === "code" && <p className="nx-sub">We sent a code to <b>{pending?.email}</b>. It may take a minute, and can land in spam.</p>}
            {view === "signup" && <label>Your name<input name="name" autoComplete="name" maxLength={120} required /></label>}
            {(view === "signup" || view === "login" || view === "password") && <label>Email<input name="email" type="email" autoComplete="email" maxLength={254} required /></label>}
            {view === "code" && <label>Code from the email<input name="code" className="nx-code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6,10}" minLength={6} maxLength={10} required /></label>}
            {(view === "password" || view === "newpass") && <label>Password<input name="password" type="password" minLength={view === "newpass" ? 8 : undefined}
              autoComplete={view === "password" ? "current-password" : "new-password"} required /></label>}
            {view === "signup" && <label className="nx-check"><input type="checkbox" name="optin" /> Email me product news from Nexlore AI</label>}
            <button className="btn primary" type="submit" disabled={busy}>
              {view === "signup" || view === "login" ? "Email me a code" : view === "code" ? "Continue" : view === "password" ? "Log in" : "Save password"}</button>
            <p className="nx-note" role="status">{note}</p>
            <p className="nx-sub">
              {view === "login" && <><button type="button" className="nx-link" onClick={() => open("password")}>Use a password instead</button> · New here? <button type="button" className="nx-link" onClick={() => open("signup")}>Sign up</button></>}
              {view === "signup" && <>Already have an account? <button type="button" className="nx-link" onClick={() => open("login")}>Log in</button></>}
              {view === "code" && <><button type="button" className="nx-link" onClick={resend}>Send a new code</button> · <button type="button" className="nx-link" onClick={() => open("login")}>Use another email</button></>}
              {view === "password" && <button type="button" className="nx-link" onClick={() => open("login")}>Get a code by email instead</button>}
            </p>
          </form>
        )}
      </dialog>
    </>
  );
}
