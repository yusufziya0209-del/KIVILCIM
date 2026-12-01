// Kıvılcım – SMS ve site metinleri.
//
// Mesajlar Genişletilmiş Paralel Süreç Modeli'ne (EPPM; Witte, 1992) göre yazıldı:
// bir uyarı ancak hem TEHDİDİ (bugün, burada, somut sebep) hem de YAPILACAK TEK BASİT EYLEMİ
// birlikte verirse davranışa dönüşür. Sadece tehdit verilirse insanlar korkup mesajı görmezden gelir;
// sadece yasak söylenirse "bana bir şey olmaz" iyimserlik yanlılığı (Weinstein, 1980) devreye girer.
//
// Her mesajın yapısı:
//   1) Kim gönderiyor:            KIVILCIM
//   2) Yer + zaman + seviye:      "Seydikemer'de bugün 12-18 arası yangın riski KIRMIZI."
//   3) Somut sebep-sonuç:         "Hava çok kuru ve rüzgârlı, kıvılcım hızla yayılır."
//   4) Tek, kolay eylem:          "Anız ve bahçe atığı yakmayı yarına bırakın."
//      (Gece riskinde: "Bugün yakmayın, yaktıysanız ateşi akşamdan önce tam söndürün.")
//
// Teknik notlar:
// - Türkçe karakterler SMS'i 70 karakterde böler; bu yüzden SMS'ler İngilizce harflerle gider (toAscii).
// - Tek SMS'e sığması için 160 karakteri geçmemeli. Demo panelindeki önizleme uzunluğu gösterir.

// Riskin zamanı: "today" (bugün gündüz), "tonight" (bu gece 21:00–06:00), "tomorrow" (yarın).
// Gece riskinde eylem değişir: gece kimse ateşin başında olmaz ve gündüz yakılıp tam sönmeyen
// közler akşam rüzgârıyla yeniden alevlenebilir. Bu yüzden "yarına bırakın" yerine
// "bugün yakmayın, yaktıysanız akşamdan önce söndürün" denir.
export const WHEN_TR = { today: "bugün", tonight: "bu gece", tomorrow: "yarın" };

export function alertMessage(loc) {
  if (loc.peak !== "red" && loc.peak !== "yellow") return null; // Yeşilde mesaj yok (uyarı yorgunluğu)
  const yer = loc.yerde || loc.name;
  // "12:00-18:00" yerine "12-18 arasi" (yer kazanmak için)
  const saat = (t) => String(Number(t.slice(0, 2)));
  const zaman = loc.window ? `${saat(loc.window.from)}-${saat(loc.window.to)} arasi ` : "";
  const when = (loc.window && loc.window.when) || "today";
  const T = {
    red: {
      today: "Hava cok kuru ve ruzgarli, kivilcim hizla yayilir. Aniz ve bahce atigi yakmayi yarina birakin.",
      tonight: "Gece ruzgari kozu alevlendirir. Bugun yakmayin, yaktiysaniz aksamdan once tam sondurun.",
      tomorrow: "Hava cok kuru ve ruzgarli olacak. Aniz ve bahce atigi yakmayi baska bir gune birakin.",
    },
    yellow: {
      today: "Sicak ve kuru havada ates kolay kontrolden cikar. Yakacaksaniz serin, sakin bir sabahi bekleyin.",
      tonight: "Gece ruzgari kozu alevlendirebilir. Yaktiysaniz atesi aksamdan once tamamen sondurun.",
      tomorrow: "Sicak ve kuru havada ates kolay kontrolden cikar. Yakacaksaniz serin, sakin bir sabahi bekleyin.",
    },
  };
  const seviye = loc.peak === "red" ? "KIRMIZI" : "SARI";
  return toAscii(`KIVILCIM: ${yer} ${WHEN_TR[when]} ${zaman}yangin riski ${seviye}. ${T[loc.peak][when]}`);
}

export function toAscii(s) {
  const map = { ç: "c", Ç: "C", ğ: "g", Ğ: "G", ı: "i", İ: "I", ö: "o", Ö: "O", ş: "s", Ş: "S", ü: "u", Ü: "U", â: "a", Â: "A" };
  return s.replace(/[çÇğĞıİöÖşŞüÜâÂ]/g, (c) => map[c]);
}
