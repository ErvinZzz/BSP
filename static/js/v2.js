/* website_v2: BibTeX copy button; the hero reel plays while on screen, and not at all under reduced motion. */
(() => {
  const button = document.querySelector(".bibtex-copy"), code = document.getElementById("bibtex-code");
  if (button && code) button.addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(code.textContent); button.textContent = "Copied"; }
    catch { const range = document.createRange(); range.selectNodeContents(code); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(range); button.textContent = "Press ⌘C / Ctrl+C"; }
    setTimeout(() => { button.textContent = "Copy"; }, 1800);
  });
  const clips = [...document.querySelectorAll(".reel-clip video")];
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) { clips.forEach(v => { v.pause(); v.removeAttribute("autoplay"); v.controls = true; }); return; }
  if ("IntersectionObserver" in window) {
    const io = new IntersectionObserver(entries => entries.forEach(e => e.isIntersecting ? e.target.play().catch(() => {}) : e.target.pause()), { threshold: 0.15 });
    clips.forEach(v => io.observe(v));
  }
})();
