"use strict";
// Cycle view: splits the log into menstrual cycles, assigns phases, draws the
// charts, and writes a plain-language summary of patterns and possible causes.
// It only reads entries; app.js owns editing and sync.
window.UbiCycles = (() => {
const CORE = [["Depressed mood", "Depressed", ["sad", "hopeless", "worthless"]], ["Anxiety", "Anxiety", ["anxious"]],
  ["Mood swings", "Swings", ["swings", "rejection"]], ["Irritability", "Irritable", ["irritable", "conflict"]]];
const PHASE = { M: "Menstrual", F: "Follicular", O: "Ovulation", L: "Luteal", "?": "Unknown" };
const HABIT_TAGS = [["drinking", "alcohol"], ["smoking", "smoking"], ["diet", "junk food"], ["caffeine", "lots of caffeine"]];
const DAY = 864e5;

let ctx, opts = { layout: "overlay", summary: "bullets" }, offset = 0, charts = {}, calMonth = null, lastTap = null;
let chartView = "cycle"; // which charts show: "cycle" or "month", kept on this phone
try { if (localStorage.getItem("ubi.chartView") === "month") chartView = "month"; } catch (e) { /* storage unavailable */ }
const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
const f1 = n => n.toFixed(1);
const diff = (a, b) => Math.round((ctx.parse(b) - ctx.parse(a)) / DAY);
const avgOf = (e, keys) => mean(keys.map(k => e.r?.[k]).filter(Number.isFinite));

// ---------- cycles and phases ----------
function cycles() {
  const { entries, addDays, today } = ctx, t = today();
  const bleed = d => ["light", "medium", "heavy"].includes(entries[d]?.flow);
  const anyFlow = d => ["spotting", "light", "medium", "heavy"].includes(entries[d]?.flow);
  // A period start is a bleeding day after a gap; starts closer than 10 days are the same period (missed log days).
  const starts = [];
  for (const d of Object.keys(entries).sort()) if (bleed(d) && !bleed(addDays(d, -1)) && (!starts.length || diff(starts.at(-1), d) >= 10)) starts.push(d);
  const lens = starts.slice(1).map((s, i) => diff(starts[i], s)).filter(n => n >= 15 && n <= 60);
  const est = lens.length ? Math.round(mean(lens.slice(-6))) : 28;
  const out = [];
  const mk = (start, next, partial) => {
    const days = next ? diff(start, next) : diff(start, t) + 1;
    const L = next ? days : Math.max(est, days);
    let bl = 0; if (!partial) while (bl < 10 && anyFlow(addDays(start, bl))) bl++;
    return { start, next, L, days, closed: !!next, partial, late: !next && days > est, bleedLen: Math.max(bl, partial ? 0 : 1) };
  };
  if (!starts.length) {
    out.push({ start: addDays(t, -34), next: null, L: 35, days: 35, closed: false, unknown: true });
    return { list: out, est };
  }
  out.push(mk(addDays(starts[0], -est), starts[0], true));
  starts.forEach((s, i) => out.push(mk(s, starts[i + 1] || null, false)));
  return { list: out.reverse(), est };
}
function phase(c, cd) {
  if (c.unknown) return "?";
  if (cd <= c.bleedLen) return "M";
  if (c.L - cd < 12) return "L";
  if (cd >= c.L - 14) return "O";
  return c.partial ? "?" : "F";
}
// A phase Ubi logged herself (entry.phase = M/F/O/L) wins over the estimate.
const LOGGED = { M: 1, F: 1, O: 1, L: 1 };
const loggedPhase = d => { const p = ctx.entries[d]?.phase; return LOGGED[p] ? p : null; };
const phaseAt = (c, cd) => loggedPhase(ctx.addDays(c.start, cd - 1)) || phase(c, cd);
// Estimated phase for one date (ignores what was logged), for the Day screen.
function estimate(c0, d) {
  ctx = c0;
  const c = cycles().list.find(c => c.start <= d && (!c.next || d < c.next));
  if (!c) return null;
  const p = phase(c, diff(c.start, d) + 1);
  return p === "?" ? null : p;
}

// ---------- day records and tags ----------
function regularMeds(dayList) {
  const withMeds = dayList.filter(x => x.e?.medsTaken?.length);
  if (withMeds.length < 5) return [];
  const n = {};
  for (const x of withMeds) for (const m of x.e.medsTaken) n[m] = (n[m] || 0) + 1;
  return Object.keys(n).filter(m => n[m] / withMeds.length >= .6);
}
function tagsFor(e, regMeds) {
  if (!e) return [];
  const r = e.r || {}, out = [];
  const causes = ctx.STRESS_CAUSES.filter(([k]) => r[ctx.SC(k)] >= 4).map(([, l]) => l.toLowerCase());
  const oldStress = ["stress", "stMoney", "stWork", "stFamily", "stRel", "stHealth", "stOther"].some(k => r[k] >= 4);
  if (causes.length || oldStress) out.push({ k: "stress", label: "high stress" + (causes.length ? ` (${causes.join(", ")})` : ""), causes });
  if (["conflict", "cfPartner", "cfFamily", "cfFriends", "cfWork", "cfOther"].some(k => r[k] >= 4)) out.push({ k: "conflict", label: "high conflict" });
  if (r.insomnia >= 4) out.push({ k: "poorsleep", label: "poor sleep" });
  if (r.sleepmore >= 4) out.push({ k: "oversleep", label: "oversleeping" });
  for (const [k, l] of HABIT_TAGS) if (e.habits?.[k]) out.push({ k, label: l });
  if (e.selfcare?.exercise) out.push({ k: "exercise", label: "exercise" });
  if (e.medsTaken?.length) for (const m of regMeds) if (!e.medsTaken.includes(m)) out.push({ k: "missed:" + m, label: "missed " + m.split(" ")[0].toLowerCase() });
  return out;
}
// One day's entry with its score and core symptom averages.
function dayData(d) {
  const e = ctx.entries[d], s = e && ctx.KEYS.some(k => Number.isFinite(e.r?.[k])) ? ctx.score(e) : null;
  return { d, e, s, core: CORE.map(([, , keys]) => e ? avgOf(e, keys) : null) };
}
function dayRecords(c) {
  const out = [];
  for (let i = 0; i < c.days; i++) {
    const d = ctx.addDays(c.start, i), cd = i + 1;
    out.push({ ...dayData(d), cd, ph: phaseAt(c, cd), own: !!loggedPhase(d),
      lateLuteal: !c.unknown && cd > c.L - 7, follicular: !c.unknown && !c.partial && cd >= 4 && cd <= 10 && cd <= c.L - 12 });
  }
  return out;
}

// ---------- analysis ----------
function compare(recs) {
  const ll = recs.filter(x => x.lateLuteal && x.s != null), fo = recs.filter(x => x.follicular && x.s != null);
  if (ll.length < 3 || fo.length < 3) return null;
  const mL = mean(ll.map(x => x.s)), mF = mean(fo.map(x => x.s));
  const core = CORE.map((g, i) => {
    const a = mean(ll.map(x => x.core[i]).filter(v => v != null)), b = mean(fo.map(x => x.core[i]).filter(v => v != null));
    return a != null && b != null ? { name: g[0], l: a, f: b } : null;
  }).filter(Boolean);
  return { mL, mF, pct: (mL - mF) / mF * 100, nL: ll.length, nF: fo.length, core };
}
const OWN = { poorsleep: ["insomnia"], oversleep: ["sleepmore"], conflict: ["conflict"] };
function scoreEx(x, k) {
  const skip = OWN[k.split(":")[0]]; if (!skip || !x.e) return x.s;
  return mean(ctx.KEYS.filter(q => !skip.includes(q)).map(q => x.e.r?.[q]).filter(Number.isFinite));
}
function causes(recs) {
  const scored = recs.filter(x => x.s != null);
  const byKey = {};
  for (const x of scored) for (const t of x.tags) (byKey[t.k] ||= { label: t.label.replace(/ \(.*\)$/, ""), days: [] }).days.push(x);
  const lutealShare = scored.filter(x => x.ph === "L").length / (scored.length || 1);
  const out = [];
  for (const k in byKey) {
    const w = byKey[k].days, wo = scored.filter(x => !w.includes(x));
    if (w.length < 3 || wo.length < 3) continue;
    const a = mean(w.map(x => scoreEx(x, k))), b = mean(wo.map(x => scoreEx(x, k))), dlt = a - b;
    if (Math.abs(dlt) < .5) continue;
    const share = w.filter(x => x.ph === "L").length / w.length;
    let label = byKey[k].label;
    if (k === "stress") {
      const n = {}; for (const x of w) for (const c of x.tags.find(t => t.k === "stress").causes || []) n[c] = (n[c] || 0) + 1;
      const top = Object.entries(n).sort((p, q) => q[1] - p[1])[0];
      if (top) label += ` (mostly ${top[0]})`;
    }
    out.push({ k, label, a, b, dlt, n: w.length, luteal: share >= .6 && share >= lutealShare * 1.5, share });
  }
  // Next-day effects for things that tend to show up the day after.
  for (const k of ["drinking", "poorsleep", "conflict"]) {
    const after = scored.filter((x, i) => i > 0 && scored[i - 1].tags.some(t => t.k === k) && diff(scored[i - 1].d, x.d) === 1);
    const rest = scored.filter(x => !after.includes(x));
    if (after.length < 3 || rest.length < 3) continue;
    const a = mean(after.map(x => scoreEx(x, k))), b = mean(rest.map(x => scoreEx(x, k))), dlt = a - b;
    if (dlt >= .5) out.push({ k: k + ":next", label: ({ drinking: "alcohol", poorsleep: "poor sleep", conflict: "high conflict" })[k], next: true, a, b, dlt, n: after.length });
  }
  return out.sort((x, y) => Math.abs(y.dlt) - Math.abs(x.dlt)).slice(0, 4);
}
function causeItems(recs) {
  const out = [];
  for (const c of causes(recs)) {
    const worse = c.dlt > 0;
    const when = c.next ? `the day after ${c.label}` : `days with ${c.label}`;
    const lut = c.luteal ? ` ${Math.round(c.share * 100)}% of these days were in the luteal phase, so the cycle may be driving both.` : "";
    const own = OWN[c.k.split(":")[0]] ? " (score without that item)" : "";
    out.push({
      tags: [c.label + (c.next ? " (next day)" : "")],
      b: `<b>Possible cause:</b> ${when} averaged <b>${f1(c.a)}</b> vs <b>${f1(c.b)}</b> on other days${own} · ${c.n} days.${lut}`,
      s: `${when[0].toUpperCase() + when.slice(1)} tended to be ${worse ? "harder" : "easier"} (${f1(c.a)} vs ${f1(c.b)}).${c.luteal ? " Most of those days were in the week or two before a period, so the cycle may be driving both." : ""}`
    });
  }
  return out;
}
function findings(win) {
  const out = [], esc = ctx.esc;
  const cmp = win.map(w => ({ w, c: compare(w.recs) })).filter(x => x.c);
  for (const { w, c } of cmp) {
    const up = c.pct >= 30;
    const top = c.core.slice().sort((a, b) => (b.l - b.f) - (a.l - a.f))[0];
    out.push({
      tags: [up ? "luteal rise" : "no clear luteal rise"],
      b: `<b>${w.title}:</b> the 7 days before the period averaged <b>${f1(c.mL)}</b> vs <b>${f1(c.mF)}</b> on follicular days 4–10 (${c.pct >= 0 ? "+" : ""}${Math.round(c.pct)}%).` +
        (up ? " A rise of 30% or more is what clinicians look for on the DRSP." : " That is below the 30% rise clinicians look for.") +
        (top && top.l - top.f >= 1 ? ` ${esc(top.name)} rose most (${f1(top.f)} → ${f1(top.l)}).` : ""),
      s: `In the ${w.title[0].toLowerCase() + w.title.slice(1)}, symptoms were ${up ? "clearly worse" : "only slightly different"} in the week before the period than after it (${f1(c.mL)} vs ${f1(c.mF)} out of 6)` +
        (top && top.l - top.f >= 1 ? `, mostly ${esc(top.name.toLowerCase())}.` : ".")
    });
  }
  const rises = cmp.filter(x => x.c.pct >= 30).length;
  if (cmp.length >= 2) out.unshift({
    tags: [rises >= 2 ? "repeating pattern" : "no repeating pattern"],
    b: `<b>Pattern:</b> ${rises} of ${cmp.length} cycles with enough data show a luteal rise of 30% or more. Doctors usually want to see it in at least 2 cycles.`,
    s: rises >= 2 ? `The pre-period worsening shows up in ${rises} of the last ${cmp.length} cycles, so it looks like a repeating pattern worth showing a doctor.`
      : `The pre-period worsening shows up in ${rises} of ${cmp.length} cycles, so there's no clear repeating pattern yet.`
  });
  const all = win.flatMap(w => w.recs);
  out.push(...causeItems(all));
  const logged = all.filter(x => x.s != null).length;
  if (!cmp.length) out.push({ tags: ["need more data"],
    b: `<b>Not enough data yet</b> to compare phases: this needs at least 3 rated days in follicular days 4–10 and 3 in the 7 days before a period, with period flow logged.`,
    s: "There isn't enough logged yet to compare the week before a period with the week after. Keep rating daily and logging period flow." });
  out.push({ tags: [], note: true, b: `${logged} of ${all.length} days in this view have DRSP ratings.`, s: `${logged} of ${all.length} days in this view have ratings.` });
  return out;
}

// ---------- charts ----------
const W = 400, PL = 22, PT = 18;
// What a chart's days stand for: how many there are, the phase to shade on each,
// where today is, and how to name a day.
const cycleAxis = c => ({ L: c.L, ph: cd => phaseAt(c, cd), today: !c.closed && !c.unknown ? c.days : null, first: "Day 1", by: "cycle day", name: cd => `<b>Day ${cd}</b>` });
// wins: the cycles (or the month) drawn, as { recs, color }, with recs[0] on the first day.
// The axis runs to the longest of them, so a longer cycle isn't cut off.
// val, valName: the number a line shows for a day. daily: several lines about the
// same single day, so a tap lists them all instead.
function chart(id, ax, wins, series, { H = 170, PR = 10, endLabels = false, val = x => x.s, valName = "score", daily = false, tip = "Tap the chart to see a day. Double-tap to open its log." } = {}) {
  const PB = 22, iw = W - PL - PR, ih = H - PT - PB, L = Math.max(ax.L, ...wins.map(w => w.recs.length));
  const x = cd => PL + (L > 1 ? (cd - 1) / (L - 1) : 0) * iw, y = v => PT + (6 - v) / 5 * ih;
  let g = "";
  // phase bands
  let run = null; const bands = [];
  for (let cd = 1; cd <= ax.L; cd++) { const p = ax.ph(cd); if (!run || run.p !== p) bands.push(run = { p, a: cd, b: cd }); else run.b = cd; }
  for (const b of bands) {
    if (b.p === "F" || b.p === "?") continue;
    const x0 = x(b.a) - (b.a > 1 ? iw / (L - 1) / 2 : 0), x1 = x(b.b) + (b.b < L ? iw / (L - 1) / 2 : 0);
    g += `<rect class="ph ph${b.p}" x="${x0}" y="${PT}" width="${Math.max(1, x1 - x0)}" height="${ih}"/>`;
    if (x1 - x0 > 48) g += `<text class="phl" x="${(x0 + x1) / 2}" y="${PT - 5}" text-anchor="middle">${PHASE[b.p]}</text>`;
  }
  for (const v of [1, 2, 3, 4, 5, 6]) g += `<line class="grid" x1="${PL}" x2="${W - PR}" y1="${y(v)}" y2="${y(v)}"/>` +
    (v % 2 || v === 6 ? `<text class="ax" x="${PL - 6}" y="${y(v) + 4}" text-anchor="end">${v}</text>` : "");
  // a label every 7 days, and always one on the last day
  const ticks = [L]; for (let cd = 1; cd <= L - 3; cd += 7) ticks.push(cd);
  for (const cd of ticks) g += `<text class="ax" x="${x(cd)}" y="${H - 6}" text-anchor="middle">${cd === 1 ? ax.first : cd}</text>`;
  if (ax.today) { const tx = x(ax.today); g += `<line class="today" x1="${tx}" x2="${tx}" y1="${PT}" y2="${PT + ih}"/>`; }
  const labels = [];
  for (const s of series) {
    let dpath = "", prev = null;
    // a new stretch starts with a zero-length line, so a day on its own still shows
    for (const [cd, v] of s.pts) { const at = x(cd).toFixed(1) + " " + y(v).toFixed(1); dpath += (prev && cd - prev <= 2 ? "" : "M" + at) + "L" + at; prev = cd; }
    g += `<path d="${dpath}" fill="none" stroke="${s.color}" stroke-width="${s.w || 2}" stroke-linejoin="round" stroke-linecap="round"/>`;
    if (s.dots) for (const [cd, v] of s.pts) g += `<circle cx="${x(cd)}" cy="${y(v)}" r="3.5" fill="${s.color}" stroke="var(--bg)" stroke-width="2"/>`;
    const last = s.pts.at(-1); if (endLabels && last) labels.push({ y: y(last[1]), x: x(last[0]), t: s.short, c: s.color });
  }
  labels.sort((a, b) => a.y - b.y);
  for (let i = 1; i < labels.length; i++) labels[i].y = Math.max(labels[i].y, labels[i - 1].y + 13);
  for (const l of labels) g += `<text class="dl" x="${W - PR + 6}" y="${Math.min(l.y + 4, H - PB)}">${l.t}</text><line x1="${l.x + 4}" x2="${W - PR + 3}" y1="${l.y}" y2="${l.y}" stroke="${l.c}" stroke-width="1" stroke-dasharray="2 2"/>`;
  charts[id] = { ax, wins, series, x, y, iw, L, val, valName, daily };
  return `<svg class="chart" viewBox="0 0 ${W + (endLabels ? 64 : 0)} ${H}" data-chart="${id}" role="img" aria-label="${ctx.esc(series.map(s => s.name).join(", "))} by ${ax.by}">${g}<line class="cross" x1="0" x2="0" y1="${PT}" y2="${PT + ih}" visibility="hidden"/></svg><div class="tip" data-tip="${id}">${tip}</div>`;
}
const legend = items => `<div class="lg">${items.map(([n, c, dash]) => `<span><i style="background:${c}${dash ? ";height:2px" : ""}"></i>${n}</span>`).join("")}</div>`;
const COLORS = ["var(--s1)", "var(--s2)", "var(--s3)", "var(--s4)"];
function daySeries(recs, name, color, w, val = x => x.s) { return { name, short: name, color, w, dots: true, pts: recs.filter(x => val(x) != null).map(x => [x.cd, val(x)]) }; }
const coreSeries = recs => CORE.map(([name, short], i) => ({ name, short, color: COLORS[i], pts: recs.filter(x => x.core[i] != null).map(x => [x.cd, x.core[i]]) }));
// Logged days behind one point: one per cycle, newest first.
const daysAt = (ch, cd) => ch.wins.map(w => ({ x: w.recs[cd - 1], color: w.color })).filter(o => o.x?.e);
function tipHTML(ch, cd) {
  const days = daysAt(ch, cd);
  const vals = ch.daily ? ch.series.map(s => { const p = s.pts.find(p => p[0] === cd); return p ? `${s.name} ${f1(p[1])}` : null; }).filter(Boolean) : [];
  return `${ch.ax.name(cd)}${vals.length ? ` · ${vals.join(" · ")}` : days.length ? "" : " · not logged"}` +
    days.map(({ x, color }) => `<button type="button" class="godate" data-goto="${x.d}">${color ? `<i style="background:${color}"></i>` : ""}<b>${
      ctx.parse(x.d).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })}</b><span>${x.ph === "?" ? "" : PHASE[x.ph] + " · "}${
      ch.val(x) != null ? ch.valName + " " + f1(ch.val(x)) : "not rated"}</span><em>Open log ›</em></button>`).join("");
}
// The day a double-tap means: the only logged one, or the dot nearest the finger.
function dayAt(ch, cd, py) {
  const days = daysAt(ch, cd);
  if (days.length < 2) return days[0]?.x.d;
  const far = o => ch.val(o.x) == null ? Infinity : Math.abs(ch.y(ch.val(o.x)) - py);
  return days.reduce((a, b) => far(b) < far(a) ? b : a).x.d;
}

// ---------- calendar ----------
// Dot colour = cycle phase. Filled = logged that day, ring = not logged.
const PH_CLASS = { M: "pm", F: "pf", O: "po", L: "pl", "?": "pu" };
// Every day of a month as a day record. cd is the date (1-31), cyc the cycle day.
function monthRecords(list, m) {
  const [Y, M] = m.split("-").map(Number), by = {};
  for (const c of list) for (const x of dayRecords(c)) if (x.d.startsWith(m)) by[x.d] = { ...x, cyc: c.unknown || c.partial ? null : x.cd };
  return [...Array(new Date(Y, M, 0).getDate())].map((_, i) => {
    const d = `${m}-${String(i + 1).padStart(2, "0")}`;
    return { ...(by[d] || { ...dayData(d), ph: "?" }), cd: i + 1 };
  });
}
// The month shown, shared by the calendar and the by-date chart.
function monthHead(suffix = "") {
  const t = ctx.today(), m = calMonth || t.slice(0, 7), minM = (Object.keys(ctx.entries).sort()[0] || t).slice(0, 7);
  return `<div class="calhead"><h3>${ctx.parse(m + "-01").toLocaleDateString(undefined, { month: "long", year: "numeric" })}${suffix}</h3><div class="cynav">
    <button type="button" class="nav" data-cal="-1" ${m <= minM ? "disabled" : ""} aria-label="Previous month">‹</button>
    <button type="button" class="nav" data-cal="1" ${m >= t.slice(0, 7) ? "disabled" : ""} aria-label="Next month">›</button></div></div>`;
}
function calendar(recs) {
  const { today, esc } = ctx, t = today();
  const m = calMonth || t.slice(0, 7), [Y, M] = m.split("-").map(Number);
  const first = new Date(Y, M - 1, 1), days = new Date(Y, M, 0).getDate();
  const lead = (first.getDay() + 6) % 7; // weeks start Monday
  const wd = [...Array(7)].map((_, i) => new Date(2024, 0, 1 + i).toLocaleDateString(undefined, { weekday: "narrow" }));
  let g = wd.map(w => `<div class="cw">${w}</div>`).join("") + `<div></div>`.repeat(lead);
  for (let i = 1; i <= days; i++) {
    const d = `${m}-${String(i).padStart(2, "0")}`, x = recs[i - 1], e = x.e, fut = d > t;
    const per = ["light", "medium", "heavy"].includes(e?.flow), spot = e?.flow === "spotting";
    const lbl = ctx.parse(d).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" }) +
      (e ? ", logged" : ", not logged") + (per ? ", period" : "") + (x.ph !== "?" ? `, ${PHASE[x.ph].toLowerCase()} phase${x.own ? " (logged)" : ""}` : "");
    g += fut ? `<div class="cd fut"><span>${i}</span></div>`
      : `<button type="button" class="cd ${d === t ? "today" : ""}" data-goto="${d}" aria-label="${esc(lbl)}">
        <span>${i}</span><span class="dw">${e || x.ph !== "?" ? `<i class="dot ${PH_CLASS[x.ph]}${e ? "" : " ring"}${x.own ? " own" : ""}"></i>` : ""}</span>${spot ? '<b class="per sp"></b>' : ""}</button>`;
  }
  return `<section class="rcard cal">${monthHead()}
    <p class="hint">Dot colour = cycle phase, estimated from period dates unless a phase was logged that day (dot with a centre). Tap a day to open it.</p>
    <div class="calgrid">${g}</div>
    <div class="lg calk">${[["pm", "Period"], ["pf", "Follicular"], ["po", "Ovulation"], ["pl", "Luteal"]].map(([c, l]) => `<span><i class="dot ${c}"></i>${l}</span>`).join("")}</div>
    <div class="lg calk"><span><i class="dot pu"></i>logged</span><span><i class="dot pu ring"></i>not logged</span><span><i class="dot pu own"></i>phase logged</span><span><b class="per sp"></b>spotting</span></div></section>`;
}
// ---------- by date ----------
// The calendar's month as charts: one point per date, straight through a period.
function byDate(recs) {
  const t = ctx.today(), esc = ctx.esc, at = recs.findIndex(x => x.d === t) + 1;
  const short = d => ctx.parse(d).toLocaleDateString(undefined, { day: "numeric", month: "short" });
  const ax = { L: recs.length, ph: i => recs[i - 1].ph, today: at || null, first: esc(short(recs[0].d)), by: "date",
    name: i => `<b>${esc(short(recs[i - 1].d))}</b>${recs[i - 1].cyc ? ` · cycle day ${recs[i - 1].cyc}` : ""}` };
  const h = `<section class="rcard">${monthHead(" by date")}`;
  if (!recs.some(x => x.s != null)) return h + `<p class="soft">No days rated in this month.</p></section>`;
  return h + `<p class="hint">Every rated day in date order, straight through a new period. Shading shows each day's phase.</p>
    <p class="ct">Overall DRSP score</p>${chart("ms", ax, [{ recs }], [daySeries(recs, "Score", "var(--berry)", 2.5)])}
    <p class="ct">Core PMDD symptoms</p>${legend(CORE.map((g, i) => [g[0], COLORS[i]]))}
    ${chart("mc", ax, [{ recs }], coreSeries(recs), { daily: true })}${phaseKey("follicular, or no phase yet")}</section>`;
}
const phaseKey = (rest = "follicular") => `<div class="lg phk"><span><i class="swM"></i>Menstrual</span><span><i class="swO"></i>Ovulation</span><span><i class="swL"></i>Luteal</span><span>Unshaded: ${rest}</span></div>`;

// ---------- page ----------
function render(el, c0) {
  ctx = c0; charts = {};
  const { list } = cycles(), esc = ctx.esc;
  const maxOff = Math.max(0, list.length - 1);
  offset = Math.min(offset, maxOff);
  const win = list.slice(offset, offset + 3).map((c, i) => {
    const recs = dayRecords(c);
    const fmt = d => ctx.parse(d).toLocaleDateString(undefined, { day: "numeric", month: "short" });
    const title = c.unknown ? "Last 5 weeks" : c.partial ? `Before ${fmt(c.next)}` : !c.closed ? "Current cycle" : `Cycle from ${fmt(c.start)}`;
    const sub = c.unknown ? "No period logged yet, so phases can't be shown." : c.partial ? "Days before the first logged period (phases estimated)."
      : c.closed ? `${fmt(c.start)} – ${fmt(ctx.addDays(c.next, -1))} · ${c.L} days`
      : `Started ${fmt(c.start)} · day ${c.days}${c.late ? ` (longer than her usual ${c.L - 0} days)` : ` of about ${c.L}, phases estimated`}`;
    return { c, recs, title, sub, idx: i };
  });
  const reg = regularMeds(win.flatMap(w => w.recs));
  for (const w of win) for (const x of w.recs) x.tags = tagsFor(x.e, reg);
  const F = findings(win);
  const tagChips = ts => ts.map(t => `<span class="tag">${esc(t)}</span>`).join("");
  const sumHTML = opts.summary === "story"
    ? `<div class="story">${F.filter(f => !f.note).map(f => `<p>${f.s}</p>`).join("")}<p class="soft">${F.find(f => f.note)?.s || ""}</p></div>`
    : `<ul class="finds">${F.map(f => `<li class="${f.note ? "soft" : ""}">${f.tags.length ? `<span class="tags">${tagChips(f.tags)}</span>` : ""}${f.b}</li>`).join("")}</ul>`;

  const range = win.length ? `${win.length} cycle${win.length > 1 ? "s" : ""}: ${win.at(-1).title} to ${offset ? win[0].title : "now"}` : "";
  const month = monthRecords(list, calMonth || ctx.today().slice(0, 7));
  let h = `<div class="cyhead"><div><h2>Cycle report</h2><p class="hint">${esc(range)}</p></div>
    <div class="cynav"><button type="button" class="nav" data-cy="older" ${offset >= maxOff ? "disabled" : ""} aria-label="Older cycles">‹</button>
    <button type="button" class="nav" data-cy="newer" ${offset === 0 ? "disabled" : ""} aria-label="Newer cycles">›</button>
    <button type="button" class="printbtn" data-cy="print">Print / PDF</button>
    <button type="button" class="printbtn" data-cy="save">Save / share</button></div></div>
    ${calendar(month)}
    <section class="rcard"><h3>Summary</h3>${sumHTML}
    <p class="disc">A summary of Ubi's own daily ratings to help a conversation with a doctor. It is not a diagnosis. Possible causes are associations in the records, not proof.</p></section>`;

  // luteal vs follicular comparison
  const cmps = win.map(w => ({ w, c: compare(w.recs) }));
  h += `<section class="rcard"><h3>Before the period vs after</h3><p class="hint">Average DRSP score (1–6) on follicular days 4–10 and in the 7 days before the next period.</p>`;
  for (const { w, c } of cmps) {
    h += `<div class="cmp"><div class="cmpt">${esc(w.title)}${c ? `<span class="soft">${c.pct >= 0 ? "+" : ""}${Math.round(c.pct)}%</span>` : ""}</div>`;
    if (!c) { h += `<p class="soft">Not enough rated days in both windows.</p></div>`; continue; }
    for (const [lab, v, cls] of [["Days 4–10", c.mF, "bf"], ["7 days before period", c.mL, "bl"]])
      h += `<div class="bar"><span>${lab}</span><div class="track"><div class="${cls}" style="width:${(v - 1) / 5 * 100}%"></div></div><b>${f1(v)}</b></div>`;
    h += `</div>`;
  }
  h += `</section>`;

  // charts
  h += `<div class="seg viewseg" role="group" aria-label="Charts">${[["cycle", "By cycle"], ["month", "By month"]].map(([k, l]) =>
    `<button type="button" data-view="${k}" aria-pressed="${chartView === k}">${l}</button>`).join("")}</div>`;
  if (chartView === "month") h += byDate(month);
  else if (opts.layout === "overlay") {
    const ref = win.find(w => w.c.closed && !w.c.partial) || win[0];
    const refName = esc(ref.title[0].toLowerCase() + ref.title.slice(1)), shade = ref.c.unknown ? "" : `Phases are shaded for the ${refName}${ref.c.closed ? `, which had ${ref.c.L} days` : ""}.`;
    // A cycle keeps its colour on every chart; cycles with nothing rated are left out.
    const cyc = win.map((w, i) => ({ recs: w.recs, name: w.title, color: COLORS[i], w: i ? 1.5 : 2.5 })).filter(w => w.recs.some(x => x.s != null));
    const lines = val => cyc.map(w => daySeries(w.recs, w.name, w.color, w.w, val)), key = legend(cyc.map(w => [w.name, w.color]));
    h += `<section class="rcard"><h3>DRSP score by cycle day</h3><p class="hint">Each line is one cycle. A new period starts a new line, back at day 1. ${shade}</p>
      ${key}${chart("ov", cycleAxis(ref.c), cyc, lines())}${phaseKey()}</section>
      <section class="rcard"><h3>Core PMDD symptoms by cycle day</h3><p class="hint">One chart for each DSM-5 core symptom group. Each line is one cycle, in the same colours as above. Tap a chart to see a day, double-tap to open its log.</p>
      ${key}${CORE.map(([name], i) => `<p class="ct">${name}</p>${chart("ovc" + i, cycleAxis(ref.c), cyc, lines(x => x.core[i]), { H: 140, val: x => x.core[i], valName: "rated", tip: "" })}`).join("")}${phaseKey()}</section>`;
  } else {
    for (const w of win) {
      h += `<section class="rcard"><h3>${esc(w.title)}</h3><p class="hint">${esc(w.sub)}</p>
        <p class="ct">Overall DRSP score</p>${chart("s" + w.idx, cycleAxis(w.c), [w], [daySeries(w.recs, "Score", "var(--berry)", 2.5)], { H: 150 })}
        <p class="ct">Core PMDD symptoms</p>${legend(CORE.map((g, i) => [g[0], COLORS[i]]))}
        ${chart("c" + w.idx, cycleAxis(w.c), [w], coreSeries(w.recs), { H: 150, daily: true })}${phaseKey()}</section>`;
    }
  }

  // compact daily table
  h += `<section class="rcard"><h3>Day by day</h3><p class="hint">Tap a day to open it. Symptoms listed when rated 4 or more.</p>`;
  const SYM = Object.fromEntries(ctx.GROUPS.flatMap(g => g[2]));
  for (const w of win) {
    h += `<details ${w.idx === 0 ? "open" : ""}><summary>${esc(w.title)}</summary><table class="days"><thead><tr><th>Date</th><th>Day</th><th>Phase</th><th>Score</th><th>Notable</th></tr></thead><tbody>`;
    for (const x of w.recs.slice().reverse()) {
      const e = x.e;
      const sym = e ? Object.entries(e.r || {}).filter(([k, v]) => SYM[k] && v >= 4).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([k, v]) => `${esc(SYM[k])} ${v}`) : [];
      const tg = x.tags.map(t => `<span class="tag">${esc(t.label)}</span>`).join("");
      const flow = e?.flow && e.flow !== "none" ? `<span class="tag flow">${esc(e.flow)} flow</span>` : "";
      const note = e?.notes ? `<div class="nt">${esc(e.notes.slice(0, 140))}${e.notes.length > 140 ? "…" : ""}</div>` : "";
      h += `<tr data-goto="${x.d}" class="${x.s == null && !e ? "nolog" : ""}"><td>${ctx.parse(x.d).toLocaleDateString(undefined, { day: "numeric", month: "short" })}</td><td>${x.cd}</td>
        <td><span class="pc p${x.ph === "?" ? "U" : x.ph}">${x.ph === "?" ? "–" : PHASE[x.ph]}${x.own ? " ✓" : ""}</span></td><td>${x.s != null ? f1(x.s) : "–"}</td>
        <td>${sym.join(", ")}${flow}${tg}${e?.sh ? '<span class="tag sh">self-harm thoughts</span>' : ""}${note}</td></tr>`;
    }
    h += `</tbody></table></details>`;
  }
  h += `</section>`;
  el.innerHTML = h;
}
function click(ev, el, rerender) {
  const cb = ev.target.closest("[data-cal]");
  if (cb) {
    const [y, m] = (calMonth || ctx.today().slice(0, 7)).split("-").map(Number), n = new Date(y, m - 1 + +cb.dataset.cal, 1);
    calMonth = n.getFullYear() + "-" + String(n.getMonth() + 1).padStart(2, "0");
    // Keep the tapped arrow where it is: the months above it differ in height.
    const nth = [...el.querySelectorAll("[data-cal]")].indexOf(cb), top = cb.getBoundingClientRect().top;
    rerender();
    window.scrollBy(0, el.querySelectorAll("[data-cal]")[nth].getBoundingClientRect().top - top);
    return true;
  }
  const vb = ev.target.closest("[data-view]");
  if (vb) {
    chartView = vb.dataset.view;
    try { localStorage.setItem("ubi.chartView", chartView); } catch (e) { /* ignore */ }
    rerender(); return true;
  }
  const b = ev.target.closest("[data-cy]");
  if (b) {
    if (b.dataset.cy === "older") { offset++; rerender(); }
    else if (b.dataset.cy === "newer") { offset = Math.max(0, offset - 1); rerender(); }
    else if (b.dataset.cy === "print") printReport(el);
    else if (b.dataset.cy === "save") saveReport(el, "Cycle report");
    return true;
  }
  const svg = ev.target.closest("svg[data-chart]");
  if (svg) {
    const id = svg.dataset.chart, ch = charts[id], rect = svg.getBoundingClientRect();
    const vb = svg.viewBox.baseVal, px = (ev.clientX - rect.left) / rect.width * vb.width, py = (ev.clientY - rect.top) / rect.height * vb.height;
    // Double-tap: timed here because phones don't all send dblclick. It opens the day the first tap picked.
    const two = lastTap && lastTap.svg === svg && ev.timeStamp - lastTap.t < 400 && Math.hypot(ev.clientX - lastTap.x, ev.clientY - lastTap.y) < 30 ? lastTap : null;
    if (two) {
      lastTap = null;
      const d = dayAt(ch, two.cd, two.py);
      if (d) ctx.openDay(d);
      return true;
    }
    const cd = Math.max(1, Math.min(ch.L, Math.round((px - PL) / ch.iw * (ch.L - 1)) + 1));
    const cross = svg.querySelector(".cross"); cross.setAttribute("x1", ch.x(cd)); cross.setAttribute("x2", ch.x(cd)); cross.setAttribute("visibility", "visible");
    el.querySelector(`[data-tip="${id}"]`).innerHTML = tipHTML(ch, cd);
    lastTap = { svg, cd, py, x: ev.clientX, y: ev.clientY, t: ev.timeStamp };
    return true;
  }
  return false;
}

// ---------- year view ----------
const MON = [...Array(12)].map((_, i) => new Date(2000, i, 1).toLocaleDateString(undefined, { month: "short" }));
let year = null, ycharts = {};
const ymdLocal = d => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
function xChart(id, series, xs, { H = 170, ymin = 1, ymax = 6, yfmt = v => v, yticks } = {}) {
  const PR = 10, PB = 24, iw = W - PL - PR, ih = H - PT - PB, n = xs.length;
  const x = i => PL + (n > 1 ? i / (n - 1) : .5) * iw, y = v => PT + (ymax - v) / (ymax - ymin) * ih;
  let g = "";
  for (const v of yticks || [1, 2, 3, 4, 5, 6]) g += `<line class="grid" x1="${PL}" x2="${W - PR}" y1="${y(v)}" y2="${y(v)}"/><text class="ax" x="${PL - 6}" y="${y(v) + 4}" text-anchor="end">${yfmt(v)}</text>`;
  const step = Math.max(1, Math.ceil(n / 7));
  xs.forEach((l, i) => { if (i % step === 0 || (i === n - 1 && (n - 1) % step >= step * .7)) g += `<text class="ax" x="${x(i)}" y="${H - 6}" text-anchor="middle">${ctx.esc(l)}</text>`; });
  for (const s of series) {
    let d = "", prev = null;
    for (const [i, v] of s.pts) { d += (prev != null && i - prev <= 1 ? "L" : "M") + x(i).toFixed(1) + " " + y(v).toFixed(1); prev = i; }
    g += `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="${s.w || 2}" stroke-linejoin="round"/>`;
    for (const [i, v] of s.pts) g += `<circle cx="${x(i)}" cy="${y(v)}" r="3.5" fill="${s.color}" stroke="var(--bg)" stroke-width="2"/>`;
  }
  ycharts[id] = { series, xs, x, iw, n, yfmt };
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" data-ychart="${id}" role="img" aria-label="${ctx.esc(series.map(s => s.name).join(", "))}">${g}<line class="cross" x1="0" x2="0" y1="${PT}" y2="${PT + ih}" visibility="hidden"/></svg><p class="tip" data-tip="${id}">Tap the chart to see a point.</p>`;
}
function renderYear(el, c0) {
  ctx = c0; ycharts = {};
  const esc = ctx.esc, t = ctx.today(), Y = year || +t.slice(0, 4);
  const { list } = cycles();
  const firstYear = Math.min(Y, ...Object.keys(ctx.entries).map(d => +d.slice(0, 4)));
  const inY = d => +d.slice(0, 4) === Y;
  // day records for the year, each with its cycle phase
  const recs = list.slice().reverse().flatMap(c => dayRecords(c)).filter(x => inY(x.d));
  const reg = regularMeds(recs);
  for (const x of recs) x.tags = tagsFor(x.e, reg);
  const yc = list.filter(c => !c.unknown && !c.partial && inY(c.start)).reverse()
    .map(c => ({ c, cmp: compare(dayRecords(c)), lab: ctx.parse(c.start).toLocaleDateString(undefined, { day: "numeric", month: "short" }) }));
  const closed = yc.filter(x => x.c.closed), lens = closed.map(x => x.c.L);
  const withCmp = yc.filter(x => x.cmp);
  const firstDay = m => recs.find(x => x.e?.medsTaken?.includes(m))?.d || "9999";
  const medDaysFor = (m, ds) => ds.filter(x => x.e?.medsTaken?.length && x.d >= firstDay(m));
  const months = MON.map((m, i) => {
    const ds = recs.filter(x => +x.d.slice(5, 7) === i + 1), sc = ds.filter(x => x.s != null);
    const cnt = k => ds.filter(x => x.tags.some(t => t.k === k)).length;
    const causeN = {}; for (const x of ds) for (const c of x.tags.find(t => t.k === "stress")?.causes || []) causeN[c] = (causeN[c] || 0) + 1;
    const top = Object.entries(causeN).sort((a, b) => b[1] - a[1])[0];
    const shares = reg.map(m => { const md = medDaysFor(m, ds); return md.length ? md.filter(x => x.e.medsTaken.includes(m)).length / md.length : null; }).filter(v => v != null);
    const adh = shares.length ? Math.round(mean(shares) * 100) : null;
    return { m, i, n: sc.length, days: ds.length, avg: mean(sc.map(x => x.s)), core: CORE.map((_, j) => mean(sc.map(x => x.core[j]).filter(v => v != null))),
      period: ds.filter(x => ["light", "medium", "heavy"].includes(x.e?.flow)).length, stress: cnt("stress"), conflict: cnt("conflict"), top: top?.[0], adh };
  });
  const F = [];
  if (lens.length) {
    const lo = Math.min(...lens), hi = Math.max(...lens);
    F.push({ tags: [hi - lo > 7 ? "irregular cycles" : "regular cycles"],
      b: `<b>Cycles:</b> ${yc.length} started in ${Y}; completed cycles averaged <b>${Math.round(mean(lens))} days</b> (range ${lo}–${hi}).${hi - lo > 7 ? " Lengths vary by more than 7 days, which makes phase estimates less exact." : ""}` });
  }
  if (withCmp.length) {
    const rises = withCmp.filter(x => x.cmp.pct >= 30).length;
    F.push({ tags: [rises >= 2 ? "repeating pattern" : "no repeating pattern"],
      b: `<b>Pattern:</b> ${rises} of ${withCmp.length} cycles with enough data show a rise of 30% or more in the 7 days before the period compared with days 4–10.` });
  }
  if (withCmp.length >= 4) {
    const h = Math.floor(withCmp.length / 2), a = mean(withCmp.slice(0, h).map(x => x.cmp.mL)), b = mean(withCmp.slice(-h).map(x => x.cmp.mL)), d = b - a;
    F.push({ tags: [d <= -.5 ? "improving" : d >= .5 ? "worsening" : "steady"],
      b: `<b>Trend:</b> pre-period scores averaged <b>${f1(a)}</b> in the first ${h} cycles and <b>${f1(b)}</b> in the last ${h} (${d <= -.5 ? "lower, so improving" : d >= .5 ? "higher, so worsening" : "about the same"}).` });
  }
  const rated = months.filter(m => m.n >= 5 && m.avg != null);
  if (rated.length >= 3) {
    const hi = rated.reduce((p, q) => q.avg > p.avg ? q : p), lo = rated.reduce((p, q) => q.avg < p.avg ? q : p);
    F.push({ tags: ["hardest month"], b: `<b>Months:</b> hardest was <b>${hi.m}</b> (average ${f1(hi.avg)}), easiest was <b>${lo.m}</b> (${f1(lo.avg)}).` });
  }
  // medication started or stopped this year, with pre-period scores before and after
  const medEvents = [];
  for (const d in ctx.entries) {
    const e = ctx.entries[d];
    for (const [m, ts] of Object.entries(e.medsAdded || {})) {
      const day = ymdLocal(new Date(ts));
      if (inY(day) && !medEvents.some(ev => ev.m === m)) medEvents.push({ m, d: day, kind: "added" });
    }
  }
  for (const m of reg) { // first day a regular med appears this year counts as its start
    const first = recs.find(x => x.e?.medsTaken?.includes(m));
    if (first && first.d > recs[0]?.d && !medEvents.some(ev => ev.m === m)) {
      const before = recs.filter(x => x.d < first.d && x.e?.medsTaken?.length).length;
      if (before >= 7) medEvents.push({ m, d: first.d, kind: "first logged" });
    }
  }
  for (const ev of medEvents) {
    const bef = withCmp.filter(x => x.c.start < ev.d), aft = withCmp.filter(x => x.c.start >= ev.d);
    const when = ctx.parse(ev.d).toLocaleDateString(undefined, { day: "numeric", month: "short" });
    F.push({ tags: [ev.m.split(" ")[0].toLowerCase() + " " + ev.kind],
      b: `<b>Medication:</b> ${esc(ev.m)} ${ev.kind} on ${when}.` + (bef.length && aft.length
        ? ` Pre-period scores: <b>${f1(mean(bef.map(x => x.cmp.mL)))}</b> before (${bef.length} cycle${bef.length > 1 ? "s" : ""}) vs <b>${f1(mean(aft.map(x => x.cmp.mL)))}</b> after (${aft.length}).${bef.length < 2 || aft.length < 2 ? " Too few cycles to be sure." : ""}`
        : " Not enough cycles on both sides yet to compare.") });
  }
  for (const m of reg) {
    const medDays = medDaysFor(m, recs), n = medDays.filter(x => x.e.medsTaken.includes(m)).length, pct = Math.round(n / medDays.length * 100);
    F.push({ tags: [pct >= 90 ? "taken regularly" : "missed " + m.split(" ")[0].toLowerCase()],
      b: `<b>${esc(m)}:</b> taken on ${pct}% of days with medication logged since ${ctx.parse(firstDay(m)).toLocaleDateString(undefined, { day: "numeric", month: "short" })} (${medDays.length - n} missed).` });
  }
  const causeN = {}; for (const x of recs) for (const c of x.tags.find(t => t.k === "stress")?.causes || []) causeN[c] = (causeN[c] || 0) + 1;
  const cs = Object.entries(causeN).sort((a, b) => b[1] - a[1]);
  if (cs.length) F.push({ tags: ["high stress"], b: `<b>Stress:</b> most common high-stress cause was ${cs.slice(0, 3).map(([c, n]) => `${esc(c)} (${n} days)`).join(", ")}.` });
  F.push(...causeItems(recs));
  const logged = recs.filter(x => x.s != null).length;
  if (!withCmp.length) F.push({ tags: ["need more data"], b: "<b>Not enough data yet</b> for cycle comparisons this year. They need period flow logged and rated days before and after each period." });
  F.push({ tags: [], note: true, b: `${logged} days in ${Y} have DRSP ratings.` });

  let h = `<div class="cyhead"><div><h2>Year ${Y}</h2><p class="hint">Trends across the year</p></div>
    <div class="cynav"><button type="button" class="nav" data-yr="older" ${Y <= firstYear ? "disabled" : ""} aria-label="Previous year">‹</button>
    <button type="button" class="nav" data-yr="newer" ${Y >= +t.slice(0, 4) ? "disabled" : ""} aria-label="Next year">›</button>
    <button type="button" class="printbtn" data-yr="print">Print / PDF</button>
    <button type="button" class="printbtn" data-yr="save">Save / share</button></div></div>
    <section class="rcard"><h3>Summary</h3><ul class="finds">${F.map(f => `<li class="${f.note ? "soft" : ""}">${f.tags.length ? `<span class="tags">${f.tags.map(x => `<span class="tag">${esc(x)}</span>`).join("")}</span>` : ""}${f.b}</li>`).join("")}</ul>
    <p class="disc">A summary of Ubi's own daily ratings to help a conversation with a doctor. It is not a diagnosis. Possible causes are associations in the records, not proof.</p></section>`;
  if (yc.length) {
    const xs = yc.map(x => x.lab);
    h += `<section class="rcard"><h3>Before the period vs after, cycle by cycle</h3><p class="hint">Average DRSP score in the 7 days before each period and on days 4–10, one point per cycle.</p>
      ${legend([["7 days before period", "var(--berry)"], ["Days 4–10", "var(--soft)"]])}
      ${xChart("yc", [{ name: "Before period", color: "var(--berry)", w: 2.5, pts: yc.map((x, i) => x.cmp ? [i, x.cmp.mL] : null).filter(Boolean) },
        { name: "Days 4–10", color: "var(--soft)", pts: yc.map((x, i) => x.cmp ? [i, x.cmp.mF] : null).filter(Boolean) }], xs)}</section>`;
    if (lens.length) {
      const mx = Math.max(...lens, 35);
      h += `<section class="rcard"><h3>Cycle length</h3><p class="hint">Days from one period start to the next.</p>${closed.map(x =>
        `<div class="bar"><span>${esc(x.lab)}</span><div class="track"><div class="bf" style="width:${x.c.L / mx * 100}%"></div></div><b>${x.c.L}</b></div>`).join("")}</section>`;
    }
  }
  const ms = months.filter(m => m.n);
  if (ms.length) {
    const upto = Y === +t.slice(0, 4) ? +t.slice(5, 7) : 12, xs = MON.slice(0, upto);
    h += `<section class="rcard"><h3>Monthly average</h3><p class="hint">Overall DRSP score and the four DSM-5 core symptom groups, averaged per month.</p>
      ${legend([["Overall", "var(--berry)"], ...CORE.map((g, i) => [g[0], COLORS[i]])])}
      ${xChart("ym", [{ name: "Overall", color: "var(--berry)", w: 3, pts: months.slice(0, upto).filter(m => m.n).map(m => [m.i, m.avg]) },
        ...CORE.map((g, j) => ({ name: g[0], color: COLORS[j], w: 1.5, pts: months.slice(0, upto).filter(m => m.core[j] != null).map(m => [m.i, m.core[j]]) }))], xs, { H: 190 })}</section>`;
  }
  h += `<section class="rcard"><h3>Month by month</h3><table class="days ytab"><thead><tr><th>Month</th><th>Rated</th><th>Avg</th><th>Period</th><th>Stress</th><th>Conflict</th><th>Meds</th></tr></thead><tbody>`;
  for (const m of months) {
    if (!m.days) continue;
    h += `<tr><td>${m.m}</td><td>${m.n}</td><td>${m.avg != null ? f1(m.avg) : "–"}</td><td>${m.period}</td><td>${m.stress}${m.top ? `<div class="nt">${esc(m.top.split(" ")[0])}</div>` : ""}</td><td>${m.conflict}</td><td>${m.adh != null ? m.adh + "%" : "–"}</td></tr>`;
  }
  h += `</tbody></table><p class="hint">Rated = days with DRSP ratings. Period = bleeding days. Stress and Conflict = days rated 4 or more (top stress cause below). Meds = share of regular medication taken on days with medication logged.</p></section>`;
  el.innerHTML = h;
}
function yclick(ev, el, rerender) {
  const b = ev.target.closest("[data-yr]");
  if (b) {
    const cy = +ctx.today().slice(0, 4), Y = year || cy;
    if (b.dataset.yr === "older") { year = Y - 1; rerender(); }
    else if (b.dataset.yr === "newer") { year = Math.min(cy, Y + 1); rerender(); }
    else if (b.dataset.yr === "print") printReport(el);
    else if (b.dataset.yr === "save") saveReport(el, `Year ${Y} report`);
    return true;
  }
  const svg = ev.target.closest("svg[data-ychart]");
  if (svg) {
    const id = svg.dataset.ychart, ch = ycharts[id], rect = svg.getBoundingClientRect();
    const px = (ev.clientX - rect.left) / rect.width * svg.viewBox.baseVal.width;
    const i = Math.max(0, Math.min(ch.n - 1, Math.round((px - PL) / ch.iw * (ch.n - 1))));
    const cross = svg.querySelector(".cross"); cross.setAttribute("x1", ch.x(i)); cross.setAttribute("x2", ch.x(i)); cross.setAttribute("visibility", "visible");
    const vals = ch.series.map(s => { const p = s.pts.find(p => p[0] === i); return p ? `${s.name} ${f1(p[1])}` : null; }).filter(Boolean);
    el.querySelector(`[data-tip="${id}"]`).innerHTML = `<b>${ctx.esc(ch.xs[i])}</b> · ${vals.length ? vals.join(" · ") : "no data"}`;
    return true;
  }
  return false;
}
// Print / PDF uses the browser's print dialog. The app saved to the home
// screen may ignore window.print() with no sign (iPhone), so a second button,
// Save / share, always offers the report as a self-contained file that can be
// sent, saved, or opened and printed from the phone.
function printReport(el) {
  el.querySelectorAll("details").forEach(d => { d.open = true; });
  try { window.print(); } catch (e) { /* nothing more to do: Save / share is next to it */ }
}
function reportHTML(el, title) {
  const css = [...document.styleSheets].map(s => { try { return [...s.cssRules].map(r => r.cssText).join("\n"); } catch (e) { return ""; } }).join("\n");
  const c = el.cloneNode(true);
  c.querySelectorAll(".cynav,.seg,.tip,[data-cal]").forEach(n => n.remove());
  c.querySelectorAll("details").forEach(d => { d.open = true; });
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${ctx.esc(title)}</title><style>${css}
:root{color-scheme:light}.wrap{padding-bottom:24px}</style></head>
<body><main class="wrap" id="${el.parentNode.id}">${c.innerHTML}</main></body></html>`;
}
async function saveReport(el, title) {
  const name = `${title} ${ctx.today()}.html`;
  const file = new File([reportHTML(el, title)], name, { type: "text/html" });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title }); return; }
    catch (e) { if (e.name === "AbortError") return; }
  }
  const a = document.createElement("a"); a.href = URL.createObjectURL(file); a.download = name;
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
window.addEventListener("beforeprint", () => document.querySelectorAll("#cyc details").forEach(d => { d.open = true; }));
// Shared pieces for insights.js (heads-up and doctor report).
const use = c0 => { ctx = c0; return { cycles, dayRecords, compare, regularMeds, xChart, legend, CORE, COLORS, PHASE }; };
return { render, click, renderYear, yclick, estimate, PHASE, use, printReport, saveReport, setOptions: o => Object.assign(opts, o) };
})();
