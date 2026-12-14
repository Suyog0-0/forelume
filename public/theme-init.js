// Apply the saved or system theme before first paint and promote async font stylesheet without inline handlers.
(function () {
  var theme;
  try {
    theme = localStorage.getItem("forelume-theme");
  } catch (e) {}
  if (theme !== "light" && theme !== "dark") {
    theme = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }
  document.documentElement.setAttribute("data-theme", theme);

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
