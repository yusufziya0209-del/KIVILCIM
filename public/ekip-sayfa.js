// Türkçe / İngilizce geçişi. Bilgi toplamaz; ?lang=en ile İngilizce açılır.
(function () {
  const B = [...document.querySelectorAll(".lang button")];
  const set = (l) => {
    document.documentElement.dataset.l = document.documentElement.lang = l;
    B.forEach((b) => b.setAttribute("aria-pressed", b.dataset.set === l));
  };
  B.forEach((b) => (b.onclick = () => set(b.dataset.set)));
  set(new URLSearchParams(location.search).get("lang") === "en" ? "en" : "tr");
})();
