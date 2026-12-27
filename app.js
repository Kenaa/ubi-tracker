"use strict";
{
const SCALE = ["Not at all", "Minimal", "Mild", "Moderate", "Severe", "Extreme"];
// Clinical core: the Daily Record of Severity of Problems (DRSP), rated 1-6,
// which maps onto the DSM-5 PMDD criteria. Keep all 24 items intact.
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
// Additional categories (not part of the DRSP, kept out of its score).
// Stress: pick causes, then rate each one 1-6 (stored as r.sc_<cause>).
const STRESS_CAUSES = [["money", "Money"], ["work", "Work or study"], ["family", "Family"],
  ["partner", "Partner or relationship"], ["friends", "Friends"], ["health", "Health"], ["other", "Something else"]];
const SC = k => "sc_" + k;
const TOGGLES = {
  stressCauses: STRESS_CAUSES,
  selfcare: [["exercise", "Exercised"], ["meals", "Balanced meals"]],
  habits: [["smoking", "Smoking or vaping"], ["drinking", "Drinking alcohol"], ["diet", "Junk food or poor diet"],
    ["caffeine", "Too much caffeine"]]
};
// Fields from earlier versions: no longer asked, only read so old days still show.
const LEGACY = [["stress", "Overall"], ["cfPartner", "Conflict: partner"], ["cfFamily", "Conflict: family"],
  ["cfFriends", "Conflict: friends"], ["cfWork", "Conflict: work or school"], ["cfOther", "Conflict: someone else"],
  ["stMoney", "Money"], ["stWork", "Work or study"], ["stFamily", "Family"], ["stRel", "Relationship"], ["stHealth", "Health"], ["stOther", "Something else"]];
const CF_KEYS = [...STRESS_CAUSES.map(([k]) => SC(k)), ...LEGACY.map(i => i[0])];
const DEFAULT_MEDS = ["Magnesium 350 mg", "Creatine 5 g", "Fluoxetine 20 mg", "Quetiapine 25 mg"];
const PHASES = [["M", "Menstrual"], ["F", "Follicular"], ["O", "Ovulation"], ["L", "Luteal"]];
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
const hasData = e => CF_KEYS.some(k => Number.isFinite(e.r?.[k])) || !!e.flow || !!e.phase || !!e.meds || !!e.notes || !!e.sh ||
  !!e.medsTaken?.length || Object.keys(TOGGLES).some(t => Object.values(e[t] || {}).some(Boolean));
const bleeding = d => ["light", "medium", "heavy"].includes(entries[d]?.flow);
function cycleDay(d) {
  for (let i = 0; i < 60; i++) { const x = addDays(d, -i); if (bleeding(x) && !bleeding(addDays(x, -1))) return i + 1; }
  return null;
}

// Medication list: defaults plus any added later. Adds and removals are stamped
// on the day's entry they were made on, so the list syncs between phones and
// the newest change for each name wins.
function medList() {
  const last = {};
  for (const m of DEFAULT_MEDS) last[m] = { on: true, t: 0 };
  for (const d in entries) {
    const e = entries[d];
    for (const [m, t] of Object.entries(e.medsAdded || {})) if (!last[m] || t >= last[m].t) last[m] = { on: true, t };
    for (const [m, t] of Object.entries(e.medsRemoved || {})) if (!last[m] || t >= last[m].t) last[m] = { on: false, t };
  }
  const custom = Object.keys(last).filter(m => last[m].on && !DEFAULT_MEDS.includes(m)).sort((a, b) => a.localeCompare(b));
  return [...DEFAULT_MEDS.filter(m => last[m].on), ...custom];
}

// ---------- build form ----------
const setHTML = (id, h) => { const el = $(id); if (el) el.innerHTML = h; };
const scaleRow = (k, l) => `<div class="row" role="group" aria-label="${l}"><div class="q">${l}</div><div class="scale" data-k="${k}">${
  [1, 2, 3, 4, 5, 6].map(n => `<button type="button" data-v="${n}" aria-label="${n}, ${SCALE[n - 1]}">${n}</button>`).join("")}</div></div>`;
const scaleGroup = ([t, h, items]) => `<section><h2>${t}</h2>${h ? `<p class="hint">${h}</p>` : ""}
 <div class="legend"><span>1 ${SCALE[0].toLowerCase()}</span><span>6 ${SCALE[5].toLowerCase()}</span></div>
 ${items.map(([k, l]) => scaleRow(k, l)).join("")}</section>`;
setHTML("groups", GROUPS.map(scaleGroup).join(""));
function renderCauseRows(e) {
  const picked = STRESS_CAUSES.filter(([k]) => e.stressCauses?.[k]);
  const el = $("causeRows"); if (!el) return;
  const want = picked.map(([k]) => k).join();
  if (el.dataset.keys === want) return;
  el.dataset.keys = want;
  el.innerHTML = picked.length ? `<div class="legend"><span>1 ${SCALE[0].toLowerCase()}</span><span>6 ${SCALE[5].toLowerCase()}</span></div>` +
    picked.map(([k, l]) => scaleRow(SC(k), l)).join("") : "";
}
$("phase").innerHTML = PHASES.map(([k, l]) => `<button type="button" data-ph="${k}">${l}</button>`).join("");
$("flow").innerHTML = FLOWS.map(([k, l]) => `<button type="button" data-f="${k}">${l}</button>`).join("");
for (const t in TOGGLES) setHTML(t, TOGGLES[t].map(([k, l]) => `<button type="button" data-t="${t}" data-i="${k}">${l}</button>`).join(""));
let editMeds = false;
function renderMeds(e) {
  const taken = new Set(e.medsTaken || []);
  const list = medList();
  // Keep showing anything taken that day, even if later removed from the list.
  for (const m of taken) if (!list.includes(m)) list.push(m);
  $("medchips").classList.toggle("editing", editMeds);
  $("medchips").innerHTML = list.map(m => `<button type="button" data-m="${esc(m)}" class="${taken.has(m) ? "on" : ""}" aria-pressed="${taken.has(m)}"${
    editMeds ? ` aria-label="Remove ${esc(m)} from the list"` : ""}>${esc(m)}${editMeds ? ' <span aria-hidden="true">×</span>' : ""}</button>`).join("");
  $("medEdit").textContent = editMeds ? "Done" : "Edit list";
  $("medHint").textContent = editMeds ? "Tap a name to remove it from the list. Past days keep what was logged." : "Tap what you took today.";
}

// ---------- render ----------
function render() {
  const e = entry(cur), t = today(), d = parse(cur);
  $("dbig").textContent = cur === t ? "Today" : cur === addDays(t, -1) ? "Yesterday" : d.toLocaleDateString(undefined, { weekday: "long" });
  const cd = cycleDay(cur);
  $("dsub").textContent = d.toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" }) + (cd ? " · cycle day " + cd : "");
  $("dpick").value = cur; $("dpick").max = t;
  $("next").disabled = cur >= t;
  renderCauseRows(e);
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
  document.querySelectorAll("#phase button").forEach(b => {
    const on = e.phase === b.dataset.ph; b.classList.toggle("on", on); b.setAttribute("aria-pressed", on);
  });
  const est = window.UbiCycles.estimate(ctx(), cur), estName = PHASES.find(p => p[0] === est)?.[1];
  $("phaseHint").textContent = (estName ? `Estimated from period dates: ${estName.toLowerCase()}. ` : "") +
    (e.phase ? "Logged by you, used in the reports. Tap again to clear." : "Optional. Tap the phase you're in, if you know it.");
  document.querySelectorAll("button[data-t]").forEach(b => {
    const on = !!e[b.dataset.t]?.[b.dataset.i]; b.classList.toggle("on", on); b.setAttribute("aria-pressed", on);
  });
  renderMeds(e);
  renderHeads();
  if (document.activeElement !== $("meds")) $("meds").value = e.meds || "";
  if (document.activeElement !== $("notes")) $("notes").value = e.notes || "";
  $("sh").checked = !!e.sh; $("care").classList.toggle("show", !!e.sh);
  const n = KEYS.filter(k => Number.isFinite(e.r?.[k])).length;
  const status = pending[cur] ? "saving…" : "saved";
  $("saved").textContent = n ? `${n} of ${KEYS.length} rated · ${status}` : hasData(e) ? `Logged · ${status}` : "Nothing logged for this day yet.";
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

// ---------- cycle report (cycles.js) ----------
let view = "day";
const qs = new URLSearchParams(location.search);
window.UbiCycles.setOptions({ layout: qs.get("layout") || "overlay", summary: qs.get("summary") || "bullets" });
function setView(v) {
  view = v;
  $("tabDay").setAttribute("aria-pressed", v === "day"); $("tabMonth").setAttribute("aria-pressed", v === "month");
  $("tabYear").setAttribute("aria-pressed", v === "year"); $("yearMain").hidden = v !== "year";
  $("tabDoc").setAttribute("aria-pressed", v === "doc"); $("docMain").hidden = v !== "doc";
  $("dayHead").hidden = $("dayMain").hidden = v !== "day";
  $("monthMain").hidden = v !== "month";
  if (v === "month") renderMonth(); else if (v === "year") renderYear(); else if (v === "doc") renderDoc(); else render();
  window.scrollTo(0, 0);
}
// Jump to a day from a report. Taps right after it are ignored, so a double-tap
// that runs on can't change a rating on the form that has just opened.
let openedAt = -1e9;
function openDay(d) { cur = d; setView("day"); openedAt = performance.now(); }
const ctx = () => ({ entries, KEYS, GROUPS, score, addDays, parse, today, esc, STRESS_CAUSES, SC, openDay });
function renderYear() { window.UbiCycles.renderYear($("yr"), ctx()); }
function renderMonth() { window.UbiCycles.render($("cyc"), ctx()); }
function renderDoc() { window.UbiInsights.doctor($("doc"), ctx()); }

// ---------- heads-up before likely hard days (insights.js) ----------
// The card shows on the Day screen. Notifications are optional: this phone
// subscribes to web push and stores the next alerts in push_subs; the
// heads-up function in Supabase sends each one on its day (see README).
let forecast = null, pushMsg = "";
const VAPID = C.VAPID_PUBLIC_KEY || "";
const pushable = () => !!(VAPID && sb && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window);
const standalone = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const iOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const pushIsOn = () => { try { return localStorage.getItem("ubi.push") === "1"; } catch (e) { return false; } };
function pushState() {
  if (!VAPID || !sb) return { state: "off-unavailable" };
  if (!pushable()) return { state: iOS() && !standalone() ? "needs-install" : "off-unavailable" };
  if (Notification.permission === "denied") return { state: "denied" };
  return { state: pushIsOn() && Notification.permission === "granted" ? "on" : "off", msg: pushMsg };
}
function renderHeads() {
  forecast = window.UbiInsights.forecast(ctx());
  const open = !!$("heads").querySelector("details[open]");
  $("heads").innerHTML = window.UbiInsights.headsHTML(forecast, pushState());
  if (open) $("heads").querySelector("details")?.setAttribute("open", "");
}
const b64u = s => { const b = atob((s + "===".slice((s.length + 3) % 4)).replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from(b, c => c.charCodeAt(0)); };
async function pushOn() {
  pushMsg = "";
  try {
    if (await Notification.requestPermission() !== "granted") { pushMsg = "Notifications weren't allowed."; renderHeads(); return; }
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription() || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64u(VAPID) });
    localStorage.setItem("ubi.push", "1"); localStorage.removeItem("ubi.pushSent");
    await pushSync(sub, true);
  } catch (e) { pushMsg = "Couldn't turn on notifications: " + String(e.message || e).slice(0, 120); }
  renderHeads();
}
async function pushOff() {
  pushMsg = "";
  try {
    const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
    if (sub) { await sb.from("push_subs").delete().eq("endpoint", sub.endpoint); await sub.unsubscribe(); }
  } catch (e) { /* turned off on this phone either way */ }
  try { localStorage.removeItem("ubi.push"); localStorage.removeItem("ubi.pushSent"); } catch (e) { /* ignore */ }
  renderHeads();
}
// Stores this phone's subscription and its upcoming alerts, only when they changed.
// The first time, it adds a "notifications are on" alert so it's clear they arrive.
async function pushSync(sub, first) {
  if (!pushable() || !pushIsOn() || !signedIn || Notification.permission !== "granted") return;
  try {
    sub = sub || await (await navigator.serviceWorker.ready).pushManager.getSubscription();
    if (!sub) { localStorage.removeItem("ubi.push"); renderHeads(); return; }
    const f = forecast || window.UbiInsights.forecast(ctx()), alerts = f.alerts.slice();
    if (first) alerts.unshift({ id: "on:" + Date.now(), date: today(), now: true, title: "Heads-up notifications are on",
      body: "You'll get a note on the day the luteal phase starts." });
    const json = sub.toJSON(), key = JSON.stringify([json.endpoint, f.alerts]);
    if (!first && key === localStorage.getItem("ubi.pushSent")) return;
    const { error } = await sb.from("push_subs").upsert({ endpoint: json.endpoint, sub: json, alerts,
      tz: Intl.DateTimeFormat().resolvedOptions().timeZone, updated_at: new Date().toISOString() });
    if (error) { pushMsg = "Couldn't save the notification settings: " + String(error.message || error.code).slice(0, 120); renderHeads(); }
    else { localStorage.setItem("ubi.pushSent", key); if (pushMsg) { pushMsg = ""; renderHeads(); } }
  } catch (e) { /* try again next time */ }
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
  if (!error) { if (pending[d] === body) delete pending[d]; cache(); setSync("Synced"); pushSync(); }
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
  cache(); render(); if (view === "month") renderMonth(); if (view === "year") renderYear(); if (view === "doc") renderDoc(); setSync("Synced");
  pushSync();
  for (const d in pending) flush(d);
}

document.addEventListener("click", ev => {
  if (performance.now() - openedAt < 500) { ev.preventDefault(); return; }
  if (view === "year" && window.UbiCycles.yclick(ev, $("yr"), renderYear)) return;
  if (view === "doc" && window.UbiInsights.dclick(ev, $("doc"), renderDoc)) return;
  const pb = ev.target.closest("[data-push]");
  if (pb) { if (pb.dataset.push === "on") pushOn(); else pushOff(); return; }
  if (view === "month") {
    if (window.UbiCycles.click(ev, $("cyc"), renderMonth)) return;
    const row = ev.target.closest("tr[data-goto]");
    if (row) { openDay(row.dataset.goto); return; }
  }
  const b = ev.target.closest("button"); if (!b) return;
  if (b.dataset.v) { const k = b.parentNode.dataset.k, v = +b.dataset.v; change(e => { if (e.r[k] === v) delete e.r[k]; else e.r[k] = v; }); }
  else if (b.dataset.ph) { const p = b.dataset.ph; change(e => { if (e.phase === p) delete e.phase; else e.phase = p; }); }
  else if (b.dataset.f) { const f = b.dataset.f; change(e => { e.flow = e.flow === f ? "" : f; }); }
  else if (b.dataset.t) {
    const t = b.dataset.t, i = b.dataset.i;
    change(e => {
      e[t] = { ...(e[t] || {}) };
      if (e[t][i]) { delete e[t][i]; if (t === "stressCauses") delete e.r[SC(i)]; } else e[t][i] = true;
    });
  }
  else if (b.dataset.m) {
    const m = b.dataset.m;
    if (editMeds) change(e => {
      e.medsRemoved = { ...(e.medsRemoved || {}), [m]: Date.now() };
      if (e.medsAdded) { e.medsAdded = { ...e.medsAdded }; delete e.medsAdded[m]; }
    });
    else change(e => {
      const s = new Set(e.medsTaken || []);
      if (s.has(m)) s.delete(m); else s.add(m);
      e.medsTaken = [...s];
    });
  }
  else if (b.dataset.d) { cur = b.dataset.d; render(); }
  else if (b.dataset.goto) openDay(b.dataset.goto);
});
$("prev").onclick = () => { cur = addDays(cur, -1); render(); };
$("next").onclick = () => { if (cur < today()) { cur = addDays(cur, 1); render(); } };
$("dpick").onchange = e => { if (e.target.value && e.target.value <= today()) { cur = e.target.value; render(); } };
$("tabDay").onclick = () => setView("day");
$("tabMonth").onclick = () => setView("month");
$("tabYear").onclick = () => setView("year");
$("tabDoc").onclick = () => setView("doc");
$("medEdit").onclick = () => { editMeds = !editMeds; render(); };
$("medAdd").onsubmit = ev => {
  ev.preventDefault();
  const m = $("medNew").value.replace(/\s+/g, " ").trim().slice(0, 60);
  if (!m) return;
  const name = medList().find(x => x.toLowerCase() === m.toLowerCase()) || m;
  change(e => {
    e.medsAdded = { ...(e.medsAdded || {}), [name]: Date.now() };
    if (e.medsRemoved) { e.medsRemoved = { ...e.medsRemoved }; delete e.medsRemoved[name]; }
    e.medsTaken = [...new Set([...(e.medsTaken || []), name])];
  });
  $("medNew").value = "";
};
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
