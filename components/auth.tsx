"use client";
// Log in / Sign up for Verdict, using the one Nexlore AI account (Supabase Auth).
import { useEffect, useRef, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";

type View = "login" | "signup" | "reset" | "newpass" | "sent" | "account";

function friendly(m: string) {
  if (/invalid login credentials/i.test(m)) return "That email and password do not match.";
  if (/email not confirmed/i.test(m)) return "Please confirm your email first. The link is in your inbox.";
  if (/rate limit|too many/i.test(m)) return "Too many tries just now. Please wait a minute and try again.";
  if (/password/i.test(m)) return "Please use a longer password (8 characters or more).";
  return "Something went wrong. Please try again in a minute.";
}

export function AuthButtons() {
  const [user, setUser] = useState<User | null>(null);
  const [view, setView] = useState<View>("login");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [sentTo, setSentTo] = useState("");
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

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const d = new FormData(e.currentTarget), email = String(d.get("email") || "").trim(), password = String(d.get("password") || "");
    const auth = supabase().auth;
    setBusy(true); setNote("One moment…");
    try {
      if (view === "signup") {
        const optin = d.get("optin") === "on";
        const { data, error } = await auth.signUp({ email, password, options: { emailRedirectTo: here(),
          data: { full_name: String(d.get("name") || "").trim(), signup_site: "verdict", marketing_opt_in: optin } } });
        if (error) throw error;
        if (optin) await supabase().rpc("subscribe_newsletter", { p_email: email, p_source: "signup:verdict" });
        if (data.session) dlg.current?.close(); else { setSentTo(email); setView("sent"); }
      } else if (view === "login") {
        const { error } = await auth.signInWithPassword({ email, password });
        if (error) throw error;
        dlg.current?.close();
      } else if (view === "reset") {
        const { error } = await auth.resetPasswordForEmail(email, { redirectTo: here() });
        if (error) throw error;
        setSentTo(email); setView("sent");
      } else if (view === "newpass") {
        const { error } = await auth.updateUser({ password });
        if (error) throw error;
        dlg.current?.close();
      }
      setNote("");
    } catch (err) { setNote(friendly((err as Error)?.message || "")); }
    finally { setBusy(false); }
  }

  const initial = (user?.user_metadata?.full_name || user?.email || "?").trim().charAt(0).toUpperCase();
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
        </>) : view === "sent" ? (<>
          <h2 id="nx-h">Check your email</h2>
          <p className="nx-sub">We sent a link to <b>{sentTo}</b>. Open it on this device to finish.</p>
        </>) : (
          <form onSubmit={submit} className="nx-form" key={view}>
            <h2 id="nx-h">{view === "signup" ? "Create your free account" : view === "login" ? "Log in" : view === "reset" ? "Reset your password" : "Set a new password"}</h2>
            {view === "signup" && <p className="nx-sub">One account for Verdict, Folio, Beacon, the Academy and nexloreai.com.</p>}
            {view === "signup" && <label>Your name<input name="name" autoComplete="name" maxLength={120} required /></label>}
            {view !== "newpass" && <label>Email<input name="email" type="email" autoComplete="email" maxLength={254} required /></label>}
            {view !== "reset" && <label>Password<input name="password" type="password" minLength={view === "login" ? undefined : 8}
              autoComplete={view === "login" ? "current-password" : "new-password"} required /></label>}
            {view === "signup" && <label className="nx-check"><input type="checkbox" name="optin" /> Email me product news from Nexlore AI</label>}
            <button className="btn primary" type="submit" disabled={busy}>
              {view === "signup" ? "Sign up" : view === "login" ? "Log in" : view === "reset" ? "Send the link" : "Save password"}</button>
            <p className="nx-note" role="status">{note}</p>
            <p className="nx-sub">
              {view === "login" && <><button type="button" className="nx-link" onClick={() => open("reset")}>Forgot your password?</button> · New here? <button type="button" className="nx-link" onClick={() => open("signup")}>Sign up</button></>}
              {view === "signup" && <>Already have an account? <button type="button" className="nx-link" onClick={() => open("login")}>Log in</button></>}
              {view === "reset" && <button type="button" className="nx-link" onClick={() => open("login")}>Back to log in</button>}
            </p>
          </form>
        )}
      </dialog>
    </>
  );
}
