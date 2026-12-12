document.documentElement.classList.add("ready");

document.addEventListener("click", event => {
  const link = event.target.closest("a[href]");
  if (!link || event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  if (link.origin !== location.origin || link.target || link.href === location.href || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  event.preventDefault();
  document.documentElement.classList.add("leaving");
  setTimeout(() => location.assign(link.href), 160);
});
window.addEventListener("pageshow", () => document.documentElement.classList.remove("leaving"));
