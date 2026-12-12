if (new URLSearchParams(location.search).get("view") === "chart-preview") {
  await import("./chart-preview.js?v=area1");
} else if (!document.body.dataset.mint) {
  await import("./beat-market.js?v=area1");
} else {
  await import("./market.js?v=area1");
}
