// Heads-up notifications, step 2 of 4 (see README).
// Supabase Edge Function "heads-up", called every 15 minutes by pg_cron.
// For each phone in push_subs it sends the alerts dated today (after 9 AM in
// that phone's time zone) that haven't been sent yet. The app works out the
// alerts itself and stores them in push_subs, so no ratings are read here.
import { withSupabase } from "npm:@supabase/server@1";
import * as webpush from "jsr:@negrel/webpush@0.5.0";

const SEND_HOUR = 9;
const CONTACT = "https://kenaa.github.io/ubi-tracker/";
const vapidKeys = await webpush.importVapidKeys(JSON.parse(Deno.env.get("VAPID_KEYS") ?? "{}"));

type Alert = { id: string; date: string; now?: boolean; title: string; body: string };

function localNow(tz: string) {
  const parts = (zone: string) => Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date()).map((p) => [p.type, p.value]));
  let p;
  try { p = parts(tz || "UTC"); } catch { p = parts("UTC"); }
  return { day: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) };
}

export default {
  fetch: withSupabase({ auth: "secret" }, async (_req, ctx) => {
    const db = ctx.supabaseAdmin;
    const { data: rows, error } = await db.from("push_subs").select("endpoint, sub, alerts, sent, tz");
    if (error) return Response.json({ error: error.message }, { status: 500 });
    let sent = 0, removed = 0, failed = 0;
    for (const row of rows ?? []) {
      const now = localNow(row.tz);
      const done = new Set<string>(row.sent ?? []);
      const due = ((row.alerts ?? []) as Alert[]).filter((a) =>
        a?.id && !done.has(a.id) && a.date === now.day && (a.now || now.hour >= SEND_HOUR));
      if (!due.length) continue;
      let gone = false;
      for (const a of due) {
        try {
          // A fresh server key pair for each message, as RFC 8291 expects.
          const server = await webpush.ApplicationServer.new({ contactInformation: CONTACT, vapidKeys });
          await server.subscribe(row.sub).pushTextMessage(JSON.stringify({ id: a.id, title: a.title, body: a.body }), { ttl: 6 * 3600 });
          done.add(a.id); sent++;
        } catch (e) {
          const status = e instanceof webpush.PushMessageError ? e.response.status : 0;
          if (status === 404 || status === 410) { gone = true; break; } // phone unsubscribed
          failed++; console.error("push failed", status, String(e));
        }
      }
      if (gone) { await db.from("push_subs").delete().eq("endpoint", row.endpoint); removed++; }
      else await db.from("push_subs").update({ sent: [...done].slice(-40) }).eq("endpoint", row.endpoint);
    }
    return Response.json({ sent, removed, failed });
  }),
};
