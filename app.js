"use strict";
{
const SCALE = ["Not at all", "Minimal", "Mild", "Moderate", "Severe", "Extreme"];
// Items follow the Daily Record of Severity of Problems (DRSP), rated 1-6.
const GROUPS = [
  ["Mood and emotions", "How strongly did you feel this today?", [
    ["sad", "Sad, down or blue"], ["hopeless", "Hopeless"], ["worthless", "Worthless or guilty"],
    ["anxious", "Anxious, tense or on edge"], ["swings", "Mood swings or suddenly tearful"],
    ["rejection", "Sensitive to rejection"], ["irritable", "Angry or irritable"],
    ["conflict", "Conflicts with others"], ["overwhelmed", "Overwhelmed, can't cope"], ["outofcontrol", "Out of control"]]],
  ["Mind and energy", "", [
    ["interest", "Less interest in usual things"], ["focus", "Hard to concentrate"], ["tired", "Tired or low energy"],
    ["sleepmore", "Slept more, napped, hard to get up"], ["insomnia", "Trouble falling or staying asleep"],
    ["appetite", "Ate more than usual"], ["cravings", "Food cravings"]]],
  ["Body", "", [
    ["breasttender", "Breast tenderness"], ["bloating", "Bloating, swelling or weight gain"],
    ["headache", "Headache"], ["pain", "Joint or muscle pain"]]],
  ["Impact on the day", "How much did these feelings get in the way of…", [
    ["impWork", "Work, study or home tasks"], ["impSocial", "Hobbies or social life"], ["impRel", "Relationships"]]]
];
const KEYS = GROUPS.flatMap(g => g[2].map(i => i[0]));
const FLOWS = [["none", "None"], ["spotting", "Spotting"], ["light", "Light"], ["medium", "Medium"], ["heavy", "Heavy"]];

const $ = id => document.getElementById(id);
const pad = n => String(n).padStart(2, "0");
const ymd = d => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
const parse = s => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return ymd(d); };
const today = () => ymd(new Date());
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const C = window.UBI_CONFIG || {};
const configured = C.SUPABASE_URL && !C.SUPABASE_URL.includes("YOUR-") && C.SUPABASE_ANON_KEY && !C.SUPABASE_ANON_KEY.includes("YOUR-");
const sb = configured ? window.supabase.createClient(C.SUPABASE_URL, C.SUPABASE_ANON_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, storageKey: "ubi.auth" }
}) : null;

let entries = {}, pending = {}, cur = today(), timer = null, saving = {}, signedIn = false;
try {
  entries = JSON.parse(localStorage.getItem("ubi.entries") || "{}");
  pending = JSON.parse(localStorage.getItem("ubi.pending") || "{}");
} catch (e) { /* storage unavailable */ }
for (const k in pending) entries[k] = pending[k];
const cache = () => {
  try {
    localStorage.setItem("ubi.entries", JSON.stringify(entries));
    localStorage.setItem("ubi.pending", JSON.stringify(pending));
  } catch (e) { /* ignore */ }
};
const entry = d => entries[d] || { r: {} };
const setSync = t => { $("sync").textContent = t; };

function score(e) {
  const v = KEYS.map(k => e.r?.[k]).filter(Number.isFinite);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0;
}
const bleeding = d => ["light", "medium", "heavy"].includes(entries[d]?.flow);
function cycleDay(d) {
  for (let i = 0; i < 60; i++) { const x = addDays(d, -i); if (bleeding(x) && !bleeding(addDays(x, -1))) return i + 1; }
  return null;
}

// ---------- build form ----------
$("groups").innerHTML = GROUPS.map(([t, h, items]) => `<section><h2>${t}</h2>${h ? `<p class="hint">${h}</p>` : ""}
 <div class="legend"><span>1 ${SCALE[0].toLowerCase()}</span><span>6 ${SCALE[5].toLowerCase()}</span></div>
 ${items.map(([k, l]) => `<div class="row" role="group" aria-label="${l}"><div class="q">${l}</div><div class="scale" data-k="${k}">${
   [1, 2, 3, 4, 5, 6].map(n => `<button type="button" data-v="${n}" aria-label="${n}, ${SCALE[n - 1]}">${n}</button>`).join("")}</div></div>`).join("")}</section>`).join("");
$("flow").innerHTML = FLOWS.map(([k, l]) => `<button type="button" data-f="${k}">${l}</button>`).join("");

// ---------- render ----------
function render() {
  const e = entry(cur), t = today(), d = parse(cur);
  $("dbig").textContent = cur === t ? "Today" : cur === addDays(t, -1) ? "Yesterday" : d.toLocaleDateString(undefined, { weekday: "long" });
  const cd = cycleDay(cur);
  $("dsub").textContent = d.toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" }) + (cd ? " · cycle day " + cd : "");
  $("dpick").value = cur; $("dpick").max = t;
  $("next").disabled = cur >= t;
  document.querySelectorAll(".scale").forEach(s => {
    const v = e.r?.[s.dataset.k];
    s.querySelectorAll("button").forEach(b => {
      const n = +b.dataset.v;
      b.classList.toggle("on", n === v); b.classList.toggle("lit", !!v && n < v); b.setAttribute("aria-pressed", n === v);
    });
  });
  document.querySelectorAll("#flow button").forEach(b => {
    const on = (e.flow || "") === b.dataset.f; b.classList.toggle("on", on); b.setAttribute("aria-pressed", on);
  });
  if (document.activeElement !== $("meds")) $("meds").value = e.meds || "";
  if (document.activeElement !== $("notes")) $("notes").value = e.notes || "";
  $("sh").checked = !!e.sh; $("care").classList.toggle("show", !!e.sh);
  const n = KEYS.filter(k => Number.isFinite(e.r?.[k])).length;
  $("saved").textContent = n ? `${n} of ${KEYS.length} rated` + (pending[cur] ? " · saving…" : " · saved") : "Nothing logged for this day yet.";
  renderStrip();
}
function renderStrip() {
  const t = today(); let h = "";
  for (let i = 27; i >= 0; i--) {
    const d = addDays(t, -i), e = entries[d], s = e ? score(e) : 0;
    const a = e ? (.18 + Math.max(0, (s - 1) / 5) * .8).toFixed(2) : .08;
    const lbl = parse(d).toLocaleDateString(undefined, { day: "numeric", month: "short" }) + (e ? "" : ", not logged");
    h += `<button type="button" data-d="${d}" style="--a:${a}" class="${bleeding(d) ? "p" : ""} ${d === cur ? "on" : ""}" aria-label="${esc(lbl)}"></button>`;
  }
  $("strip").innerHTML = h;
}

