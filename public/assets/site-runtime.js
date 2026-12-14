(function () {
  function track(eventName, props) {
    if (window.umami) window.umami.track(eventName, props);
  }

  function trackWhenReady(eventName, props) {
    if (window.umami) {
      window.umami.track(eventName, props);
      return;
    }

    var attempts = 0;
    var interval = window.setInterval(function () {
      if (window.umami) {
        window.umami.track(eventName, props);
        window.clearInterval(interval);
      } else if (++attempts > 40) {
        window.clearInterval(interval);
      }
    }, 250);
  }

  function analyticsProps(extra) {
    return Object.assign(
      {
        path: location.pathname,
        page_type: document.body.dataset.pageType || "page",
      },
      extra || {}
    );
  }

  window.setTimeout(function () {
    if (document.visibilityState === "visible") {
      trackWhenReady("engaged_session", analyticsProps({ seconds: 10 }));
    }
  }, 10000);

  var scrollTracked = false;
  document.addEventListener(
    "scroll",
    function () {
      if (scrollTracked) return;

      var scrollable = document.documentElement.scrollHeight - window.innerHeight;
      if (scrollable <= 0) return;

      var depth = window.scrollY / scrollable;
      if (depth < 0.5) return;

      scrollTracked = true;
      trackWhenReady("content_scroll", analyticsProps({ depth: 50 }));
    },
    { passive: true }
  );

  document.getElementById("theme-toggle")?.addEventListener("click", function () {
    var isDark = document.documentElement.classList.toggle("dark");
    var to = isDark ? "dark" : "light";
    try {
      localStorage.setItem("theme", to);
    } catch (e) {}
    track("theme_toggle", { to: to });
  });

  document.addEventListener("click", function (e) {
    var t = e.target;
    var a = t && t.closest ? t.closest("a[href]") : null;
    if (!a) return;

    var url;
    try {
      url = new URL(a.href);
    } catch (_) {
      return;
    }

    var host = url.hostname;
    var supportSource = a.getAttribute("data-support-source");
    if (supportSource && (host === "www.patreon.com" || host === "patreon.com")) {
      track("support_click", analyticsProps({ source: supportSource, to: "patreon_shop" }));
      return;
    }

    var to;
    if (host === "www.npmjs.com" || host === "npmjs.com") to = "npm";
    else if (host === "www.github.com" || host === "github.com") to = "github";
    else return;

    var path = url.pathname.replace(/^\/+|\/+$/g, "");
    var pkg = "unknown";
    if (to === "npm") {
      var match = path.match(/^package\/((?:@[^/]+\/)?[^/]+)/);
      if (match) pkg = match[1];
    } else {
      var segments = path.split("/");
      if (segments.length >= 2) pkg = segments[0] + "/" + segments[1];
    }

    if (pkg !== "unknown") track("outbound", { to: to, pkg: pkg });
  });

  if (document.body.dataset.pageType === "not_found") {
    trackWhenReady("not_found", { path: location.pathname });
  }
})();
