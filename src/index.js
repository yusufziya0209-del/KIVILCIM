// Kıvılcım – Cloudflare Worker
// Sayfalar (public/ klasörü) Cloudflare tarafından doğrudan sunulur; bu dosya /api/... adreslerini
// ve saatlik otomatik kontrolü yönetir. Veriler D1 veritabanında saklanır (bağlantı adı: DB).
import {
  LOCATIONS, MOVED_LOCATIONS, LEVELS, RULES, smsStatus, getForecast, getHistory, getScenario, scanHistory, istanbulHour, normalizePhone, sendSms, json,
} from "./kivilcim.js";
import { alertMessage } from "./mesajlar.js";
import { buildVcard } from "./vcard.js";
import { apiEkipAdmin, apiEkipOrnek } from "./ekip.js";

const CONSENT_VERSION = "v1";
const DEMO_MINUTES = 120; // demo modu 2 saat sonra kendiliğinden kapanır
const SEND_FROM_HOUR = 7; // otomatik SMS sadece 07:00–20:00 arası
const SEND_UNTIL_HOUR = 20;

// ---------------------------------------------------------------------------
// Kayıtlar (D1 veritabanı – değişiklikler anında görünür)
// ---------------------------------------------------------------------------
async function loadSubscribers(env) {
  await migrateFromKV(env);
  await moveRemovedVillages(env);
  const { results } = await env.DB.prepare(
    "SELECT phone, village, consent_at AS consentAt, consent_version AS consentVersion FROM subscribers"
  ).all();
  return results;
}

// Listeden çıkarılan bir noktaya kayıtlı olanları yeni noktaya taşır (ör. Kınık → Eşen Ovası).
// Kimse uyarı listesinden düşmesin diye her okumada çalışır; taşınacak kimse yoksa hiçbir şey değişmez.
async function moveRemovedVillages(env) {
  const stmts = Object.entries(MOVED_LOCATIONS).map(([from, to]) =>
    env.DB.prepare("UPDATE subscribers SET village = ?1 WHERE village = ?2").bind(to, from));
  if (stmts.length) await env.DB.batch(stmts);
}

// Eski KV deposundaki kayıtları bir kereye mahsus D1'e aktarır
async function migrateFromKV(env) {
  if (!env.KV) return;
  const done = await env.DB.prepare("SELECT 1 FROM settings WHERE key = 'kv_migrated'").first();
  if (done) return;
  const listAll = async (prefix) => {
    const out = [];
    let cursor;
    do {
      const page = await env.KV.list({ prefix, cursor });
      for (const k of page.keys) {
        const v = await env.KV.get(k.name, { type: "json" });
        if (v) out.push(v);
      }
      cursor = page.list_complete ? undefined : page.cursor;
    } while (cursor);
    return out;
  };
  const stmts = [];
  for (const s of await listAll("sub:")) {
    stmts.push(env.DB.prepare("INSERT OR IGNORE INTO subscribers (phone, village, consent_at, consent_version) VALUES (?1, ?2, ?3, ?4)")
      .bind(s.phone, s.village, s.consentAt, s.consentVersion || "v1"));
  }
  for (const r of await listAll("req:")) {
    stmts.push(env.DB.prepare("INSERT INTO village_requests (name, district, at) VALUES (?1, ?2, ?3)").bind(r.name, r.district || "", r.at));
  }
  stmts.push(env.DB.prepare("INSERT OR REPLACE INTO settings (key, value, expires_at) VALUES ('kv_migrated', '1', 32503680000000)"));
  await env.DB.batch(stmts);
}

// "905321234567" → "0532 *** ** 67" (panelde numaranın tamamı gösterilmez)
function maskPhone(p) {
  const d = String(p).slice(2); // 5321234567
  return `0${d.slice(0, 3)} *** ** ${d.slice(-2)}`;
}

// Demo ayarı D1'de tutulur: KV'nin aksine değişiklik anında her yerde görünür.
async function getDemo(env) {
  const row = await env.DB.prepare("SELECT value, expires_at FROM settings WHERE key = 'demo'").first();
  if (!row || row.expires_at < Date.now()) return null;
  return JSON.parse(row.value);
}

