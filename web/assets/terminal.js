if (new URLSearchParams(location.search).get("view") === "chart-preview") {
  await import("./chart-preview.js");
} else {
  await import("./market.js?v=preview1");
}
