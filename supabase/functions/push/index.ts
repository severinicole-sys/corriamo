// Corriamo – funzione che invia le notifiche push.
// Fa tre cose, scelte dal campo "action":
//   "outing"   → una di voi ha segnato l'uscita: avvisa l'altra
//   "reminder" → promemoria delle 12:00 (lo chiama il pianificatore pg_cron)
//   "test"     → notifica di prova al telefono che la chiede
import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2";

const VAPID_PUBLIC = Deno.env.get("VAPID_PUBLIC_KEY")!;
const VAPID_PRIVATE = Deno.env.get("VAPID_PRIVATE_KEY")!;
const VAPID_SUBJECT = Deno.env.get("VAPID_SUBJECT") ?? "mailto:corriamo@example.com";
const REMINDER_SECRET = Deno.env.get("REMINDER_SECRET") ?? "";

webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC, VAPID_PRIVATE);
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});

const NAMES: Record<string, string> = { nicole: "Nicole", elisa: "Elisa" };
const HEARTS: Record<string, string> = { nicole: "💜", elisa: "💚" };
const PEOPLE = ["nicole", "elisa"];

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info, x-reminder-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...CORS, "Content-Type": "application/json" } });

// Data e ora in Italia (gestisce da sola ora legale e solare)
function rome(now = new Date()) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/Rome", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hour12: false,
    }).formatToParts(now).map((x) => [x.type, x.value]),
  );
  const date = `${p.year}-${p.month}-${p.day}`;
  const doy = Math.floor(Date.UTC(+p.year, +p.month - 1, +p.day) / 86400000);
  return { date, hour: Number(p.hour) % 24, doy };
}

// Messaggi dei promemoria: variano di giorno in giorno
const REMINDER_SOLO = [
  "Ancora in tempo per la tua uscita di oggi 🌿",
  "Una passeggiata ti aspetta, quando ti va 🌸",
  "Che ne dici di due passi oggi? Anche pochi minuti vanno benissimo ☀️",
  "Buongiorno! L'uscita di oggi ti sta aspettando 🍃",
  "Un momento per te: esci a prendere un po' d'aria? 🌼",
  "Oggi c'è ancora tutto il tempo per i tuoi passi 👟",
  "Se ti va, è un bel momento per uscire 🌷",
];
const REMINDER_ALTRA = [
  (n: string) => `${n} è già uscita, tocca a te? 🌿`,
  (n: string) => `${n} ha già fatto la sua uscita: ti va di raggiungerla? ☀️`,
  (n: string) => `${n} è uscita oggi! Quando vuoi, tocca a te 🌸`,
  (n: string) => `${n} ci è già riuscita. E tu, due passi? 👟`,
  (n: string) => `Brava ${n}, è già uscita! Ti va di fare lo stesso? 🍃`,
  (n: string) => `${n} ha aperto la giornata con una passeggiata. Ora tocca a te? 🌼`,
  (n: string) => `${n} è già uscita oggi. Ancora in tempo per te 🌷`,
];

