// Fixed purchase bar, on every screen size. It is up whenever no full-size buy
// button is on screen and away when one is, so the page never shows two. While
// it is away it is `inert`, so it cannot be reached by keyboard off screen.
(function () {
  "use strict";

  var bar = document.querySelector("[data-buybar]");
  var anchors = Array.prototype.slice.call(document.querySelectorAll("[data-buybar-anchor]"));
  if (!bar || !anchors.length) return;

  function set(up) {
    bar.classList.toggle("is-in", up);
    bar.toggleAttribute("inert", !up);
  }

  if (!("IntersectionObserver" in window)) return set(true);

  var visible = new Set();
  var observer = new IntersectionObserver(function (entries) {
    entries.forEach(function (entry) {
      if (entry.isIntersecting) visible.add(entry.target); else visible.delete(entry.target);
    });
    set(visible.size === 0);
  });
  anchors.forEach(function (a) { observer.observe(a); });
})();
