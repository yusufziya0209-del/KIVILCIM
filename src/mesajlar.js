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
//   3) Somut sebep-sonuç:         "Hava çok kuru ve rüzgarlı, ateş hızla yayılır."
//   4) Tek, kolay eylem:          "Anız ve atık yakmayı yarına bırakın."
//      (Gece riskinde: "Bugün yakmayın, yaktıysanız ateşi akşamdan önce tam söndürün.")
//
// Teknik notlar:
// - Türkçe karakter ancak İleti Merkezi panelindeki ayar açıksa gider; şimdilik İngilizce harflerle (TURKISH_SMS).
// - Tek SMS'e sığması için 150 karakteri geçmemeli (SMS_LIMIT). Demo panelindeki önizleme uzunluğu gösterir.

// Riskin zamanı: "today" (bugün gündüz), "tonight" (bu gece 21:00–06:00), "tomorrow" (yarın).
// Gece riskinde eylem değişir: gece kimse ateşin başında olmaz ve gündüz yakılıp tam sönmeyen
// közler akşam rüzgârıyla yeniden alevlenebilir. Bu yüzden "yarına bırakın" yerine
// "bugün yakmayın, yaktıysanız akşamdan önce söndürün" denir.
export const WHEN_TR = { today: "bugün", tonight: "bu gece", tomorrow: "yarın" };

// İleti Merkezi her SMS'in sonuna BTK'nın istediği "B186" kodunu ekler; bu yüzden tek SMS sınırı
// İngilizce harflerle 155, Türkçe karakterle 150'dir. Metinler en kötü durumda bile 150'yi geçmeyecek
// şekilde yazıldı (en uzun köy adı "Yayla Ceylan'da" + "10-19 arasi").
export const SMS_LIMIT = 150;

// SMS başlığı onaylanıp İleti Merkezi panelinde "Universal Language Support" açılınca true yapın:
// mesajlar ş, ğ, ı gibi Türkçe harflerle gider. "â" kullanmayın: Türkçe SMS setinde yok.
export const TURKISH_SMS = false;

export function alertMessage(loc) {
  if (loc.peak !== "red" && loc.peak !== "yellow") return null; // Yeşilde mesaj yok (uyarı yorgunluğu)
  const yer = loc.yerde || loc.name;
  // "12:00-18:00" yerine "12-18 arası" (yer kazanmak için)
  const saat = (t) => String(Number(t.slice(0, 2)));
  const zaman = loc.window ? `${saat(loc.window.from)}-${saat(loc.window.to)} arası ` : "";
  const when = (loc.window && loc.window.when) || "today";
  const T = {
    red: {
      today: "Hava çok kuru ve rüzgarlı, ateş hızla yayılır. Anız ve atık yakmayı yarına bırakın.",
      tonight: "Gece rüzgarı közü alevlendirir. Bugün yakmayın, yaktıysanız akşama dek söndürün.",
      tomorrow: "Hava çok kuru ve rüzgarlı olacak. Anız ve atık yakmayı başka güne bırakın.",
    },
    yellow: {
      today: "Sıcak, kuru havada ateş kolay kaçar. Yakacaksanız serin, sakin bir sabahı bekleyin.",
      tonight: "Gece rüzgarı közü alevlendirebilir. Yaktıysanız ateşi akşama dek tam söndürün.",
      tomorrow: "Sıcak, kuru havada ateş kolay kaçar. Yakacaksanız serin, sakin bir sabahı bekleyin.",
    },
  };
  const seviye = loc.peak === "red" ? "KIRMIZI" : "SARI";
  const text = `KIVILCIM: ${yer} ${WHEN_TR[when]} ${zaman}yangın riski ${seviye}. ${T[loc.peak][when]}`;
  return TURKISH_SMS ? text : toAscii(text);
}

export function toAscii(s) {
  const map = { ç: "c", Ç: "C", ğ: "g", Ğ: "G", ı: "i", İ: "I", ö: "o", Ö: "O", ş: "s", Ş: "S", ü: "u", Ü: "U", â: "a", Â: "A" };
  return s.replace(/[çÇğĞıİöÖşŞüÜâÂ]/g, (c) => map[c]);
}