async function setDemo(env, demo) {
  await env.DB.prepare("INSERT OR REPLACE INTO settings (key, value, expires_at) VALUES ('demo', ?1, ?2)")
    .bind(JSON.stringify(demo), Date.parse(demo.until)).run();
}

// Ekip numaraları ("Sadece ekibe gönder" için), settings tablosunda 'team' anahtarıyla
async function getTeam(env) {
  const row = await env.DB.prepare("SELECT value FROM settings WHERE key = 'team'").first();
  return row ? JSON.parse(row.value) : [];
}

async function setTeam(env, numbers) {
  await env.DB.prepare("INSERT OR REPLACE INTO settings (key, value, expires_at) VALUES ('team', ?1, 4102444800000)")
    .bind(JSON.stringify(numbers)).run();
}

// Gateway telefonunun numarası (rehber kartı için)
async function getSenderPhone(env) {
  const row = await env.DB.prepare("SELECT value FROM settings WHERE key = 'senderPhone'").first();
  return row ? JSON.parse(row.value) : null;
}

async function setSenderPhone(env, phone) {
  if (!phone) return env.DB.prepare("DELETE FROM settings WHERE key = 'senderPhone'").run();
  await env.DB.prepare("INSERT OR REPLACE INTO settings (key, value, expires_at) VALUES ('senderPhone', ?1, 4102444800000)")
    .bind(JSON.stringify(phone)).run();
}

async function apiVcard(req, env) {
  const phone = await getSenderPhone(env);
  if (!phone) return new Response("Kişi kartı henüz hazır değil.", { status: 404 });
  return new Response(buildVcard(phone), {
    headers: {
      "Content-Type": "text/vcard; charset=utf-8",
      "Content-Disposition": 'inline; filename="Kivilcim.vcf"',
      "Cache-Control": "no-store",
    },
  });
}

async function clearDemo(env) {
  await env.DB.prepare("DELETE FROM settings WHERE key = 'demo'").run();
}

// ---------------------------------------------------------------------------
// Mesaj gönderimi
// ---------------------------------------------------------------------------
async function sendAlerts(env, riskData, { send = false, onlyLevels = ["red", "yellow"], shouldSend } = {}) {
  const subscribers = await loadSubscribers(env);
  const results = [];
  for (const loc of riskData.locations) {
    const text = alertMessage(loc);
    const numbers = subscribers.filter((s) => s.village === loc.id).map((s) => s.phone);
    const item = { village: loc.name, id: loc.id, level: loc.peak, recipients: numbers.length, text, length: text ? text.length : 0 };
    if (!text || !onlyLevels.includes(loc.peak)) {
      results.push({ ...item, skipped: "Bu seviyede mesaj gönderilmiyor." });
      continue;
    }
    if (shouldSend && !(await shouldSend(loc))) {
      results.push({ ...item, skipped: "Bugün bu köye bu seviyede mesaj zaten gönderildi." });
      continue;
    }
    if (!send) {
      results.push({ ...item, preview: true });
      continue;
    }
    try {
      results.push({ ...item, ...(await sendSms(env, numbers, text)) });
    } catch (err) {
      results.push({ ...item, error: err.message });
    }
  }
  return { totalSubscribers: subscribers.length, results };
}

// ---------------------------------------------------------------------------
// /api/risk
// ---------------------------------------------------------------------------
async function apiRisk(env) {
  const demo = await getDemo(env);
  if (demo) {
    const data = demo.mode === "history" ? await getHistory(demo.date) : getScenario(demo);
    return json({ demo: true, generatedAt: new Date().toISOString(), ...data }, 200, { "Cache-Control": "no-store" });
  }
  const data = await getForecast();
  // Önbellek yok: demo modu açılıp kapanınca site hemen değişsin
  return json({ demo: false, generatedAt: new Date().toISOString(), ...data }, 200, { "Cache-Control": "no-store" });
}

