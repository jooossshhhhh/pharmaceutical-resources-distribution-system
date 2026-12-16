(function () {
  try {
    var scale = localStorage.getItem("prds_ui_scale");
    var map = { small: "85%", medium: "100%", large: "115%", xlarge: "125%" };
    if (scale && map[scale]) {
      document.documentElement.style.fontSize = map[scale];
      document.documentElement.setAttribute("data-ui-scale", scale);
    }
  } catch {
    // Ignore storage access errors during early boot
  }
})();

