// Kıvılcım – "İlk Alarmdan Önce" (orman yangını işçileri) paneli.
// Köylü listesinden (subscribers) TAMAMEN ayrıdır: kendi tabloları, kendi şifresi (EKIP_PASSWORD), kendi mesajı vardır.
// Otomatik SMS yoktur; gönderim yalnızca panelden elle yapılır. Sağlık ya da duygu bilgisi TUTULMAZ.
import { LOCATIONS, LEVELS, smsStatus, normalizePhone, sendSms, json } from "./kivilcim.js";
import { WHEN_TR, toAscii, SMS_LIMIT, TURKISH_SMS } from "./mesajlar.js";

export const WEEKLY_LIMIT = 2; // bir kişiye 7 günde en fazla 2 mesaj (kaygıyı artırmamak için)
const EKIP_LINK = "kivilcimuyari.org/ekip"; // işçinin beceri sayfası
const MAX_MEMBERS = 30;
const WEEK = 7 * 86400000;

export function ekipMessage(loc) {
  if (loc.peak !== "red" && loc.peak !== "yellow") return null;
  const when = WHEN_TR[(loc.window && loc.window.when) || "today"];
  const action = loc.peak === "red"
    ? "Ekip arkadaşınla konuş, molanı planla, güvenli yerini hatırla."
    : "Molanı planla, ekip arkadaşına nasıl olduğunu sor.";
  const text = `KIVILCIM EKIP: ${loc.yerde || loc.name} ${when} yangın riski ${loc.peak === "red" ? "KIRMIZI" : "SARI"}. ${action} ${EKIP_LINK}`;
  return TURKISH_SMS ? text : toAscii(text);
}

// Aynı mesajın İngilizcesi: SMS olarak GİTMEZ, yalnızca panelde ve jüri ekranında gösterilir.
export function ekipMessageEn(loc) {
  if (loc.peak !== "red" && loc.peak !== "yellow") return null;
  const when = { today: "today", tonight: "tonight", tomorrow: "tomorrow" }[(loc.window && loc.window.when) || "today"];
  const action = loc.peak === "red"
    ? "Talk to your teammate, plan your break, remember your safe place."
    : "Plan your break, ask your teammate how they are.";
  return `KIVILCIM TEAM: Fire risk in ${loc.name.replace(" merkez", "")} is ${loc.peak === "red" ? "RED" : "YELLOW"} ${when}. ${action} ${EKIP_LINK}`;
}

// Jüri ekranı için örnek mesajlar (kişisel veri yok, SMS göndermez)
export function apiEkipOrnek() {
  const base = LOCATIONS.find((l) => l.id === "seydikemer");
  const make = (peak) => { const loc = { ...base, peak }; return { tr: ekipMessage(loc), en: ekipMessageEn(loc) }; };
  return json({ red: make("red"), yellow: make("yellow") });
}

const ensureTables = (env) => env.DB.batch([
  env.DB.prepare("CREATE TABLE IF NOT EXISTS ekip_members (phone TEXT PRIMARY KEY, village TEXT NOT NULL, team TEXT NOT NULL, consent_at TEXT NOT NULL)"),
  env.DB.prepare("CREATE TABLE IF NOT EXISTS ekip_log (phone TEXT NOT NULL, sent_at INTEGER NOT NULL)"),
]);

async function loadMembers(env) {
  const { results } = await env.DB.prepare(
    `SELECT m.phone, m.village, m.team, m.consent_at AS at,
       (SELECT COUNT(*) FROM ekip_log l WHERE l.phone = m.phone AND l.sent_at > ?1) AS week
     FROM ekip_members m ORDER BY m.team, m.consent_at`
  ).bind(Date.now() - WEEK).all();
  return results;
}

const show = (p) => `0${p.slice(2, 5)} *** ** ${p.slice(-2)}`;

function plan(data, members) {
  return data.locations.map((loc) => {
    const all = members.filter((m) => m.village === loc.id);
    const ok = all.filter((m) => m.week < WEEKLY_LIMIT);
    const text = ekipMessage(loc);
    return { id: loc.id, village: loc.name, level: loc.peak, text, textEn: ekipMessageEn(loc), length: text ? text.length : 0, recipients: ok.length, limited: all.length - ok.length, numbers: ok.map((m) => m.phone) };
  });
}

