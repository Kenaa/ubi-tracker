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

let ctx, opts = { layout: "overlay", summary: "bullets" }, offset = 0, charts = {};
const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
const f1 = n => n.toFixed(1);
const diff = (a, b) => Math.round((ctx.parse(b) - ctx.parse(a)) / DAY);
const avgOf = (e, keys) => mean(keys.map(k => e.r?.[k]).filter(Number.isFinite));

// ---------- cycles and phases ----------
function cycles() {
  const { entries, addDays, today } = ctx, t = today();
  const bleed = d => ["light", "medium", "heavy"].includes(entries[d]?.flow);
  const anyFlow = d => ["spotting", "light", "medium", "heavy"].includes(entries[d]?.flow);
  const starts = Object.keys(entries).sort().filter(d => bleed(d) && !bleed(addDays(d, -1)) && !bleed(addDays(d, -2)));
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
function dayRecords(c) {
  const { entries, addDays, KEYS, score } = ctx, out = [];
  for (let i = 0; i < c.days; i++) {
    const d = addDays(c.start, i), e = entries[d], cd = i + 1;
    const s = e && KEYS.some(k => Number.isFinite(e.r?.[k])) ? score(e) : null;
    out.push({ d, cd, ph: phase(c, cd), e, s, core: CORE.map(([, , keys]) => e ? avgOf(e, keys) : null),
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
  for (const c of causes(all)) {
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
  const logged = all.filter(x => x.s != null).length;
  if (!cmp.length) out.push({ tags: ["need more data"],
    b: `<b>Not enough data yet</b> to compare phases: this needs at least 3 rated days in follicular days 4–10 and 3 in the 7 days before a period, with period flow logged.`,
    s: "There isn't enough logged yet to compare the week before a period with the week after. Keep rating daily and logging period flow." });
  out.push({ tags: [], note: true, b: `${logged} of ${all.length} days in this view have DRSP ratings.`, s: `${logged} of ${all.length} days in this view have ratings.` });
  return out;
}

// ---------- charts ----------
const W = 400, PL = 22, PT = 18;
function chart(id, c, recs, series, { H = 170, PR = 10, endLabels = false } = {}) {
  const PB = 22, iw = W - PL - PR, ih = H - PT - PB, L = c.L;
  const x = cd => PL + (L > 1 ? (cd - 1) / (L - 1) : 0) * iw, y = v => PT + (6 - v) / 5 * ih;
  let g = "";
  // phase bands
  let run = null; const bands = [];
  for (let cd = 1; cd <= L; cd++) { const p = phase(c, cd); if (!run || run.p !== p) bands.push(run = { p, a: cd, b: cd }); else run.b = cd; }
  for (const b of bands) {
    if (b.p === "F" || b.p === "?") continue;
    const x0 = x(b.a) - (b.a > 1 ? iw / (L - 1) / 2 : 0), x1 = x(b.b) + (b.b < L ? iw / (L - 1) / 2 : 0);
    g += `<rect class="ph ph${b.p}" x="${x0}" y="${PT}" width="${Math.max(1, x1 - x0)}" height="${ih}"/>`;
    if (x1 - x0 > 48) g += `<text class="phl" x="${(x0 + x1) / 2}" y="${PT - 5}" text-anchor="middle">${PHASE[b.p]}</text>`;
  }
  for (const v of [1, 2, 3, 4, 5, 6]) g += `<line class="grid" x1="${PL}" x2="${W - PR}" y1="${y(v)}" y2="${y(v)}"/>` +
    (v % 2 || v === 6 ? `<text class="ax" x="${PL - 6}" y="${y(v) + 4}" text-anchor="end">${v}</text>` : "");
  for (let cd = 1; cd <= L; cd += 7) g += `<text class="ax" x="${x(cd)}" y="${H - 6}" text-anchor="middle">${cd === 1 ? "Day 1" : cd}</text>`;
  if (!c.closed && !c.unknown) { const tx = x(c.days); g += `<line class="today" x1="${tx}" x2="${tx}" y1="${PT}" y2="${PT + ih}"/>`; }
  const labels = [];
  for (const s of series) {
    let dpath = "", prev = null;
    for (const [cd, v] of s.pts) { dpath += (prev && cd - prev <= 2 ? "L" : "M") + x(cd).toFixed(1) + " " + y(v).toFixed(1); prev = cd; }
    g += `<path d="${dpath}" fill="none" stroke="${s.color}" stroke-width="${s.w || 2}" stroke-linejoin="round" stroke-linecap="round"/>`;
    if (s.dots) for (const [cd, v] of s.pts) g += `<circle cx="${x(cd)}" cy="${y(v)}" r="3.5" fill="${s.color}" stroke="var(--bg)" stroke-width="2"/>`;
    const last = s.pts.at(-1); if (endLabels && last) labels.push({ y: y(last[1]), x: x(last[0]), t: s.short, c: s.color });
  }
  labels.sort((a, b) => a.y - b.y);
  for (let i = 1; i < labels.length; i++) labels[i].y = Math.max(labels[i].y, labels[i - 1].y + 13);
  for (const l of labels) g += `<text class="dl" x="${W - PR + 6}" y="${Math.min(l.y + 4, H - PB)}">${l.t}</text><line x1="${l.x + 4}" x2="${W - PR + 3}" y1="${l.y}" y2="${l.y}" stroke="${l.c}" stroke-width="1" stroke-dasharray="2 2"/>`;
  charts[id] = { c, recs, series, x, iw, L };
  return `<svg class="chart" viewBox="0 0 ${W + (endLabels ? 64 : 0)} ${H}" data-chart="${id}" role="img" aria-label="${ctx.esc(series.map(s => s.name).join(", "))} by cycle day">${g}<line class="cross" x1="0" x2="0" y1="${PT}" y2="${PT + ih}" visibility="hidden"/></svg><p class="tip" data-tip="${id}">Tap the chart to see a day.</p>`;
}
const legend = items => `<div class="lg">${items.map(([n, c, dash]) => `<span><i style="background:${c}${dash ? ";height:2px" : ""}"></i>${n}</span>`).join("")}</div>`;
const COLORS = ["var(--s1)", "var(--s2)", "var(--s3)", "var(--s4)"];
function scoreSeries(recs, name, color, w) { return { name, short: name, color, w, dots: true, pts: recs.filter(x => x.s != null).map(x => [x.cd, x.s]) }; }
function coreSeries(recsList) {
  return CORE.map(([name, short], i) => {
    const by = {};
    for (const recs of recsList) for (const x of recs) if (x.core[i] != null) (by[x.cd] ||= []).push(x.core[i]);
    return { name, short, color: COLORS[i], pts: Object.keys(by).map(Number).sort((a, b) => a - b).map(cd => [cd, mean(by[cd])]) };
  });
}
function tipText(id, cd) {
  const ch = charts[id]; if (!ch) return "";
  const r = ch.recs.find(x => x.cd === cd);
  const vals = ch.series.map(s => { const p = s.pts.find(p => p[0] === cd); return p ? `${s.name} ${f1(p[1])}` : null; }).filter(Boolean);
  const date = r ? ctx.parse(r.d).toLocaleDateString(undefined, { day: "numeric", month: "short" }) + " · " : "";
  return `<b>Day ${cd}</b> · ${date}${PHASE[phase(ch.c, cd)]}${vals.length ? " · " + vals.join(" · ") : " · not rated"}`;
}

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
  let h = `<div class="cyhead"><div><h2>Cycle report</h2><p class="hint">${esc(range)}</p></div>
    <div class="cynav"><button type="button" class="nav" data-cy="older" ${offset >= maxOff ? "disabled" : ""} aria-label="Older cycles">‹</button>
    <button type="button" class="nav" data-cy="newer" ${offset === 0 ? "disabled" : ""} aria-label="Newer cycles">›</button>
    <button type="button" class="printbtn" data-cy="print">Print / PDF</button></div></div>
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
  const phaseKey = `<div class="lg phk"><span><i class="swM"></i>Menstrual</span><span><i class="swO"></i>Ovulation</span><span><i class="swL"></i>Luteal</span><span>Unshaded: follicular</span></div>`;
  if (opts.layout === "overlay") {
    const ref = win.find(w => w.c.closed && !w.c.partial) || win[0];
    const sc = win.map((w, i) => scoreSeries(w.recs, w.title, COLORS[i], i ? 1.5 : 2.5));
    h += `<section class="rcard"><h3>DRSP score by cycle day</h3><p class="hint">Each line is one cycle, lined up from day 1 of the period. Phases shown for the ${esc(ref.title[0].toLowerCase() + ref.title.slice(1))}.</p>
      ${legend(sc.map(s => [s.name, s.color]))}${chart("ov", ref.c, ref.recs, sc)}${phaseKey}</section>
      <section class="rcard"><h3>Core PMDD symptoms</h3><p class="hint">DSM-5 core symptom groups, averaged across these cycles by cycle day.</p>
      ${legend(CORE.map((g, i) => [g[0], COLORS[i]]))}${chart("ovc", ref.c, ref.recs, coreSeries(win.map(w => w.recs)))}</section>`;
  } else {
    for (const w of win) {
      h += `<section class="rcard"><h3>${esc(w.title)}</h3><p class="hint">${esc(w.sub)}</p>
        <p class="ct">Overall DRSP score</p>${chart("s" + w.idx, w.c, w.recs, [scoreSeries(w.recs, "Score", "var(--berry)", 2.5)], { H: 150 })}
        <p class="ct">Core PMDD symptoms</p>${legend(CORE.map((g, i) => [g[0], COLORS[i]]))}
        ${chart("c" + w.idx, w.c, w.recs, coreSeries([w.recs]), { H: 150 })}${phaseKey}</section>`;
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
        <td><span class="pc p${x.ph === "?" ? "U" : x.ph}">${x.ph === "?" ? "–" : PHASE[x.ph]}</span></td><td>${x.s != null ? f1(x.s) : "–"}</td>
        <td>${sym.join(", ")}${flow}${tg}${e?.sh ? '<span class="tag sh">self-harm thoughts</span>' : ""}${note}</td></tr>`;
    }
    h += `</tbody></table></details>`;
  }
  h += `</section>`;
  el.innerHTML = h;
}
function click(ev, el, rerender) {
  const b = ev.target.closest("[data-cy]");
  if (b) {
    if (b.dataset.cy === "older") { offset++; rerender(); }
    else if (b.dataset.cy === "newer") { offset = Math.max(0, offset - 1); rerender(); }
    else if (b.dataset.cy === "print") { el.querySelectorAll("details").forEach(d => { d.open = true; }); window.print(); }
    return true;
  }
  const svg = ev.target.closest("svg[data-chart]");
  if (svg) {
    const id = svg.dataset.chart, ch = charts[id], rect = svg.getBoundingClientRect();
    const vbW = svg.viewBox.baseVal.width, px = (ev.clientX - rect.left) / rect.width * vbW;
    const cd = Math.max(1, Math.min(ch.L, Math.round((px - PL) / ch.iw * (ch.L - 1)) + 1));
    const cross = svg.querySelector(".cross"); cross.setAttribute("x1", ch.x(cd)); cross.setAttribute("x2", ch.x(cd)); cross.setAttribute("visibility", "visible");
    el.querySelector(`[data-tip="${id}"]`).innerHTML = tipText(id, cd);
    return true;
  }
  return false;
}
window.addEventListener("beforeprint", () => document.querySelectorAll("#cyc details").forEach(d => { d.open = true; }));
return { render, click, setOptions: o => Object.assign(opts, o) };
})();
