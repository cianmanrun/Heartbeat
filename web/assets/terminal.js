if (new URLSearchParams(location.search).get("view") === "chart-preview") {
  await import("./chart-preview.js");
} else if (!document.body.dataset.mint) {
  await import("./beat-market.js?v=header-pulse");
} else {
  await import("./market.js?v=preview1");
}
