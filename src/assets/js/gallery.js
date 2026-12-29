// Product media gallery.
//
// The visitor is always in control: nothing advances on a timer or on hover.
// Thumbnails, arrows, arrow keys and a swipe move between slides. The thumbnails
// are a tablist: exactly one is in the tab order and aria-selected tracks the
// visible slide; inactive slides are `inert`.
//
// The YouTube player is created when the visitor asks for it and removed when
// they move on, which also stops playback. Images open full size in a <dialog>.
(function () {
  "use strict";

  function player(link) {
    var frame = document.createElement("iframe");
    frame.src = "https://www.youtube-nocookie.com/embed/" + link.dataset.videoId + "?autoplay=1&rel=0";
    frame.title = link.dataset.videoTitle;
    frame.width = 1920;
    frame.height = 1080;
    frame.referrerPolicy = "strict-origin-when-cross-origin";
    frame.allow = "autoplay; accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture";
    frame.allowFullscreen = true;
    return frame;
  }

  document.querySelectorAll("[data-gallery]").forEach(function (root) {
    var all = function (sel) { return Array.prototype.slice.call(root.querySelectorAll(sel)); };
    var stage = root.querySelector("[data-stage]");
    var slides = all("[data-slide]");
    var thumbs = all("[data-thumb]");
    var prev = root.querySelector("[data-prev]");
    var next = root.querySelector("[data-next]");
    var watch = root.querySelector("[data-watch]");
    var play = root.querySelector("[data-video-id]");
    var videoIndex = slides.findIndex(function (s) { return s.hasAttribute("data-video"); });
    var index = 0;

    function stopVideo() {
      var frame = root.querySelector("iframe");
      if (frame) frame.remove();
      if (play) play.hidden = false;
    }

    function show(to, moveFocus) {
      to = (to + slides.length) % slides.length;
      if (to !== index) stopVideo();
      index = to;

      slides.forEach(function (slide, i) {
        var on = i === index;
        slide.setAttribute("data-active", String(on));
        slide.setAttribute("aria-hidden", String(!on));
        slide.toggleAttribute("inert", !on);
      });

      thumbs.forEach(function (thumb, i) {
        var on = i === index;
        thumb.setAttribute("aria-selected", String(on));
        thumb.tabIndex = on ? 0 : -1;
        if (!on) return;
        if (moveFocus) thumb.focus({ preventScroll: true });
        // Scroll the strip only, never the page.
        var strip = thumb.parentElement;
        strip.scrollLeft = thumb.offsetLeft - (strip.clientWidth - thumb.offsetWidth) / 2;
      });

      if (watch) watch.hidden = index !== 0;
    }

    function playVideo() {
      show(videoIndex, false);
      if (root.querySelector("iframe")) return;
      play.hidden = true;
      var frame = player(play);
      slides[videoIndex].appendChild(frame);
      frame.focus({ preventScroll: true });
    }

    if (play) {
      play.addEventListener("click", function (e) {
        if (e.metaKey || e.ctrlKey || e.shiftKey) return; // open on YouTube
        e.preventDefault();
        playVideo();
      });
    }
    if (watch) {
      watch.hidden = false;
      watch.addEventListener("click", playVideo);
    }

    thumbs.forEach(function (thumb, i) {
      thumb.addEventListener("click", function () {
        if (i === videoIndex) playVideo(); else show(i, false);
      });
      thumb.addEventListener("keydown", function (e) {
        var to =
          e.key === "ArrowRight" || e.key === "ArrowDown" ? index + 1 :
          e.key === "ArrowLeft" || e.key === "ArrowUp" ? index - 1 :
          e.key === "Home" ? 0 :
          e.key === "End" ? slides.length - 1 : null;
        if (to === null) return;
        e.preventDefault();
        show(to, true);
      });
    });

    if (prev) prev.addEventListener("click", function () { show(index - 1, false); });
    if (next) next.addEventListener("click", function () { show(index + 1, false); });

    // Swipe: mostly horizontal, at least 40px. A swipe must not also open the
    // lightbox, so the click that follows it is swallowed.
    var startX = null, startY = 0, swiped = false;
    stage.addEventListener("touchstart", function (e) {
      swiped = false;
      startX = e.touches.length === 1 ? e.touches[0].clientX : null;
      startY = e.touches[0].clientY;
    }, { passive: true });
    stage.addEventListener("touchend", function (e) {
      if (startX === null || slides.length < 2) return;
      var dx = e.changedTouches[0].clientX - startX;
      var dy = e.changedTouches[0].clientY - startY;
      startX = null;
      if (Math.abs(dx) < 40 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
      swiped = true;
      show(index + (dx < 0 ? 1 : -1), false);
    }, { passive: true });

    // Lightbox. Without <dialog> the link simply opens the image.
    if (typeof HTMLDialogElement !== "function") return;
    var box = null;
    all("[data-zoom]").forEach(function (link) {
      link.addEventListener("click", function (e) {
        if (swiped) { swiped = false; e.preventDefault(); return; }
        if (e.metaKey || e.ctrlKey || e.shiftKey) return;
        e.preventDefault();
        if (!box) {
          box = document.createElement("dialog");
          box.className = "zoombox";
          box.innerHTML = '<button type="button" class="zoombox__close" aria-label="Close">&times;</button><img alt="">';
          box.addEventListener("click", function () { box.close(); });
          document.body.appendChild(box);
        }
        var source = link.querySelector("img");
        var img = box.querySelector("img");
        if (!source) return;
        img.src = link.href;
        img.alt = source.alt;
        box.setAttribute("aria-label", "Full-size screenshot");
        box.showModal();
      });
    });
  });
})();
