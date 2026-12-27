// Runs before React so a saved dark mode does not flash light; "mui-mode" is MUI's storage key.
(function () {
  var mode;
  try {
    mode = localStorage.getItem("mui-mode");
  } catch {
    mode = null;
  }
  var dark = mode === "dark" || (mode !== "light" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.setAttribute("data-color-scheme", dark ? "dark" : "light");
})();
