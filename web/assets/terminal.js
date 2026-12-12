if (new URLSearchParams(location.search).get("view") === "chart-preview") {
  await import("./chart-preview.js?v=scale1");
} else if (!document.body.dataset.mint) {
  await import("./beat-market.js?v=scale1");
} else {
  await import("./market.js?v=scale1");
}
