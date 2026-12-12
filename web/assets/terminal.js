if (new URLSearchParams(location.search).get("view") === "chart-preview") {
  await import("./chart-preview.js");
} else if (!document.body.dataset.mint) {
  await import("./beat-market.js?v=feedtitle1");
} else {
  await import("./market.js?v=preview1");
}