// ---------------------------------------------------------------------------
// /api/signup  /api/unsubscribe
// ---------------------------------------------------------------------------
async function apiSignup(req, env) {
  let body;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Geçersiz istek." }, 400);
  }
  if (body.website) return json({ ok: true }); // bot tuzağı
  const phone = normalizePhone(body.phone);
  if (!phone) return json({ error: "Lütfen geçerli bir cep telefonu numarası girin (05XX XXX XX XX)." }, 400);
  const village = LOCATIONS.find((l) => l.id === body.village);
  if (!village) return json({ error: "Lütfen köyünüzü / mahallenizi seçin." }, 400);
  if (body.consent !== true) return json({ error: "Kayıt için onay kutusunu işaretlemeniz gerekiyor." }, 400);

  await env.DB.prepare(
    "INSERT OR REPLACE INTO subscribers (phone, village, consent_at, consent_version) VALUES (?1, ?2, ?3, ?4)"
  ).bind(phone, village.id, new Date().toISOString(), CONSENT_VERSION).run();
  return json({ ok: true, contact: Boolean(await getSenderPhone(env)), message: `Kaydınız alındı. ${village.name} için riskli günlerde SMS ile haber vereceğiz.` });
}

async function apiUnsubscribe(req, env) {
  let body = {};
  try {
    body = await req.json();
  } catch {}
  const phone = normalizePhone(body.phone);
  if (!phone) return json({ error: "Lütfen geçerli bir cep telefonu numarası girin." }, 400);
  await migrateFromKV(env); // eski depoda kalmış olmasın
  await env.DB.prepare("DELETE FROM subscribers WHERE phone = ?1").bind(phone).run();
  if (env.KV) await env.KV.delete(`sub:${phone}`);
  return json({ ok: true, message: "Numaranız listeden çıkarıldı ve bilgileriniz silindi." });
}

// ---------------------------------------------------------------------------
// /api/village-request  ("Köyüm listede yok")
// Kişisel veri istemez: sadece köy/mahalle ve ilçe adı saklanır.
// ---------------------------------------------------------------------------
async function apiVillageRequest(req, env) {
  let body = {};
  try {
    body = await req.json();
  } catch {}
  if (body.website) return json({ ok: true }); // bot tuzağı
  const clean = (x) => String(x || "").replace(/[<>]/g, "").replace(/\s+/g, " ").trim();
  const name = clean(body.name);
  const district = clean(body.district);
  if (name.length < 2 || name.length > 60) return json({ error: "Lütfen köyünüzün ya da mahallenizin adını yazın." }, 400);
  if (district.length > 60) return json({ error: "İlçe adı çok uzun." }, 400);
  await env.DB.prepare("INSERT INTO village_requests (name, district, at) VALUES (?1, ?2, ?3)")
    .bind(name, district, new Date().toISOString()).run();
  return json({ ok: true, message: `Teşekkürler! "${name}" için isteğinizi aldık. Eklediğimizde listeden seçip kayıt olabilirsiniz.` });
}

async function loadVillageRequests(env) {
  await migrateFromKV(env);
  const { results } = await env.DB.prepare("SELECT name, district, at FROM village_requests ORDER BY at DESC LIMIT 50").all();
  return results; // en yeni 50 istek
}

// ---------------------------------------------------------------------------
// /api/admin  (demo paneli)
// ---------------------------------------------------------------------------
async function getData(body) {
  if (body.mode === "history") {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(body.date || "")) throw new Error("Tarih seçin.");
    return getHistory(body.date);
  }
  if (body.mode === "scenario") {
    for (const k of ["temp", "humidity", "wind"]) {
      if (body[k] === "" || body[k] == null || isNaN(Number(body[k]))) throw new Error("Senaryo için sıcaklık, nem ve rüzgârı girin.");
    }
    return getScenario(body);
  }
  return getForecast();
}