async function sendToSubs(subs: any[], payload: Record<string, unknown>) {
  let sent = 0, removed = 0;
  const errors: string[] = [];
  await Promise.all(subs.map(async (s) => {
    try {
      await webpush.sendNotification(
        { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        JSON.stringify(payload),
        { TTL: 6 * 3600, urgency: "normal" },
      );
      sent++;
    } catch (err: any) {
      if (err?.statusCode === 404 || err?.statusCode === 410) {   // iscrizione scaduta o revocata
        await db.from("push_subs").delete().eq("endpoint", s.endpoint);
        removed++;
      } else {
        console.error("invio fallito", err?.statusCode, err?.body, err?.message);
        errors.push(`${err?.statusCode ?? ""} ${String(err?.body ?? err?.message ?? "").slice(0, 160)}`.trim());
      }
    }
  }));
  return { sent, removed, errors };
}

// Registra l'invio; ritorna false se era già stato fatto oggi (così non ci sono doppioni)
async function claim(family: string, person: string, day: string, kind: string) {
  const { error } = await db.from("notif_log").insert({ family, person, day, kind });
  if (!error) return true;
  if (error.code === "23505") return false;
  throw error;
}

async function handleOuting(family: string, person: string, day: string) {
  const today = rome().date;
  if (day !== today) return { sent: 0, reason: "non è oggi" };
  const { data: o, error: eo } = await db.from("outings").select("person").eq("family", family).eq("person", person).eq("day", today).maybeSingle();
  if (eo) throw eo;
  if (!o) return { sent: 0, reason: "uscita non trovata" };          // annullata: non si manda nulla
  if (!(await claim(family, person, today, "outing"))) return { sent: 0, reason: "già inviata oggi" };
  const { data: subs, error: es } = await db.from("push_subs").select("*").eq("family", family).neq("person", person);
  if (es) throw es;
  const r = await sendToSubs(subs ?? [], {
    title: "Corriamo", body: `${NAMES[person]} è uscita oggi! ${HEARTS[person]}`, tag: `outing-${person}-${today}`, url: "./",
  });
  return { ...r, reason: "ok" };
}

async function handleReminder(force: boolean) {
  const now = rome();
  if (now.hour !== 12 && !force) return { skipped: true, romeHour: now.hour };
  const { data: all } = await db.from("push_subs").select("*");
  const families = [...new Set((all ?? []).map((s) => s.family))];
  let sent = 0, removed = 0, people = 0;
  for (const family of families) {
    const { data: outs } = await db.from("outings").select("person").eq("family", family).eq("day", now.date);
    const out = new Set((outs ?? []).map((o) => o.person));
    for (const person of PEOPLE) {
      if (out.has(person)) continue;                                 // già uscita: niente
      const subs = (all ?? []).filter((s) => s.family === family && s.person === person);
      if (!subs.length) continue;
      if (!(await claim(family, person, now.date, "reminder"))) continue;   // un solo promemoria al giorno
      const other = PEOPLE.find((x) => x !== person)!;
      const i = now.doy + (person === "elisa" ? 3 : 0);
      const body = out.has(other)
        ? REMINDER_ALTRA[i % REMINDER_ALTRA.length](NAMES[other])
        : REMINDER_SOLO[i % REMINDER_SOLO.length];
      const r = await sendToSubs(subs, { title: "Corriamo", body, tag: `reminder-${now.date}`, url: "./" });
      sent += r.sent; removed += r.removed; people++;
    }
  }
  return { sent, removed, people };
}

async function handleTest(family: string, endpoint: string) {
  const { data: s, error } = await db.from("push_subs").select("*").eq("family", family).eq("endpoint", endpoint).maybeSingle();
  if (error) {
    console.error("lettura push_subs", error);
    return json({ error: "lettura del database non riuscita", detail: String(error.message ?? error.code ?? error) }, 500);
  }
  if (!s) return json({ error: "telefono non registrato" }, 410);
  const r = await sendToSubs([s], { title: "Corriamo", body: "Prova riuscita! Le notifiche funzionano 🎉", tag: "test", url: "./" });
  return json(r);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const b = await req.json().catch(() => ({}));
    const hex64 = /^[0-9a-f]{64}$/;
    if (b.action === "reminder") {
      if (!REMINDER_SECRET || req.headers.get("x-reminder-secret") !== REMINDER_SECRET) return json({ error: "non autorizzato" }, 401);
      return json(await handleReminder(b.force === true));
    }
    if (!hex64.test(b.family ?? "")) return json({ error: "codice non valido" }, 400);
    if (b.action === "outing") {
      if (!PEOPLE.includes(b.person) || !/^\d{4}-\d{2}-\d{2}$/.test(b.day ?? "")) return json({ error: "richiesta non valida" }, 400);
      return json(await handleOuting(b.family, b.person, b.day));
    }
    if (b.action === "test") {
      if (typeof b.endpoint !== "string") return json({ error: "richiesta non valida" }, 400);
      return await handleTest(b.family, b.endpoint);
    }
    return json({ error: "azione sconosciuta" }, 400);
  } catch (err) {
    console.error(err);
    return json({ error: "errore interno", detail: String((err as any)?.message ?? err) }, 500);
  }
});
