"use strict";
// Heads-up before likely hard days, and the doctor report (symptoms before vs
// after the period, cycle by cycle). Reads entries only; app.js owns editing.
window.UbiInsights = (() => {
const DAY = 864e5;
const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
const median = a => { if (!a.length) return null; const s = a.slice().sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const f1 = n => n.toFixed(1);
let ctx;
const diff = (a, b) => Math.round((ctx.parse(b) - ctx.parse(a)) / DAY);
const rated = e => !!e && ctx.KEYS.some(k => Number.isFinite(e.r?.[k]));
const scoreOn = d => rated(ctx.entries[d]) ? ctx.score(ctx.entries[d]) : null;
const fmt = (d, o = { weekday: "short", day: "numeric", month: "short" }) => ctx.parse(d).toLocaleDateString(undefined, o);
const range = (a, b) => a === b ? fmt(a) : `${fmt(a)} to ${fmt(b)}`;
// Short names for messages ("usually irritability, tiredness").
const SHORT = { sad: "feeling down", hopeless: "hopelessness", worthless: "guilt", anxious: "anxiety", swings: "mood swings",
  rejection: "sensitivity to rejection", irritable: "irritability", conflict: "conflict", overwhelmed: "feeling overwhelmed",
  outofcontrol: "feeling out of control", interest: "less interest", focus: "poor concentration", tired: "tiredness",
  sleepmore: "oversleeping", insomnia: "poor sleep", appetite: "eating more", cravings: "cravings", breasttender: "breast tenderness",
  bloating: "bloating", headache: "headaches", pain: "aches", impWork: "trouble with tasks", impSocial: "pulling back socially", impRel: "strain in relationships" };
const CORE_KEYS = ["sad", "hopeless", "worthless", "anxious", "swings", "rejection", "irritable", "conflict"];
const IMPACT = ["impWork", "impSocial", "impRel"];
const itemMean = (dates, k) => mean(dates.map(d => ctx.entries[d]?.r?.[k]).filter(Number.isFinite));
const listText = a => a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " and " + a.at(-1);

// ---------- luteal start ----------
// Notification day = start of the luteal phase. Aiham's rule (Dec 2026): about
// 10 days after the period. LUTEAL.from: "end" counts from the last bleeding
// day, "start" from the first day; "next" is LUTEAL.days before the next period.
const LUTEAL = { from: "end", days: 10 };
function lutealStart(list, t) {
  const cur = list[0];
  if (!cur || cur.unknown) return null;
  const past = list.filter(c => c.closed && !c.partial).slice(0, 6).map(c => c.bleedLen);
  const avgBleed = Math.round(mean(past) || 5);
  const at = (start, bl, L) => LUTEAL.from === "next" ? ctx.addDays(start, L - LUTEAL.days)
    : ctx.addDays(start, (LUTEAL.from === "end" ? bl - 1 : 0) + LUTEAL.days);
  // still bleeding: the period's end isn't known yet, so assume at least the usual length
  const bl = cur.days <= cur.bleedLen ? Math.max(cur.bleedLen, avgBleed) : cur.bleedLen;
  const d = at(cur.start, bl, cur.L);
  if (d >= t) return { date: d, exact: cur.days > cur.bleedLen };
  if (cur.late) return null;
  return { date: at(ctx.addDays(cur.start, cur.L), avgBleed, cur.L), exact: false };
}
const lutealRule = () => LUTEAL.from === "next" ? `${LUTEAL.days} days before the next period` : `${LUTEAL.days} days after the period ${LUTEAL.from === "end" ? "ends" : "starts"}`;

// ---------- heads-up ----------
// Looks at the days around each past period start (14 before to 4 after).
// A day counts as hard when its DRSP score is at least 1 point above her usual
// (median) score. Days that were hard in at least half of the cycles that have
// a rating there make up the personal "hard stretch". With fewer than two
// cycles of ratings it falls back to the 7 days before the period.
const R0 = -14, R1 = 4;
function forecast(c0) {
  ctx = c0;
  const U = window.UbiCycles.use(c0), { list, est } = U.cycles(), t = ctx.today(), cur = list[0];
  if (!cur || cur.unknown) return { status: "noperiod", alerts: [] };
  const lut = lutealStart(list, t);
  const lutAlerts = (usually = "") => lut ? [{ id: lut.date + ":luteal", date: lut.date, title: "Luteal phase starts today",
    body: `Harder days may come before the next period.${usually}` }] : [];
  const starts = list.filter(c => c.next).map(c => c.next).slice(0, 6); // newest first
  const from = ctx.addDays(starts.at(-1) || cur.start, R0);
  const usual = median(Object.keys(ctx.entries).filter(d => d >= from && d <= t).map(scoreOn).filter(v => v != null));
  const line = Math.max(2, (usual ?? 1) + 1);
  const withData = starts.filter(P => { let n = 0; for (let r = R0; r < 0; r++) if (scoreOn(ctx.addDays(P, r)) != null) n++; return n >= 3; });
  const rows = [];
  for (let r = R0; r <= R1; r++) {
    const v = withData.map(P => scoreOn(ctx.addDays(P, r))).filter(x => x != null);
    rows.push({ r, n: v.length, h: v.filter(x => x >= line).length, avg: mean(v) });
  }
  let win = null, personal = withData.length >= 2;
  if (personal) {
    // runs of hard days, allowing a single-day gap; keep the longest (ties: nearest the period)
    const hard = rows.filter(x => x.n >= 2 && x.h / x.n >= .5).map(x => x.r), runs = [];
    for (const r of hard) { const last = runs.at(-1); if (last && r - last.b <= 2) last.b = r; else runs.push({ a: r, b: r }); }
    runs.sort((p, q) => (q.b - q.a) - (p.b - p.a) || Math.abs(p.b) - Math.abs(q.b));
    win = runs.find(x => x.b - x.a >= 1) || null;
    if (!win) return { status: "nopattern", cycles: withData.length, usual, line, rows, lut, alerts: lutAlerts() };
  } else win = { a: -7, b: -1 };

  // which symptoms rise most in that stretch compared with days 4-10
  const base = withData.length ? withData : starts.slice(0, 3);
  const inWin = base.flatMap(P => { const o = []; for (let r = win.a; r <= win.b; r++) o.push(ctx.addDays(P, r)); return o; });
  const foll = base.flatMap(P => [3, 4, 5, 6, 7, 8, 9].map(i => ctx.addDays(P, i)));
  const syms = ctx.KEYS.map(k => { const a = itemMean(inWin, k), b = itemMean(foll, k); return a != null && b != null ? { k, d: a - b, a } : null; })
    .filter(x => x && x.d >= .75 && x.a >= 2.5).sort((p, q) => q.d - p.d).slice(0, 3).map(x => SHORT[x.k]);

  const rNow = diff(cur.start, t), nextP = ctx.addDays(cur.start, est);
  let A, B;
  if (rNow >= Math.max(0, win.a) && rNow <= win.b) { A = ctx.addDays(cur.start, win.a); B = ctx.addDays(cur.start, win.b); }
  else if (cur.late) return { status: "late", personal, cycles: withData.length, win, syms, usual, line, rows, lut, alerts: [] };
  else { A = ctx.addDays(nextP, win.a); B = ctx.addDays(nextP, win.b); }
  if (B < t) { A = ctx.addDays(A, est); B = ctx.addDays(B, est); } // stretch already over this cycle
  const until = diff(t, A);
  const status = until <= 0 ? "now" : until <= 7 ? "soon" : "later";
  const usually = syms.length ? ` Usually: ${listText(syms)}.` : "";
  const basis = personal ? `Based on the last ${withData.length} cycles` : "A general estimate until two cycles are rated";
  // Notifications: one on the day the luteal phase starts (the card still shows the hard stretch).
  const alerts = lutAlerts(usually);
  return { status, lut, A, B, until, personal, cycles: withData.length, win, syms, usual, line, rows, nextP, alerts, basis, usually };
}

function headsHTML(f, push) {
  const esc = ctx.esc;
  let cls = "soft", h = "";
  if (f.status === "now") { cls = "now"; h = `<b>Likely harder days now</b><p>Through ${esc(fmt(f.B))}. ${esc(f.basis)}.${esc(f.usually)}</p>`; }
  else if (f.status === "soon") { cls = "soon"; h = `<b>Harder days likely ${f.until === 1 ? "tomorrow" : `in ${f.until} days`}</b><p>${esc(range(f.A, f.B))}. ${esc(f.basis)}.${esc(f.usually)}</p>`; }
  else if (f.status === "later") h = `<b>Next likely harder stretch: ${esc(range(f.A, f.B))}</b><p>${esc(f.basis)}.${esc(f.usually)}</p>`;
  else if (f.status === "late") { cls = "soon"; h = `<b>The period is later than usual</b><p>Harder days could be now or soon, so the heads-up timing is unsure this cycle.${esc(f.syms.length ? ` Usually: ${listText(f.syms)}.` : "")}</p>`; }
  else if (f.status === "nopattern") h = `<b>No regular hard stretch found</b><p>In the last ${f.cycles} cycles no days around the period were harder than usual in most cycles, so there's no heads-up.</p>`;
  else h = `<b>Heads-up for hard days</b><p>Log period flow and rate days, and this will warn before the days that tend to be harder.</p>`;
  if (f.lut) h += `<p class="lut">Luteal phase ${f.lut.date === ctx.today() ? "starts today" : `from ${esc(fmt(f.lut.date))}`}${f.lut.exact ? "" : " (estimated)"}, ${esc(lutealRule())}.</p>`;
  let how = "";
  if (f.rows && f.status !== "noperiod") {
    how = `<details class="how"><summary>How this is worked out</summary><p>It looks at the 14 days before and 4 days after each of the last few period starts. A day counts as hard when its DRSP score is ${f1(f.line)} or more, one point above the usual score (${f.usual != null ? f1(f.usual) : "–"}). ` +
      (f.personal ? `Days that were hard in at least half of those cycles make the stretch: ${f.win ? `${stretchText(f.win)}.` : "none found."}`
        : `With fewer than two cycles rated, it uses the 7 days before the expected period.`) +
      ` The next period is expected from her average cycle length. It's a guide from past ratings, not a certainty.</p></details>`;
  }
  return `<div class="heads ${cls}" role="status">${h}${pushHTML(push)}${how}</div>`;
}
const stretchText = w => {
  const p = r => r < 0 ? `${-r} day${r === -1 ? "" : "s"} before` : `day ${r + 1} of the period`;
  return `${p(w.a)} to ${p(w.b)}`;
};
function pushHTML(p) {
  if (!p || p.state === "off-unavailable") return "";
  if (p.state === "needs-install") return `<p class="pmsg">To get notifications on iPhone, add this app to the Home Screen and open it from there.</p>`;
  if (p.state === "on") return `<p class="pmsg">Notifications on for this phone, on the day the luteal phase starts. <button type="button" class="link" data-push="off">Turn off</button></p>${p.msg ? `<p class="pmsg">${ctx.esc(p.msg)}</p>` : ""}`;
  if (p.state === "denied") return `<p class="pmsg">Notifications are blocked for this app in the phone's settings.</p>`;
  return `<p class="pmsg"><button type="button" class="pbtn" data-push="on">Notify me when the luteal phase starts</button></p>${p.msg ? `<p class="pmsg">${ctx.esc(p.msg)}</p>` : ""}`;
}

// ---------- doctor report ----------
let nDoc = 3;
function doctor(el, c0) {
  ctx = c0;
  const U = window.UbiCycles.use(c0), { list } = U.cycles(), esc = ctx.esc, t = ctx.today();
  const ITEMS = ctx.GROUPS.map(g => [g[0], g[2]]);
  const all = list.filter(c => c.closed && !c.partial).map(c => {
    const recs = U.dayRecords(c);
    const before = recs.filter(x => x.lateLuteal).map(x => x.d), after = recs.filter(x => x.follicular).map(x => x.d);
    return { c, recs, before, after, cmp: U.compare(recs) };
  }).filter(x => x.cmp);
  const cs = all.slice(0, nDoc); // newest first
  const n = cs.length;
  const fmtS = d => fmt(d, { day: "numeric", month: "short", year: "numeric" });

  let h = `<div class="cyhead"><div><h2>For the doctor</h2><p class="hint">Symptoms before vs after the period, cycle by cycle</p></div>
    <div class="cynav"><span class="seg" role="group" aria-label="Cycles to include">${[3, 6, 12].map(k =>
      `<button type="button" data-doc="${k}" aria-pressed="${nDoc === k}">${k} cycles</button>`).join("")}</span>
    <button type="button" class="printbtn" data-doc="print">Print / PDF</button>
    <button type="button" class="printbtn" data-doc="save">Save / share</button></div></div>`;
  if (!n) {
    el.innerHTML = h + `<section class="rcard"><h3>Not enough data yet</h3><p>This report needs at least one full cycle (two logged period starts) with at least 3 rated days on days 4–10 after the period and 3 in the 7 days before the next one.</p></section>`;
    return;
  }
  const first = cs.at(-1).c.start, last = ctx.addDays(cs[0].c.next, -1);
  h += `<section class="rcard dochead"><p><b>Ubi</b> · daily DRSP ratings (Daily Record of Severity of Problems, each item 1 = not at all to 6 = extreme)</p>
    <p>${n} cycle${n > 1 ? "s" : ""}: ${esc(fmtS(first))} to ${esc(fmtS(last))}${all.length < nDoc ? ` (all complete cycles with enough ratings)` : ""} · prepared ${esc(fmtS(t))}</p>
    <p class="hint"><b>After</b> = days 4–10 counted from the first day of the period (the follicular phase). <b>Before</b> = the 7 days before the next period starts. A symptom counts as <b>worse before</b> in a cycle when its average before is at least 3 (mild) and at least 30% higher than after.</p></section>`;

  // per cycle, per item
  const per = cs.map(x => {
    const it = {};
    for (const k of ctx.KEYS) {
      const b = x.before.filter(d => Number.isFinite(ctx.entries[d]?.r?.[k])), a = x.after.filter(d => Number.isFinite(ctx.entries[d]?.r?.[k]));
      const mb = b.length >= 2 ? itemMean(b, k) : null, ma = a.length >= 2 ? itemMean(a, k) : null;
      it[k] = { b: mb, a: ma, worse: mb != null && ma != null && mb >= 3 && mb >= ma * 1.3 };
    }
    return { ...x, it };
  });
  const items = {};
  for (const k of ctx.KEYS) {
    const pairs = per.map(x => x.it[k]).filter(v => v.b != null && v.a != null);
    items[k] = { b: mean(pairs.map(v => v.b)), a: mean(pairs.map(v => v.a)), k: pairs.filter(v => v.worse).length, m: pairs.length };
  }
  const most = k => items[k].m && items[k].k >= Math.max(1, Math.ceil(items[k].m / 2)) && (n < 2 || items[k].k >= 2);
  const label = Object.fromEntries(ctx.GROUPS.flatMap(g => g[2]));

  // summary
  const rises = cs.filter(x => x.cmp.pct >= 30).length;
  const F = [];
  F.push(`<b>Overall:</b> in <b>${rises} of ${n}</b> cycle${n > 1 ? "s" : ""}, the average score in the 7 days before the period was at least 30% higher than on days 4–10 after it` +
    ` (on average <b>${f1(mean(cs.map(x => x.cmp.mL)))}</b> before vs <b>${f1(mean(cs.map(x => x.cmp.mF)))}</b> after).`);
  const worse = ctx.KEYS.filter(most).sort((p, q) => (items[q].b - items[q].a) - (items[p].b - items[p].a));
  if (worse.length) F.push(`<b>Worse before the period in most cycles:</b> ${worse.length} of 24 items. Biggest rises: ${worse.slice(0, 5).map(k => `${esc(label[k].toLowerCase())} (${f1(items[k].a)} → ${f1(items[k].b)})`).join("; ")}${worse.length > 5 ? ". All items are in the table below" : ""}.`);
  else F.push(`<b>No single symptom</b> was clearly worse before the period in most cycles.`);
  const coreHit = CORE_KEYS.filter(most);
  F.push(`<b>Core mood symptoms</b> (depressed mood, anxiety, mood swings or rejection sensitivity, irritability or conflict): ${coreHit.length
    ? `${coreHit.length} worse before the period in most cycles.` : "none clearly worse before the period in most cycles."}`);
  const impHit = IMPACT.filter(most);
  F.push(`<b>Effect on daily life:</b> ${impHit.length ? `more interference before the period with ${listText(impHit.map(k => ({ impWork: "work or home tasks", impSocial: "hobbies or social life", impRel: "relationships" })[k]))}.`
    : "no clear rise in interference with work, social life or relationships before the period."}`);
  const aft = mean(cs.map(x => x.cmp.mF));
  F.push(aft <= 2 ? `<b>After the period</b> symptoms were minimal (average ${f1(aft)}; 2 = minimal).`
    : `<b>After the period</b> symptoms were still present (average ${f1(aft)}; 2 = minimal, 3 = mild). Ongoing symptoms that get worse before the period are sometimes called premenstrual exacerbation (PME).`);
  const shAll = cs.flatMap(x => x.recs.filter(r => r.e?.sh)), shB = shAll.filter(r => r.lateLuteal).length;
  if (shAll.length) F.push(`<b>Thoughts of self-harm</b> were logged on ${shAll.length} day${shAll.length > 1 ? "s" : ""} in these cycles, ${shB} of them in the 7 days before a period.`);
  const recsAll = cs.flatMap(x => x.recs), reg = U.regularMeds(recsAll);
  const medN = {}; for (const r of recsAll) for (const m of r.e?.medsTaken || []) medN[m] = (medN[m] || 0) + 1;
  const meds = Object.entries(medN).sort((a, b) => b[1] - a[1]);
  if (meds.length) F.push(`<b>Medication and supplements</b> logged in these cycles: ${meds.map(([m, c]) => `${esc(m)} (${c} day${c > 1 ? "s" : ""}${reg.includes(m) ? ", regular" : ""})`).join(", ")}.`);
  const nb = cs.reduce((s, x) => s + x.cmp.nL, 0), na = cs.reduce((s, x) => s + x.cmp.nF, 0);
  F.push(`<span class="soft">Rated days used: ${nb} of ${n * 7} before, ${na} after.</span>`);
  h += `<section class="rcard"><h3>Summary</h3><ul class="finds">${F.map(f => `<li>${f}</li>`).join("")}</ul>
    <p class="disc">DSM-5 PMDD criteria ask for symptoms in the final week before the period that improve within a few days after it starts and become minimal or absent in the week after, confirmed by daily ratings over at least two cycles. This report summarises Ubi's own ratings to support that conversation. It is not a diagnosis.</p></section>`;

  // cycle by cycle
  h += `<section class="rcard"><h3>Cycle by cycle</h3><p class="hint">Average DRSP score across all 24 items.</p><table class="days dtab"><thead><tr><th>Cycle</th><th>Days</th><th>After</th><th>Before</th><th>Change</th></tr></thead><tbody>`;
  for (const x of cs) h += `<tr class="${x.cmp.pct >= 30 ? "hit" : ""}"><td>${esc(fmt(x.c.start, { day: "numeric", month: "short" }))} – ${esc(fmt(ctx.addDays(x.c.next, -1), { day: "numeric", month: "short", year: "numeric" }))}</td><td>${x.c.L}</td>
    <td>${f1(x.cmp.mF)}</td><td>${f1(x.cmp.mL)}</td><td>${x.cmp.pct >= 0 ? "+" : ""}${Math.round(x.cmp.pct)}%</td></tr>`;
  h += `</tbody></table><p class="hint">Highlighted = 30% or higher before the period.</p></section>`;

  // chart around the period start
  const RS = -12, RE = 8, xs = [], P = cs.map(x => x.c.next);
  for (let r = RS; r <= RE; r++) xs.push(r < 0 ? String(r) : `Day ${r + 1}`);
  const ptsFor = fn => xs.map((_, i) => { const v = P.map(p => fn(ctx.addDays(p, RS + i))).filter(Number.isFinite); return v.length ? [i, mean(v)] : null; }).filter(Boolean);
  const series = [{ name: "Overall", color: "var(--berry)", w: 3, pts: ptsFor(scoreOn) },
    ...U.CORE.map(([name, , keys], j) => ({ name, color: U.COLORS[j], w: 1.5, pts: ptsFor(d => { const e = ctx.entries[d]; return e ? mean(keys.map(k => e.r?.[k]).filter(Number.isFinite)) ?? NaN : NaN; }) }))];
  h += `<section class="rcard"><h3>Around the period</h3><p class="hint">Average by day, lined up on the first day of the period: −12 is 12 days before, Day 1 is the first day of bleeding.</p>
    ${U.legend(series.map(s => [s.name, s.color]))}${U.xChart("doc", series, xs, { H: 190 })}</section>`;

  // symptom by symptom
  h += `<section class="rcard"><h3>Symptom by symptom</h3><p class="hint">Average rating after vs before the period, across ${n} cycle${n > 1 ? "s" : ""}. "Worse before" = cycles that met the rule above.</p>
    <table class="days dtab sym"><thead><tr><th>Symptom</th><th>After</th><th>Before</th><th>Worse before</th></tr></thead><tbody>`;
  for (const [g, its] of ITEMS) {
    h += `<tr class="grp"><td colspan="4">${esc(g)}</td></tr>`;
    for (const [k, l] of its) {
      const v = items[k];
      h += `<tr class="${most(k) ? "hit" : ""}"><td>${esc(l)}</td><td>${v.a != null ? f1(v.a) : "–"}</td><td>${v.b != null ? f1(v.b) : "–"}</td><td>${v.m ? `${v.k} of ${v.m}` : "–"}</td></tr>`;
    }
  }
  h += `</tbody></table><p class="hint">Highlighted = worse before the period in most cycles${n >= 2 ? " (and at least 2)" : ""}.</p>
    <p class="disc">Prepared from Ubi's daily check-in. Possible patterns in self-ratings, not a diagnosis.</p></section>`;
  el.innerHTML = h;
}
function dclick(ev, el, rerender) {
  const b = ev.target.closest("[data-doc]");
  if (b) {
    const v = b.dataset.doc;
    if (v === "print") window.UbiCycles.printReport(el);
    else if (v === "save") window.UbiCycles.saveReport(el, "Doctor report");
    else { nDoc = +v; rerender(); }
    return true;
  }
  return window.UbiCycles.yclick(ev, el, rerender);
}

return { forecast, headsHTML, doctor, dclick };
})();
