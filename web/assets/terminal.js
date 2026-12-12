if (new URLSearchParams(location.search).get("view") === "chart-preview") {
  document.getElementById("testMarket").hidden = true;
  await import("./chart-preview.js");
} else {
  await import("./market.js?v=home-market2");
}
