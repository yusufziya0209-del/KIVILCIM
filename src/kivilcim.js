// Kıvılcım – ortak kod: köyler, risk kuralları, hava verisi, SMS gönderimi.
// Eşik değerlerini veya köyleri değiştirmek için sadece bu dosyanın en üstünü düzenlemek yeter.

// ---------------------------------------------------------------------------
// 1) KÖYLER / NOKTALAR (Seydikemer ve Fethiye'den 8 nokta)
// ---------------------------------------------------------------------------
export const LOCATIONS = [
  // "yerde": mesajlarda kullanılan "-de/-da" hâli (ör. "Bayır'da"); "district": listede gruplamak için.
  // Koordinatlar OpenStreetMap/GeoNames kayıtlarından; rakımlar yaklaşık.
  { id: "seydikemer", district: "Seydikemer", name: "Seydikemer merkez", yerde: "Seydikemer'de", lat: 36.65, lon: 29.35 },
  { id: "bayir", district: "Seydikemer", name: "Bayır", yerde: "Bayır'da", lat: 36.731, lon: 29.462 },          // ~970 m, ormanla çevrili; 29 Tem 2026 yangını burada başladı
  { id: "yaylaceylan", district: "Seydikemer", name: "Yayla Ceylan", yerde: "Yayla Ceylan'da", lat: 36.786, lon: 29.602 }, // ~1180 m, yüksek yayla
  { id: "esen", district: "Seydikemer", name: "Eşen Ovası", yerde: "Eşen Ovası'nda", lat: 36.455, lon: 29.282 }, // Eşen köyü (~120 m); Kınık da bu noktadan temsil edilir
  { id: "fethiye", district: "Fethiye", name: "Fethiye merkez", yerde: "Fethiye'de", lat: 36.62, lon: 29.12 },
  { id: "gocek", district: "Fethiye", name: "Göcek", yerde: "Göcek'te", lat: 36.753, lon: 28.946 },            // kıyı; 2019 ve 2026 yangınları
  { id: "yesiluzumlu", district: "Fethiye", name: "Yeşilüzümlü", yerde: "Yeşilüzümlü'de", lat: 36.734, lon: 29.233 }, // ~500 m; Kaş'taki Üzümlü DEĞİL
  { id: "oludeniz", district: "Fethiye", name: "Ölüdeniz", yerde: "Ölüdeniz'de", lat: 36.571, lon: 29.143 },   // turizm bölgesi, Babadağ etekleri
];

// Kaldırılan noktalar: eski aboneleri hangi yeni noktaya taşıyacağımız
export const MOVED_LOCATIONS = { kinik: "esen" };

// ---------------------------------------------------------------------------
// 2) RİSK KURALLARI  (Aralık 2026 kalibrasyonu: "C + %10 güvenlik payı")
//    Rüzgâr olarak saatlik RÜZGÂR HAMLESİ (gust) kullanılır: yangını yayan ani hamlelerdir.
//    Kırmızı: nem < %22 VE hamle > 40 km/s
//    Sarı:    sıcaklık > 29 °C VE nem < %33 VE hamle > 36 km/s
//    Diğer her durum: Yeşil
//    Nasıl seçildi: 2026 yangın sezonu (Haziran–Eylül, 8 nokta) bir gün önceki tahminle test edildi.
//    Bayır (29 Tem) ve Yeşilüzümlü yangın günlerinin ikisinde de uyarı verdi; gerçekte riskli olan
//    günlerin ~%66'sını yakaladı, sezonun ~%25'inde uyarı gitti. %10 pay, tahmin hatası yüzünden
//    riskli günü kaçırmamak için eşiklerin biraz altında uyarmamızı sağlar.
//    Önerideki ilk kural (nem<20, rüzgâr>30, 30-30-30) sadece karşılaştırma için ORIGINAL_RULES'ta duruyor.
// ---------------------------------------------------------------------------
export const RULES = {
  windType: "gust",
  red: { maxHumidity: 22, minWind: 40 },
  yellow: { minTemp: 29, maxHumidity: 33, minWind: 36 },
};

export const ORIGINAL_RULES = {
  windType: "mean",
  red: { maxHumidity: 20, minWind: 30 },
  yellow: { minTemp: 30, maxHumidity: 30, minWind: 30 },
};