async function apiAdmin(req, env) {
  const expected = env.ADMIN_PASSWORD;
  if (!expected) return json({ error: "Cloudflare'da ADMIN_PASSWORD tanımlanmamış." }, 500);
  let body = {};
  try {
    body = await req.json();
  } catch {}
  if (body.password !== expected) return json({ error: "Şifre yanlış." }, 401);

  try {
    switch (body.action) {
      case "status": {
        const subs = await loadSubscribers(env);
        const byVillage = {};
        for (const s of subs) byVillage[s.village] = (byVillage[s.village] || 0) + 1;
        const list = subs
          .sort((a, b) => (a.consentAt < b.consentAt ? 1 : -1))
          .map((s) => ({ phone: maskPhone(s.phone), village: s.village, at: s.consentAt }));
        return json({
          subscribers: subs.length,
          byVillage,
          list,
          villageRequests: await loadVillageRequests(env),
          demo: await getDemo(env),
          smsReady: smsStatus(env).ready,
          smsProvider: smsStatus(env).provider,
          sender: smsStatus(env).sender,
          rules: RULES,
          team: await getTeam(env),
          senderPhone: await getSenderPhone(env),
          locations: LOCATIONS.map((l) => ({ id: l.id, name: l.name, district: l.district })),
        });
      }
      // "Önce sadece bana gönder": seçili köyün mesajını yalnızca verilen numaraya yollar (tek SMS)
      case "sendTest": {
        const phone = normalizePhone(body.testPhone);
        if (!phone) throw new Error("Test için geçerli bir cep telefonu numarası yazın (05xx xxx xx xx).");
        const data = await getData(body);
        const rank = (l) => LEVELS[l.peak].rank;
        const loc = data.locations.find((l) => l.id === body.village) || [...data.locations].sort((a, b) => rank(b) - rank(a))[0];
        const text = alertMessage(loc);
        if (!text) throw new Error(`${loc.name} için risk Yeşil; Yeşil günde SMS gönderilmez. Sarı/Kırmızı bir senaryo seçin.`);
        const r = await sendSms(env, [phone], text);
        return json({ ok: true, village: loc.name, level: loc.peak, ...r });
      }
      // Rehber kartındaki numara (gateway telefonu). Boş bırakılırsa buton gizlenir.
      case "senderSave": {
        const raw = String(body.phone || "").trim();
        const phone = raw ? normalizePhone(raw) : null;
        if (raw && !phone) throw new Error("Geçerli bir cep telefonu numarası yazın (05xx xxx xx xx).");
        await setSenderPhone(env, phone);
        return json({ ok: true, senderPhone: phone });
      }
      // Ekip listesi: kaydet / gönder
      case "teamSave": {
        const raw = String(body.numbers || "").split(/[\n,;]+/).map((x) => x.trim()).filter(Boolean);
        const bad = raw.filter((x) => !normalizePhone(x));
        if (bad.length) throw new Error(`Geçersiz numara: ${bad.join(", ")} (05xx xxx xx xx biçiminde yazın)`);
        const numbers = [...new Set(raw.map(normalizePhone))];
        if (numbers.length > 30) throw new Error("Ekip listesi en fazla 30 numara olabilir.");
        await setTeam(env, numbers);
        return json({ ok: true, team: numbers });
      }
      case "sendTeam": {
        const team = await getTeam(env);
        if (!team.length) throw new Error("Ekip listesi boş. Önce numaraları yazıp kaydedin.");
        const data = await getData(body);
        const rank = (l) => LEVELS[l.peak].rank;
        const loc = data.locations.find((l) => l.id === body.village) || [...data.locations].sort((a, b) => rank(b) - rank(a))[0];
        const text = alertMessage(loc);
        if (!text) throw new Error(`${loc.name} için risk Yeşil; Yeşil günde SMS gönderilmez. Sarı/Kırmızı bir senaryo seçin.`);
        const r = await sendSms(env, team, text);
        return json({ ok: true, village: loc.name, level: loc.peak, ...r });
      }
      case "preview":
      case "send": {
        const data = await getData(body);
        const out = await sendAlerts(env, data, { send: body.action === "send" });
        return json({
          source: data.source,
          levels: data.locations.map((l) => ({ name: l.name, peak: l.peak, window: l.window, now: l.now })),
          ...out,
        });
      }
      case "demoOn": {
        if (body.mode !== "history" && body.mode !== "scenario") throw new Error("Demo için 'Geçmiş gün' ya da 'Senaryo' seçin.");
        await getData(body); // verinin alınabildiğinden emin ol
        const until = new Date(Date.now() + DEMO_MINUTES * 60000).toISOString();
        const demo = { mode: body.mode, date: body.date, temp: body.temp, humidity: body.humidity, wind: body.wind, until };
        await setDemo(env, demo);
        return json({ ok: true, demo });
      }
      case "scan": {
        const re = /^\d{4}-\d{2}-\d{2}$/;
        if (!re.test(body.start || "") || !re.test(body.end || "")) throw new Error("Başlangıç ve bitiş tarihi seçin.");
        const days = (Date.parse(body.end) - Date.parse(body.start)) / 86400000;
        if (days < 0) throw new Error("Bitiş tarihi başlangıçtan önce olamaz.");
        if (days > 184) throw new Error("En fazla 6 aylık bir aralık seçin.");
        let custom = null;
        if (body.custom) {
          const n = (x) => Number(x);
          const c = body.custom;
          const rules = {
            red: { maxHumidity: n(c.redHum), minWind: n(c.redWind) },
            yellow: { minTemp: n(c.yTemp), maxHumidity: n(c.yHum), minWind: n(c.yWind) },
          };
          const vals = [rules.red.maxHumidity, rules.red.minWind, rules.yellow.minTemp, rules.yellow.maxHumidity, rules.yellow.minWind];
          if (vals.some((v) => isNaN(v))) throw new Error("Eşik değerlerinin hepsi sayı olmalı.");
          custom = { rules, windType: c.windType === "gust" ? "gust" : "mean" };
        }
        return json(await scanHistory(body.start, body.end, custom));
      }
      case "demoOff": {
        await clearDemo(env);
        return json({ ok: true });
      }
      default:
        return json({ error: "Bilinmeyen işlem." }, 400);
    }
  } catch (err) {
    return json({ error: err.message }, 400);
  }
}

