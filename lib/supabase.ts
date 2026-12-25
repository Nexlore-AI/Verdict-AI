// One Supabase project for every Nexlore AI site. The publishable key is meant for browsers;
// Row Level Security decides what it can do. Never put a secret or service-role key here.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const URL = "https://rdrlhynbcnllirmjoxzb.supabase.co";
const KEY = "sb_publishable_XX2DHb1BNBBP4cMDbOg9eQ_KO4i1VTe";
export const AUTH_KEY = "nx-auth";
const CHUNK = 3000;

// Same cookie format as nexloreai.com, the Academy, Folio and Beacon, so one login works everywhere.
function attrs() {
  const parent = /(^|\.)nexloreai\.com$/.test(location.hostname) ? "; Domain=.nexloreai.com" : "";
  return `; Path=/; SameSite=Lax${location.protocol === "https:" ? "; Secure" : ""}${parent}`;
}
function jar(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const c of document.cookie ? document.cookie.split("; ") : []) {
    const i = c.indexOf("=");
    out[c.slice(0, i)] = c.slice(i + 1);
  }
  return out;
}
const cookieStorage = {
  getItem(k: string) {
    const all = jar();
    if (all[k] != null) return decodeURIComponent(all[k]);
    let s = "", i = 0;
    while (all[`${k}.${i}`] != null) s += all[`${k}.${i++}`];
    return i ? decodeURIComponent(s) : null;
  },
  setItem(k: string, v: string) {
    this.removeItem(k);
    const enc = encodeURIComponent(v), a = attrs() + "; Max-Age=34560000";
    if (enc.length <= CHUNK) { document.cookie = `${k}=${enc}${a}`; return; }
    for (let i = 0; i * CHUNK < enc.length; i++) document.cookie = `${k}.${i}=${enc.slice(i * CHUNK, (i + 1) * CHUNK)}${a}`;
  },
  removeItem(k: string) {
    for (const n of Object.keys(jar())) if (n === k || n.startsWith(k + ".")) document.cookie = `${n}=${attrs()}; Max-Age=0`;
  },
};

let client: SupabaseClient | null = null;
export function supabase() {
  return (client ??= createClient(URL, KEY, {
    auth: { storage: cookieStorage, storageKey: AUTH_KEY, flowType: "pkce", persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  }));
}