export const LEVELS = {
  green: { rank: 0, label: "Yeşil", name: "Normal" },
  yellow: { rank: 1, label: "Sarı", name: "Yüksek" },
  red: { rank: 2, label: "Kırmızı", name: "Kritik" },
};

// wind: kuralda kullanılan rüzgâr (RULES.windType'a göre hamle)
export function riskLevel(temp, humidity, wind) {
  return riskLevelWith(RULES, temp, humidity, wind);
}

export function riskLevelWith(rules, temp, humidity, wind) {
  if (temp == null || humidity == null || wind == null) return "green";
  if (humidity < rules.red.maxHumidity && wind > rules.red.minWind) return "red";
  if (temp > rules.yellow.minTemp && humidity < rules.yellow.maxHumidity && wind > rules.yellow.minWind) return "yellow";
  return "green";
}

// Bir saatlik veri için kuralın kullandığı rüzgâr değeri
const ruleWind = (rules, h) => (rules.windType === "gust" ? (h.gust ?? h.wind) : h.wind);
const hourLevel = (h) => riskLevel(h.temp, h.humidity, ruleWind(RULES, h));

// ---------------------------------------------------------------------------
// 3) HAVA VERİSİ (Open-Meteo, ücretsiz, anahtar gerekmez)
// ---------------------------------------------------------------------------
const VARS = "temperature_2m,relative_humidity_2m,wind_speed_10m,wind_gusts_10m";
const TZ = "Europe%2FIstanbul";

function coords() {
  return {
    lat: LOCATIONS.map((l) => l.lat).join(","),
    lon: LOCATIONS.map((l) => l.lon).join(","),
  };
}

async function fetchJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Hava verisi alınamadı (Open-Meteo ${res.status})`);
  return res.json();
}

// İstanbul saatine göre "2026-11-27T15:00" biçiminde şimdiki saat
export function istanbulHour(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Istanbul",
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23",
  }).formatToParts(date);
  const get = (t) => parts.find((p) => p.type === t).value;
  return `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:00`;
}

// Riskin ne zaman olduğu (mesajda "bugün / bu gece / yarın" demek için).
// today: "2026-07-29" (o anki tarih). Gece = 21:00–05:59.
export function whenOf(time, today) {
  const date = time.slice(0, 10), hour = Number(time.slice(11, 13));
  const tomorrow = new Date(Date.parse(today + "T12:00:00Z") + 86400000).toISOString().slice(0, 10);
  if (date === today) return hour >= 21 ? "tonight" : "today";
  if (date === tomorrow && hour < 6) return "tonight";
  return "tomorrow";
}

// Bir noktanın 24 saatlik verisinden özet çıkarır
function summarize(loc, hours, today) {
  let peak = "green";
  for (const h of hours) if (LEVELS[h.level].rank > LEVELS[peak].rank) peak = h.level;

  // En yüksek riskin ilk kesintisiz zaman aralığı (örn. 12:00–18:00)
  let window = null;
  if (peak !== "green") {
    const start = hours.findIndex((h) => h.level === peak);
    let end = start;
    while (end + 1 < hours.length && hours[end + 1].level === peak) end++;
    window = {
      from: hours[start].time.slice(11, 16),
      to: nextHour(hours[end].time),
      when: whenOf(hours[start].time, today || hours[0].time.slice(0, 10)),
    };
  }

  // Riskin tekrar Yeşil'e döndüğü ilk saat
  let safeFrom = null;
  if (peak !== "green") {
    const lastRisky = hours.map((h) => h.level !== "green").lastIndexOf(true);
    const firstRisky = hours.findIndex((h) => h.level !== "green");
    const after = hours.findIndex((h, i) => i > firstRisky && h.level === "green");
    if (after !== -1 && after <= lastRisky + 1) safeFrom = hours[after].time;
  }

  return { ...loc, now: hours[0], peak, window, safeFrom, hours };
}

function nextHour(time) {
  const h = (Number(time.slice(11, 13)) + 1) % 24;
  return `${String(h).padStart(2, "0")}:00`;
}

function buildHours(hourly, start, count = 24) {
  const out = [];
  for (let i = start; i < Math.min(start + count, hourly.time.length); i++) {
    const temp = round(hourly.temperature_2m[i]);
    const humidity = round(hourly.relative_humidity_2m[i]);
    const wind = round(hourly.wind_speed_10m[i]);
    const gust = hourly.wind_gusts_10m ? round(hourly.wind_gusts_10m[i]) : null;
    const h = { time: hourly.time[i], temp, humidity, wind, gust };
    out.push({ ...h, level: hourLevel(h) });
  }
  return out;
}

const round = (x) => (x == null ? null : Math.round(x * 10) / 10);
const asArray = (d) => (Array.isArray(d) ? d : [d]);

// Canlı tahmin: şimdiden itibaren 24 saat
export async function getForecast() {
  const { lat, lon } = coords();
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&hourly=${VARS}&wind_speed_unit=kmh&timezone=${TZ}&forecast_days=3`;
  const data = asArray(await fetchJson(url));
  const now = istanbulHour();
  return {
    source: "Open-Meteo tahmini",
    locations: LOCATIONS.map((loc, i) => {
      const hourly = data[i].hourly;
      let start = hourly.time.findIndex((t) => t >= now);
      if (start < 0) start = 0;
      return summarize(loc, buildHours(hourly, start), now.slice(0, 10));
    }),
  };
}

