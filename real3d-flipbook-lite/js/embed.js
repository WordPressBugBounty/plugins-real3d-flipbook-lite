"use strict";
(function () {
  function parseOptions(el) {
    if (!el) return null;
    try {
      var parsed = JSON.parse(el.textContent);
      return parsed && typeof parsed === "object" ? parsed : null;
    } catch (e) {
      return null;
    }
  }

  function startStats() {
    if (!window.r3d || !r3d.ajax_url || !navigator.sendBeacon) return;

    var queue = [];
    var ids = {};
    var idCount = 0;
    var seen = {};
    var counters = {
      flipbook_pdf_download: "download",
      flipbook_print: "print",
      flipbook_share: "share",
      flipbook_page_video_play: "video",
      flipbook_audio_play: "audio",
    };

    function flush() {
      if (!queue.length) return;
      var body = new URLSearchParams();
      body.append("action", "r3d_stats");
      body.append("d", JSON.stringify(queue));
      navigator.sendBeacon(r3d.ajax_url, body);
      queue = [];
      ids = {};
      idCount = 0;
    }

    function add(id, event, page, label) {
      if (!ids[id]) {
        if (idCount === 10) flush();
        ids[id] = 1;
        idCount++;
      }
      queue.push(label ? [id, event, page, label] : [id, event, page]);
      if (queue.length === 100) flush();
    }

    function addPages(id, value) {
      String(value).split("-").forEach(function (p) {
        p = parseInt(p, 10);
        if (p > 0 && !seen[id][p]) {
          seen[id][p] = 1;
          add(id, "page", p);
        }
      });
    }

    window.addEventListener("r3d-event", function (e) {
      var d = e.detail || {};
      var id = parseInt(d.id, 10);
      if (!(id > 0)) return;

      if (d.event === "flipbook_open") {
        seen[id] = {};
        add(id, "open", 0);
        addPages(id, d.page_number);
      } else if (!seen[id]) {
        return;
      } else if (d.event === "flipbook_page_view") {
        addPages(id, d.page_number);
      } else if (
        d.event === "flipbook_page_link_click" ||
        d.event === "flipbook_hotspot_click"
      ) {
        var label = d.url || (d.target_page ? "page " + d.target_page : d.label);
        add(id, "click", 0, String(label || "").slice(0, 100));
      } else if (counters[d.event]) {
        add(id, counters[d.event], 0);
      }
    });

    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "hidden") flush();
    });
    window.addEventListener("pagehide", flush);
  }

  document.addEventListener("DOMContentLoaded", function () {
    var books = document.querySelectorAll(".real3dflipbook");
    if (books.length > 0) {
      var globalScript = document.getElementById(
        "real3dflipbook-global-options"
      );
      var o_global = parseOptions(globalScript) || {};

      if (String(o_global.collectStats) !== "false") startStats();

      var claimedTriggers = [];

      books.forEach(function (bookElement) {
        var configScript = document.querySelector(
          '.real3dflipbook-options[data-book-id="' + bookElement.id + '"]'
        );

        if (!configScript) return;

        var o = parseOptions(configScript);
        if (!o) return;

        function convertStrings(obj) {
          if (!obj || typeof obj !== "object") return;
          Object.keys(obj).forEach(function (key) {
            var value = obj[key];
            if (
              value === null ||
              value === undefined ||
              (Array.isArray(value) && value.length == 0)
            )
              delete obj[key];
            else if (typeof value === "object") {
              convertStrings(value);
            } else if (!isNaN(value)) {
              if (obj[key] === "") delete obj[key];
              else obj[key] = Number(value);
            } else if (value === "true") {
              obj[key] = true;
            } else if (value === "false") {
              obj[key] = false;
            }
          });
        }

        var s = o.s;
        convertStrings(o);
        convertStrings(o_global);

        function r3d_stripslashes(str) {
          return (str + "").replace(/\\(.?)/g, function (s, n1) {
            switch (n1) {
              case "\\":
                return "\\";
              case "0":
                return "\u0000";
              case "":
                return "";
              default:
                return n1;
            }
          });
        }

        function decode(obj) {
          if (!obj || typeof obj !== "object") return obj;
          Object.keys(obj).forEach(function (key) {
            if (typeof obj[key] === "string")
              obj[key] = r3d_stripslashes(obj[key]);
            else if (typeof obj[key] === "object") obj[key] = decode(obj[key]);
          });
          return obj;
        }

        o = decode(o);
        o_global = decode(o_global);
        o.s = s;

        if (o.pages) {
          if (!Array.isArray(o.pages)) {
            var pages = [];
            Object.keys(o.pages).forEach(function (key) {
              pages[key] = o.pages[key];
            });
            o.pages = pages;
          }

          o.pages.forEach(function (page) {
            if (page.htmlContent) page.htmlContent = unescape(page.htmlContent);
            if (page.items) {
              page.items.forEach(function (item, itemIndex) {
                if (item.url) item.url = unescape(item.url);
              });
            }
          });
        }

        o = FLIPBOOK.extend(true, {}, o_global, o);

        // Compose the preview message from the structured fields. Per-flipbook values
        // already override the global ones via the deep merge above. If nothing is set,
        // previewMessage stays empty so the viewer's built-in defaults are shown.
        if (!o.previewMessage) {
          var previewMsg = "";
          if (o.previewTitle)
            previewMsg +=
              '<h2 style="margin:0 0 10px;font-size:20px;">' + o.previewTitle + "</h2>";
          if (o.previewDescription)
            previewMsg +=
              '<div style="margin:0 0 14px;">' + o.previewDescription + "</div>";
          if (o.previewButtonText && o.previewButtonUrl)
            previewMsg +=
              '<a href="' +
              o.previewButtonUrl +
              '" target="_blank" style="display:inline-block;background:#2C6ECB;color:#fff;padding:10px 20px;border-radius:6px;text-decoration:none;font-weight:bold;">' +
              o.previewButtonText +
              "</a>";
          if (previewMsg) o.previewMessage = previewMsg;
        }

        o.assets = {
          preloader: o.rootFolder + "assets/images/preloader.jpg",
          left: o.rootFolder + "assets/images/left.png",
          overlay: o.rootFolder + "assets/images/overlay.jpg",
          flipMp3: o.rootFolder + "assets/mp3/turnPage.mp3",
          shadowPng: o.rootFolder + "assets/images/shadow.png",
          spinner: o.rootFolder + "assets/images/spinner.gif",
        };

        o.pdfjsworkerSrc =
          o.rootFolder + "js/libs/pdf.worker.min.js?ver=" + o.version;
        o.flipbookSrc = o.rootFolder + "js/flipbook.min.js?ver=" + o.version;
        o.cMapUrl = o.rootFolder + "assets/cmaps/";

        o.social = [];

        if (o.btnDownloadPages && o.btnDownloadPages.url) {
          o.btnDownloadPages.url = o.btnDownloadPages.url.replace(/\\/g, "/");
        }

        if (o.btnDownloadPdf) {
          if (o.btnDownloadPdfUrl)
            o.btnDownloadPdf.url = o.btnDownloadPdfUrl.replace(/\\/g, "/");
          else if (o.btnDownloadPdf && o.btnDownloadPdf.url)
            o.btnDownloadPdf.url = o.btnDownloadPdf.url.replace(/\\/g, "/");
          else if (o.pdfUrl)
            o.btnDownloadPdf.url = o.pdfUrl.replace(/\\/g, "/");
        }

        var bookContainer = bookElement;
        var parentContainer = bookContainer.parentNode;

        var isMobile =
          /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(
            navigator.userAgent
          ) ||
          (navigator.maxTouchPoints &&
            navigator.maxTouchPoints > 2 &&
            /MacIntel/.test(navigator.platform));

        o.mode = isMobile && o.modeMobile ? o.modeMobile : o.mode;

        o.doubleClickZoomDisabled = !o.doubleClickZoom;
        o.pageDragDisabled = !o.pageDrag;

        //options from url parameters
        var urlParams = new URLSearchParams(window.location.search);
        var urlViewMode = urlParams.get("r3d-viewMode");
        if (/^(webgl|3d|2d|swipe|scroll|simple)$/.test(urlViewMode))
          o.viewMode = urlViewMode;
        var urlStartPage = urlParams.get("r3d-startPage");
        if (/^\d{1,5}$/.test(urlStartPage))
          o.startPage = parseInt(urlStartPage, 10);

        o.shareImage = o.shareImage || o.lightboxThumbnailUrl;

        var book;

        function expandBasePath(o) {
          if (!o || !o.basePath || !Array.isArray(o.pages)) return;

          const base = o.basePath;

          if (typeof base !== "string" || base.length < 8) return;

          for (const page of o.pages) {
            if (!page || typeof page !== "object") continue;

            for (const key of ["src", "thumb", "json", "srcSmall", "srcLarge"]) {
              if (!page[key] || typeof page[key] !== "string") continue;

              const value = page[key];

              if (/^(https?:)?\/\//i.test(value)) continue;

              if (value.startsWith(base)) continue;

              page[key] = base + value;
            }
          }
        }
        expandBasePath(o);

        switch (o.mode) {
          case "normal":
            bookContainer.className += "-" + bookContainer.id;
            o.lightBox = false;
            bookElement.style.position = "relative";
            bookElement.style.display = "block";
            bookElement.style.width = "100%";

            let width = bookContainer.getBoundingClientRect().width;
            let startRatio = String(o.containerRatio || "").trim().replace("/", ":");
            startRatio = startRatio.includes(":")
              ? parseFloat(startRatio.split(":")[0]) / parseFloat(startRatio.split(":")[1])
              : parseFloat(startRatio);
            if (!(startRatio > 0)) {
              startRatio = isMobile && width < o.responsiveViewTreshold ? 0.65 : 1.3;
            }
            let startHeight = width / startRatio;
            if (window.innerHeight > 0) startHeight = Math.min(startHeight, window.innerHeight);
            bookContainer.style.height = startHeight + "px";

            book = new FlipBook(bookElement, o);
            break;
          case "lightbox":
            bookElement.style.display = "inline";
            o.lightBox = true;

            bookContainer.className += "-" + bookContainer.id;
            bookElement.setAttribute("style", o.lightboxContainerCSS);

            if (o.hideThumbnail) o.lightboxThumbnailUrl = "";

            o.lightboxText = o.lightboxText || "";

            if (o.showTitle) o.lightboxText += o.name;
            if (o.showDate) o.lightboxText += o.date;

            if (o.lightboxThumbnailUrl) {
              if (location.protocol === "https:")
                o.lightboxThumbnailUrl = o.lightboxThumbnailUrl.replace(
                  "http://",
                  "https://"
                );
              else if (location.protocol === "http:")
                o.lightboxThumbnailUrl = o.lightboxThumbnailUrl.replace(
                  "https://",
                  "http://"
                );

              var thumbWrapper = document.createElement("div");
              thumbWrapper.setAttribute("style", "position: relative;");
              bookElement.appendChild(thumbWrapper);

              var thumb = document.createElement("img");
              thumb.setAttribute("src", o.lightboxThumbnailUrl);
              thumbWrapper.appendChild(thumb);
              thumb.setAttribute("style", o.lightboxThumbnailUrlCSS);

              if (o.thumbAlt) thumb.setAttribute("alt", o.thumbAlt);

              if (o.lightboxThumbnailInfo) {
                var defaultLightboxThumbnailInfoCSS =
                  "position: absolute; display: grid; align-items: center; text-align: center; top: 0;  width: 100%; height: 100%; font-size: 16px; color: #000; background: rgba(255,255,255,.8); ";

                var thumbInfo = document.createElement("span");
                thumbWrapper.appendChild(thumbInfo);
                thumbInfo.setAttribute(
                  "style",
                  defaultLightboxThumbnailInfoCSS + o.lightboxThumbnailInfoCSS
                );
                thumbInfo.textContent = o.lightboxThumbnailInfoText || o.name;
                thumbInfo.style.display = "none";

                thumbWrapper.addEventListener("mouseenter", function () {
                  thumbInfo.style.display = "block";
                });

                thumbWrapper.addEventListener("mouseleave", function () {
                  thumbInfo.style.display = "none";
                });
              }
            }

            if (o.lightboxText && o.lightboxText !== "") {
              var text = document.createElement("span");
              text.textContent = o.lightboxText;
              var style = "text-align:center; padding: 10px 0;";
              style += o.lightboxTextCSS;

              if (o.lightboxTextPosition === "top") {
                bookElement.insertBefore(text, bookElement.firstChild);
              } else {
                bookElement.appendChild(text);
              }
              text.setAttribute("style", style);
            }

            // Its own thumbnail always opens this occurrence, so two shortcodes for the
            // same book keep their own options. Elements carrying the class that no
            // shortcode rendered (custom links, images) go to the first occurrence only.
            var triggers = [bookElement];

            if (!o.lightboxCssClass || o.lightboxCssClass === "") {
              o.lightboxCssClass = bookContainer.className;
            } else {
              bookElement.classList.add(o.lightboxCssClass);

              document
                .querySelectorAll("." + o.lightboxCssClass)
                .forEach(function (el) {
                  if (el === bookElement) return;
                  if (Array.prototype.indexOf.call(books, el) !== -1) return;
                  if (claimedTriggers.indexOf(el) !== -1) return;
                  claimedTriggers.push(el);
                  triggers.push(el);
                });
            }

            if (o.lightboxLink) {
              triggers.forEach(function (el) {
                el.addEventListener("click", function () {
                  var target = o.lightboxLinkNewWindow ? "_blank" : "_self";
                  window.open(o.lightboxLink, target);
                });
              });
            } else {
              book = new FlipBook(triggers, o);
            }
            break;

          case "fullscreen":
            o.lightBox = false;
            document.body.appendChild(bookElement);
            bookElement.classList.add("flipbook-browser-fullscreen");
            if (
              !(
                "fullscreenEnabled" in document ||
                "webkitFullscreenEnabled" in document ||
                "mozFullScreenEnabled" in document
              )
            ) {
              o.btnExpand = { enabled: false };
            }

            book = new FlipBook(bookElement, o);
            document.body.style.overflow = "hidden";

            if (o.menuSelector) {
              var menu = document.querySelector(o.menuSelector);
              var height = window.innerHeight - menu.offsetHeight;
              bookElement.style.top = menu.offsetHeight + "px";
              bookElement.style.height = height + "px";

              window.onresize = function () {
                height = window.innerHeight - menu.offsetHeight;
                bookElement.style.top = menu.offsetHeight + "px";
                bookElement.style.height = height + "px";
              };
            }
            break;
        }

        });
    }
  });
})();