// ---------------------------------------------------------------------------
// Saatlik otomatik kontrol (cron)
// ---------------------------------------------------------------------------
async function hourlyCheck(env) {
  const now = istanbulHour();
  const hour = Number(now.slice(11, 13));
  if (hour < SEND_FROM_HOUR || hour > SEND_UNTIL_HOUR) return { skipped: `Saat ${hour}:00 – gece gönderim yok.` };

  const today = now.slice(0, 10);
  const data = await getForecast();
  const out = await sendAlerts(env, data, {
    send: true,
    shouldSend: async (loc) => {
      const row = await env.DB.prepare("SELECT level FROM sent_log WHERE day_village = ?1").bind(`${today}:${loc.id}`).first();
      const prev = row && row.level;
      return !prev || LEVELS[loc.peak].rank > LEVELS[prev].rank;
    },
  });
  for (const r of out.results) {
    if (!r.skipped && !r.error && !r.dryRun && !r.preview && r.recipients > 0) {
      await env.DB.prepare("INSERT OR REPLACE INTO sent_log (day_village, level, expires_at) VALUES (?1, ?2, ?3)")
        .bind(`${today}:${r.id}`, r.level, Date.now() + 3 * 86400000).run();
    }
  }
  // 3 günden eski gönderim kayıtlarını temizle
  await env.DB.prepare("DELETE FROM sent_log WHERE expires_at < ?1").bind(Date.now()).run();
  return out;
}

// ---------------------------------------------------------------------------
// Giriş noktası
// ---------------------------------------------------------------------------
const ROUTES = {
  "/api/risk": { GET: (req, env) => apiRisk(env) },
  "/api/signup": { POST: apiSignup },
  "/api/unsubscribe": { POST: apiUnsubscribe },
  "/api/village-request": { POST: apiVillageRequest },
  "/api/admin": { POST: apiAdmin },
  "/api/ekip-admin": { POST: (req, env) => apiEkipAdmin(req, env, getData) },
  "/api/ekip-ornek": { GET: () => apiEkipOrnek() },
  "/kivilcim.vcf": { GET: apiVcard },
};

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const route = ROUTES[url.pathname];
    if (route) {
      const handler = route[req.method];
      if (!handler) return json({ error: "Bu yöntem desteklenmiyor." }, 405);
      try {
        return await handler(req, env);
      } catch (err) {
        return json({ error: err.message }, 502);
      }
    }
    return env.ASSETS.fetch(req); // HTML sayfaları
  },

  async scheduled(event, env, ctx) {
    ctx.waitUntil(hourlyCheck(env).then((r) => console.log(JSON.stringify(r))));
  },
};