// Geçmiş bir gün (demo için): o günün 00:00–23:00 saatleri
export async function getHistory(date) {
  const { lat, lon } = coords();
  const url = `https://archive-api.open-meteo.com/v1/archive?latitude=${lat}&longitude=${lon}&start_date=${date}&end_date=${date}&hourly=${VARS}&wind_speed_unit=kmh&timezone=${TZ}`;
  const data = asArray(await fetchJson(url));
  return {
    source: `Open-Meteo arşivi (${date})`,
    locations: LOCATIONS.map((loc, i) => {
      const s = summarize(loc, buildHours(data[i].hourly, 0), date);
      // Geçmiş günde "şu an" yerine o günün en riskli saatini göster
      return { ...s, now: s.hours.find((h) => h.level === s.peak) || s.hours[12] || s.now };
    }),
  };
}

// Geçmiş veri taraması: bir tarih aralığındaki her gün için her noktanın en yüksek riskini bulur
// Not: "peak" = canlı kurallar, "peakGust" = önerideki ilk kurallar (alan adı geriye uyumluluk için kaldı)
export async function scanHistory(start, end, custom = null) {
  const { lat, lon } = coords();
  const url = `https://archive-api.open-meteo.com/v1/archive?latitude=${lat}&longitude=${lon}&start_date=${start}&end_date=${end}&hourly=${VARS}&wind_speed_unit=kmh&timezone=${TZ}`;
  const data = asArray(await fetchJson(url));
  const days = {}; // "2021-07-29" -> { seydikemer: {...}, ... }
  const extremes = {}; // dönemin en uç değerleri (köy bazında)
  LOCATIONS.forEach((loc, i) => {
    const h = data[i].hourly;
    const ex = (extremes[loc.id] = { maxTemp: -99, minHum: 999, maxWind: 0, maxGust: 0, hoursHum20: 0, hoursHum30: 0, hoursWind30: 0 });
    for (let k = 0; k < h.time.length; k++) {
      const t = h.temperature_2m[k], rh = h.relative_humidity_2m[k], w = h.wind_speed_10m[k];
      const g = h.wind_gusts_10m ? h.wind_gusts_10m[k] : null;
      if (t == null || rh == null || w == null) continue;
      const date = h.time[k].slice(0, 10);
      const hr = { temp: t, humidity: rh, wind: w, gust: g };
      const level = hourLevel(hr); // canlı sistemin kullandığı kurallar
      const levelGust = riskLevelWith(ORIGINAL_RULES, t, rh, w); // önerideki ilk kurallar (karşılaştırma için)
      const cw = custom && custom.windType === "gust" ? (g ?? w) : w;
      const levelCustom = custom && cw != null ? riskLevelWith(custom.rules, t, rh, cw) : "green";
      const day = (days[date] ||= {});
      const cur = (day[loc.id] ||= { peak: "green", peakGust: "green", peakCustom: "green", hours: 0, maxTemp: -99, minHum: 999, maxWind: 0, maxGust: 0 });
      if (LEVELS[level].rank > LEVELS[cur.peak].rank) cur.peak = level;
      if (LEVELS[levelGust].rank > LEVELS[cur.peakGust].rank) cur.peakGust = levelGust;
      if (LEVELS[levelCustom].rank > LEVELS[cur.peakCustom].rank) cur.peakCustom = levelCustom;
      if (level !== "green") cur.hours++;
      cur.maxTemp = Math.max(cur.maxTemp, round(t));
      cur.minHum = Math.min(cur.minHum, round(rh));
      cur.maxWind = Math.max(cur.maxWind, round(w));
      if (g != null) cur.maxGust = Math.max(cur.maxGust, round(g));
      ex.maxTemp = Math.max(ex.maxTemp, round(t));
      ex.minHum = Math.min(ex.minHum, round(rh));
      ex.maxWind = Math.max(ex.maxWind, round(w));
      if (g != null) ex.maxGust = Math.max(ex.maxGust, round(g));
      if (rh < 20) ex.hoursHum20++;
      if (rh < 30) ex.hoursHum30++;
      if (w > 30) ex.hoursWind30++;
    }
  });
  const worst = (vals) => vals.reduce((a, b) => (LEVELS[b].rank > LEVELS[a].rank ? b : a), "green");
  const list = Object.keys(days).sort().map((date) => {
    const byLoc = days[date];
    return {
      date,
      peak: worst(Object.values(byLoc).map((v) => v.peak)),
      peakGust: worst(Object.values(byLoc).map((v) => v.peakGust)),
      peakCustom: worst(Object.values(byLoc).map((v) => v.peakCustom)),
      locations: byLoc,
    };
  });
  const count = (key, lv) => list.filter((d) => d[key] === lv).length;
  return {
    start, end, totalDays: list.length,
    red: count("peak", "red"), yellow: count("peak", "yellow"), green: count("peak", "green"),
    gust: { red: count("peakGust", "red"), yellow: count("peakGust", "yellow"), green: count("peakGust", "green") },
    custom: custom ? { ...custom, red: count("peakCustom", "red"), yellow: count("peakCustom", "yellow"), green: count("peakCustom", "green") } : null,
    rules: RULES, originalRules: ORIGINAL_RULES,
    extremes, days: list,
  };
}

