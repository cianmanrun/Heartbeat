if (new URLSearchParams(location.search).get("view") === "chart-preview") {
  await import("./chart-preview.js?v=events1");
} else if (!document.body.dataset.mint) {
  await import("./beat-market.js?v=events1");
} else {
  await import("./market.js?v=events1");
}
