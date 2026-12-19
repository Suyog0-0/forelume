// Runs before first paint: sets the saved or system theme, holds the page behind the opening mark, and promotes the
// async font stylesheet without inline handlers. src/boot.ts lifts the mark once there is a drawn view to show.
(function () {
  var root = document.documentElement;
  var theme;
  try {
    theme = localStorage.getItem("forelume-theme");
  } catch (e) {}
  if (theme !== "light" && theme !== "dark") {
    theme = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }
  root.setAttribute("data-theme", theme);
  root.setAttribute("data-boot", "hold");

  // If the app itself never starts, say so instead of leaving the mark turning.
  var fail = function () { if (root.getAttribute("data-boot") === "hold" && !root.hasAttribute("data-app")) root.setAttribute("data-boot", "failed"); };
  window.addEventListener("error", function (e) { if (e.target && e.target.tagName === "SCRIPT") fail(); }, true);
  window.setTimeout(fail, 20000);

  var fontLink = document.getElementById("forelume-fonts");
  if (fontLink) {
    if (fontLink.sheet) {
      fontLink.media = "all";
    } else {
      fontLink.addEventListener("load", function () {
        fontLink.media = "all";
      });
    }
  }
})();