// getData: index.js'teki hava verisi/senaryo okuyucusu
export async function apiEkipAdmin(req, env, getData) {
  const expected = env.EKIP_PASSWORD;
  if (!expected) return json({ error: "Cloudflare'da EKIP_PASSWORD tanımlanmamış." }, 500);
  let body = {};
  try { body = await req.json(); } catch {}
  if (body.password !== expected) return json({ error: "Şifre yanlış." }, 401);

  try {
    await ensureTables(env);
    switch (body.action) {
      case "status": {
        const members = await loadMembers(env);
        return json({
          members: members.map((m) => ({ id: m.phone.slice(-4) + m.at, phone: show(m.phone), village: m.village, team: m.team, week: m.week })),
          smsReady: smsStatus(env).ready, weeklyLimit: WEEKLY_LIMIT, smsLimit: SMS_LIMIT,
          locations: LOCATIONS.map((l) => ({ id: l.id, name: l.name })),
        });
      }
      case "add": {
        const phone = normalizePhone(body.phone);
        if (!phone) throw new Error("Geçerli bir cep telefonu numarası yazın (05xx xxx xx xx).");
        if (!LOCATIONS.some((l) => l.id === body.village)) throw new Error("Bölge seçin.");
        const team = String(body.team || "").replace(/\s+/g, " ").trim();
        if (!team || team.length > 40) throw new Error("Ekip adını yazın (en fazla 40 karakter).");
        if (body.consent !== true) throw new Error("Kişinin açık onayı olmadan numara eklenemez.");
        const { n } = await env.DB.prepare("SELECT COUNT(*) AS n FROM ekip_members WHERE phone <> ?1").bind(phone).first();
        if (n >= MAX_MEMBERS) throw new Error(`Demo listesi en fazla ${MAX_MEMBERS} kişi olabilir.`);
        await env.DB.prepare("INSERT OR REPLACE INTO ekip_members (phone, village, team, consent_at) VALUES (?1, ?2, ?3, ?4)")
          .bind(phone, body.village, team, new Date().toISOString()).run();
        return json({ ok: true });
      }
      case "remove": {
        const m = (await loadMembers(env)).find((x) => x.phone.slice(-4) + x.at === body.id);
        if (!m) throw new Error("Kayıt bulunamadı.");
        await env.DB.batch([
          env.DB.prepare("DELETE FROM ekip_members WHERE phone = ?1").bind(m.phone),
          env.DB.prepare("DELETE FROM ekip_log WHERE phone = ?1").bind(m.phone),
        ]);
        return json({ ok: true });
      }
      case "clear": {
        await env.DB.batch([env.DB.prepare("DELETE FROM ekip_members"), env.DB.prepare("DELETE FROM ekip_log")]);
        return json({ ok: true });
      }
      case "preview": {
        const data = await getData(body);
        return json({ source: data.source, results: plan(data, await loadMembers(env)).map(({ numbers, ...r }) => r) });
      }
      case "sendTest": {
        const phone = normalizePhone(body.testPhone);
        if (!phone) throw new Error("Test için geçerli bir numara yazın (05xx xxx xx xx).");
        const data = await getData(body);
        const loc = data.locations.find((l) => l.id === body.village) || [...data.locations].sort((a, b) => LEVELS[b.peak].rank - LEVELS[a.peak].rank)[0];
        const text = ekipMessage(loc);
        if (!text) throw new Error(`${loc.name} için risk Yeşil; mesaj gönderilmez.`);
        return json({ ok: true, village: loc.name, ...(await sendSms(env, [phone], text)) });
      }
      case "send": {
        const data = await getData(body);
        const results = [];
        for (const { numbers, ...r } of plan(data, await loadMembers(env))) {
          if (!r.text || !numbers.length) continue;
          try {
            const s = await sendSms(env, numbers, r.text);
            if (!s.dryRun) await env.DB.batch(numbers.map((p) => env.DB.prepare("INSERT INTO ekip_log (phone, sent_at) VALUES (?1, ?2)").bind(p, Date.now())));
            results.push({ village: r.village, count: s.count, dryRun: s.dryRun });
          } catch (e) { results.push({ village: r.village, error: e.message }); }
        }
        await env.DB.prepare("DELETE FROM ekip_log WHERE sent_at < ?1").bind(Date.now() - 2 * WEEK).run();
        return json({ results });
      }
      default: return json({ error: "Bilinmeyen işlem." }, 400);
    }
  } catch (err) { return json({ error: err.message }, 400); }
}