// Senaryo (demo için): elle girilen değerler, 12:00–18:00 arası geçerli.
// "wind" = rüzgâr hamlesi (km/s); ortalama rüzgâr bunun yaklaşık %60'ı kabul edilir.
export function getScenario({ temp, humidity, wind }) {
  const t = Number(temp), h = Number(humidity), g = Number(wind);
  const today = istanbulHour().slice(0, 10);
  const calm = { temp: Math.min(t, 24), humidity: Math.max(h, 55), wind: Math.min(g * 0.6, 8), gust: Math.min(g, 15) };
  const locations = LOCATIONS.map((loc) => {
    const hours = [];
    for (let i = 0; i < 24; i++) {
      const hh = (12 + i) % 24;
      const date = 12 + i >= 24 ? new Date(Date.parse(today + "T12:00:00Z") + 86400000).toISOString().slice(0, 10) : today;
      const active = i < 6; // 12:00–17:59
      const v = active ? { temp: t, humidity: h, wind: round(g * 0.6), gust: g } : calm;
      hours.push({ time: `${date}T${String(hh).padStart(2, "0")}:00`, ...v, level: hourLevel(v) });
    }
    return summarize(loc, hours, today);
  });
  return { source: `Senaryo (elle girilen değerler: ${t} °C, %${h} nem, ${g} km/s rüzgâr hamlesi)`, locations };
}

// ---------------------------------------------------------------------------
// 4) TELEFON NUMARASI
// ---------------------------------------------------------------------------
// "0532 123 45 67", "+90 532...", "532..." → "905321234567". Geçersizse null.
export function normalizePhone(input) {
  let d = String(input || "").replace(/\D/g, "");
  if (d.startsWith("90") && d.length === 12) d = d.slice(2);
  if (d.startsWith("0")) d = d.slice(1);
  return /^5\d{9}$/.test(d) ? "90" + d : null;
}

