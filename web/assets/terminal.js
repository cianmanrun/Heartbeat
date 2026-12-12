if (new URLSearchParams(location.search).get("view") === "chart-preview") {
  await import("./chart-preview.js?v=plotpins1");
} else if (!document.body.dataset.mint) {
  await import("./beat-market.js?v=feedlabels");
} else {
  await import("./market.js?v=plotpins1");
}