// ---------- editing & sync ----------
function change(fn) {
  const d = cur, e = structuredClone(entry(d)); e.r = e.r || {}; fn(e); e.updated = Date.now();
  entries[d] = e; pending[d] = e; cache(); render();
  clearTimeout(timer); timer = setTimeout(() => flush(d), 700);
}
async function flush(d) {
  if (!sb || !signedIn || !pending[d]) return;
  if (saving[d]) { saving[d] = "again"; return; }
  saving[d] = true; const body = pending[d];
  const { error } = await sb.from("entries").upsert({ day: d, data: body, updated_at: new Date().toISOString() });
  if (!error) { if (pending[d] === body) delete pending[d]; cache(); setSync("Synced"); }
  else setSync(!navigator.onLine ? "Offline, saved on this phone" : "Couldn't save: " + String(error.message || error.code || "unknown").slice(0, 120));
  const again = saving[d] === "again"; saving[d] = false;
  if (again || (pending[d] && !error)) setTimeout(() => flush(d), 300);
  if (d === cur) render();
}
async function pull() {
  if (!sb || !signedIn) return;
  setSync("Syncing…");
  const { data, error } = await sb.from("entries").select("day,data").order("day");
  if (error) {
    console.error("Supabase load error", error);
    setSync(!navigator.onLine ? "Offline, saved on this phone" : "Server error: " + String(error.message || error.code || "unknown").slice(0, 120));
    return;
  }
  for (const row of data) {
    if (!pending[row.day] && row.data && typeof row.data === "object") entries[row.day] = row.data;
  }
  cache(); render(); setSync("Synced");
  for (const d in pending) flush(d);
}

document.addEventListener("click", ev => {
  const b = ev.target.closest("button"); if (!b) return;
  if (b.dataset.v) { const k = b.parentNode.dataset.k, v = +b.dataset.v; change(e => { if (e.r[k] === v) delete e.r[k]; else e.r[k] = v; }); }
  else if (b.dataset.f) { const f = b.dataset.f; change(e => { e.flow = e.flow === f ? "" : f; }); }
  else if (b.dataset.d) { cur = b.dataset.d; render(); }
});
$("prev").onclick = () => { cur = addDays(cur, -1); render(); };
$("next").onclick = () => { if (cur < today()) { cur = addDays(cur, 1); render(); } };
$("dpick").onchange = e => { if (e.target.value && e.target.value <= today()) { cur = e.target.value; render(); } };
$("meds").oninput = e => change(x => { x.meds = e.target.value.slice(0, 300); });
$("notes").oninput = e => change(x => { x.notes = e.target.value.slice(0, 4000); });
$("sh").onchange = e => change(x => { x.sh = e.target.checked; });
$("backup").onclick = () => {
  const blob = new Blob([JSON.stringify(entries, null, 1)], { type: "application/json" });
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `ubi-checkin-backup-${today()}.json`;
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
$("logout").onclick = async () => {
  if (Object.keys(pending).length && !confirmLeave()) return;
  await sb?.auth.signOut();
  try { localStorage.removeItem("ubi.entries"); localStorage.removeItem("ubi.pending"); } catch (e) { /* ignore */ }
  entries = {}; pending = {}; location.reload();
};
function confirmLeave() { return window.confirm("Some changes haven't synced yet and will be lost. Sign out anyway?"); }
window.addEventListener("online", pull);
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") pull(); });

// ---------- sign-in ----------
function showApp() { $("login").hidden = true; $("app").hidden = false; render(); }
function showLogin(msg) { $("app").hidden = true; $("login").hidden = false; $("loginErr").textContent = msg || ""; }

$("loginForm").onsubmit = async ev => {
  ev.preventDefault();
  if (!sb) return;
  $("loginBtn").disabled = true; $("loginErr").textContent = "";
  const { error } = await sb.auth.signInWithPassword({ email: $("email").value.trim().toLowerCase(), password: $("pass").value });
  $("loginBtn").disabled = false;
  if (error) {
    if (!navigator.onLine) { $("loginErr").textContent = "You're offline. Connect to sign in."; return; }
    const m = String(error.message || error.code || "unknown error");
    $("loginErr").textContent = /invalid login/i.test(m) ? "That email and password didn't match. (Supabase: " + m + ")"
      : "Couldn't sign in. Supabase says: " + m;
    return;
  }
  $("pass").value = "";
};

if (!sb) {
  showLogin("This copy isn't set up yet: fill in config.js (see README).");
  $("loginBtn").disabled = true;
} else {
  sb.auth.onAuthStateChange((event, session) => {
    signedIn = !!session;
    if (session) { showApp(); if (event === "SIGNED_IN" || event === "INITIAL_SESSION") setTimeout(pull, 0); }
    else if (Object.keys(entries).length && !navigator.onLine) { showApp(); setSync("Offline"); }
    else showLogin();
  });
}

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
}