// ---------------------------------------------------------------------------
// 5) SMS GÖNDERİMİ (İleti Merkezi)
//    Cloudflare'da (Settings > Variables and Secrets) şu değerler tanımlanınca gerçek SMS gider:
//    ILETIMERKEZI_KEY, ILETIMERKEZI_HASH, SMS_SENDER (onaylı başlık; yoksa APITEST)
//    Tanımlı değilse "deneme modu": SMS gitmez, sadece ne gideceği gösterilir.
// ---------------------------------------------------------------------------
// SMS'i hangi yoldan gönderiyoruz? wrangler.toml'daki SMS_PROVIDER:
//   "gateway"     → Android telefon (SMS Gateway for Android, bulut modu). Başlık onayı gerekmez;
//                   SMS, telefona takılı hattın numarasıyla gider. Küçük gruplar (demo, pilot) için.
//   "iletimerkezi" → İleti Merkezi (BTK onaylı başlık gerekir; onaysız başlıkta APITEST sabit metin yollar).
export function smsProvider(env) {
  return env.SMS_PROVIDER === "gateway" ? "gateway" : "iletimerkezi";
}

export function smsStatus(env) {
  if (smsProvider(env) === "gateway") {
    return { provider: "gateway", ready: Boolean(env.SMSGATE_USER && env.SMSGATE_PASS), sender: "Android telefon" };
  }
  return { provider: "iletimerkezi", ready: Boolean(env.ILETIMERKEZI_KEY && env.ILETIMERKEZI_HASH), sender: env.SMS_SENDER || "APITEST" };
}

export async function sendSms(env, numbers, text) {
  if (smsProvider(env) === "gateway") return sendViaGateway(env, numbers, text);
  const key = env.ILETIMERKEZI_KEY;
  const hash = env.ILETIMERKEZI_HASH;
  const sender = env.SMS_SENDER || "APITEST";
  if (!numbers.length) return { dryRun: !key, sender, count: 0, text, note: "Kayıtlı numara yok." };
  if (!key || !hash) return { dryRun: true, sender, count: numbers.length, text };

  const body = {
    request: {
      authentication: { key, hash },
      order: { sender, iys: "0", message: { text, receipents: { number: numbers } } },
    },
  };
  const res = await fetch("https://api.iletimerkezi.com/v1/send-sms/json", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  const status = data?.response?.status || {};
  if (String(status.code) !== "200") {
    throw new Error(`SMS gönderilemedi: ${status.code || res.status} ${status.message || ""}`.trim());
  }
  return { dryRun: false, sender, count: numbers.length, orderId: data.response.order?.id, text };
}

// Android telefon üzerinden gönderim (https://docs.sms-gate.app). Kimlik bilgileri Cloudflare'de
// gizli değişken: SMSGATE_USER, SMSGATE_PASS (uygulamanın "Cloud Server" bölümündeki bilgiler).
async function sendViaGateway(env, numbers, text) {
  const sender = "Android telefon";
  const user = env.SMSGATE_USER, pass = env.SMSGATE_PASS;
  if (!numbers.length) return { dryRun: !user, sender, count: 0, text, note: "Kayıtlı numara yok." };
  if (!user || !pass) return { dryRun: true, sender, count: numbers.length, text };

  const auth = "Basic " + btoa(`${user}:${pass}`);
  const ids = [];
  // Operatörü yormamak için 20'şer numaralık parçalar hâlinde
  for (let i = 0; i < numbers.length; i += 20) {
    const chunk = numbers.slice(i, i + 20).map((n) => "+" + String(n).replace(/^\+/, ""));
    const res = await fetch("https://api.sms-gate.app/3rdparty/v1/messages", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: auth },
      body: JSON.stringify({ textMessage: { text }, phoneNumbers: chunk }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const why = res.status === 401 ? "kullanıcı adı ya da şifre hatalı" : data.message || data.error || "";
      throw new Error(`SMS gönderilemedi (Android telefon): ${res.status} ${why}`.trim());
    }
    if (data.id) ids.push(data.id);
  }
  return { dryRun: false, sender, count: numbers.length, orderId: ids.join(","), text };
}

export function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...headers },
  });
}
