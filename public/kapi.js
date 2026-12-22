// Gizli kapı: logodaki kıvılcıma 5 kez hızlıca dokununca panel seçim ekranına (/panel) gider.
// Oradaki iki panel de ayrı şifreli; burası sadece kısa yol. Tek dokunuş normal logo bağlantısı gibi çalışır.
(function () {
  const logo = document.querySelector("a.logo");
  if (!logo) return;
  const spark = logo.querySelector("svg");
  const NEED = 5, WAIT = 450;
  let count = 0, timer = null;
  if (spark) spark.style.transition = "transform .15s ease, filter .15s ease";

  logo.addEventListener("click", (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1) return; // yeni sekmede açma vb. normal kalsın
    e.preventDefault();
    count++;
    clearTimeout(timer);
    if (spark) {
      spark.style.transform = `scale(${1 + count * 0.18}) rotate(${count * 12}deg)`;
      spark.style.filter = `drop-shadow(0 0 ${count * 3}px #F08A4B)`;
    }
    if (count >= NEED) {
      if (spark) { spark.style.transform = "scale(2.6) rotate(90deg)"; spark.style.filter = "drop-shadow(0 0 22px #FFD86B) brightness(1.4)"; }
      setTimeout(() => (location.href = "/panel"), 280);
      return;
    }
    timer = setTimeout(() => {
      const n = count;
      count = 0;
      if (spark) { spark.style.transform = ""; spark.style.filter = ""; }
      if (n < NEED) {
        // Tek dokunuş: logonun normal görevi
        if (location.pathname === "/" || location.pathname === "/index.html") window.scrollTo({ top: 0, behavior: "smooth" });
        else location.href = logo.getAttribute("href") || "/";
      }
    }, WAIT);
  });
})();
