'use strict';
var FLIPBOOK = FLIPBOOK || {};
FLIPBOOK.version = '5.10';

window.addEventListener('message', function (e) {
    if (e.source === window.parent && e.data && e.data.type === 'pageCanScroll') {
        FLIPBOOK.parentCanScroll = e.data.value !== false;
    }
});

// page.image / page.imageBitmap are keyed by texture size, but legacy paths hand
// back a bare Image, an ImageBitmap or a URL string. Resolve the requested tier,
// and on a miss fall back to the largest cached tier — never to the store itself,
// which is not a drawable source.
FLIPBOOK.tierSource = function (store, size) {
    if (!store || typeof store === 'string' || store.src || store.tagName || store.width) return store;
    if (store[size]) return store[size];
    var tiers = Object.keys(store);
    return tiers.length ? store[tiers[tiers.length - 1]] : null;
};

FLIPBOOK.polyContains = function (pts, x, y) {
    var inside = false;
    for (var i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        var xi = pts[i][0], yi = pts[i][1], xj = pts[j][0], yj = pts[j][1];
        if (yi > y !== yj > y && x < xj + ((y - yj) / (yi - yj)) * (xi - xj)) inside = !inside;
    }
    return inside;
};

FLIPBOOK.polyMarkerPoint = function (pts) {
    var a = 0, cx = 0, cy = 0, i, j, f;
    for (i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        f = pts[j][0] * pts[i][1] - pts[i][0] * pts[j][1];
        a += f;
        cx += (pts[j][0] + pts[i][0]) * f;
        cy += (pts[j][1] + pts[i][1]) * f;
    }
    if (Math.abs(a) < 1e-9) return [0.5, 0.5];
    cx /= 3 * a;
    cy /= 3 * a;
    if (FLIPBOOK.polyContains(pts, cx, cy)) return [cx, cy];
    var xs = [];
    for (i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        var x1 = pts[j][0], y1 = pts[j][1], x2 = pts[i][0], y2 = pts[i][1];
        if (y1 > cy !== y2 > cy) xs.push(x1 + ((cy - y1) / (y2 - y1)) * (x2 - x1));
    }
    xs.sort(function (p, q) { return p - q; });
    var best = null;
    for (var k = 0; k + 1 < xs.length; k += 2)
        if (!best || xs[k + 1] - xs[k] > best[1] - best[0]) best = [xs[k], xs[k + 1]];
    return best ? [(best[0] + best[1]) / 2, cy] : [cx, cy];
};

FLIPBOOK.pageThumb = function (o, index, ratio, onShow) {
    if (!o.thumbPlaceholder) return null;
    var page = o.pages && o.pages[index];
    if (!page || !page.thumb) return null;
    var bare = function (u) {
        return String(u || '').replace(/^https?:/, '');
    };
    if (bare(page.thumb) === bare(page.src)) return null;
    var url = page.thumb;
    if (o.matchProtocol !== false) url = url.replace(/^https?:/, location.protocol);
    var img = new Image();
    img.decoding = 'async';
    img.alt = '';
    img.className = 'flipbook-page-thumb';
    img.onload = function () {
        if (ratio && Math.abs(img.naturalWidth / img.naturalHeight / ratio - 1) > 0.04) {
            if (img.parentNode) img.parentNode.removeChild(img);
            return;
        }
        if (onShow) onShow(img);
    };
    img.onerror = function () {
        if (img.parentNode) img.parentNode.removeChild(img);
    };
    img.src = url;
    return img;
};

// eslint-disable-next-line no-shadow-restricted-names
(function init(window, document, undefined) {
    if (typeof jQuery != 'undefined') {
        jQuery.fn.flipBook = function (options) {
            return new FLIPBOOK.Main(options, this);
        };

        jQuery.fn.swipeBook = function (options) {
            options.viewMode = 'swipe';
            return new FLIPBOOK.Main(options, this);
        };
    }

    window.FlipBook = function (el, options) {
        return new FLIPBOOK.Main(options, el);
    };
})(window, document);

FLIPBOOK.menuGroups = {
    btnFirst: 0,
    btnPrev: 0,
    btnNext: 0,
    btnLast: 0,
    btnZoomOut: 0,
    btnZoomIn: 0,
    btnThumbs: 1,
    btnToc: 1,
    btnSearch: 1,
    btnBookmark: 1,
    btnAutoplay: 1,
    btnRotateLeft: 1,
    btnRotateRight: 1,
};

FLIPBOOK.compactHide = [
    'btnZoomOut',
    'btnZoomIn',
    'btnBookmark',
    'btnToc',
    'btnAutoplay',
    'btnShare',
    'btnDownloadPages',
    'btnPrint',
    'btnDownloadPdf',
    'btnSound',
    'btnDarkMode',
];

FLIPBOOK.flatModes = Object.assign(Object.create(null), {
    calendar: ['flipBookCalendarSrc', 'BookCalendar'],
    stack: ['flipBookStackSrc', 'BookStack'],
});

FLIPBOOK.getBook = function (target) {
    const el = typeof target === 'string' ? document.getElementById(target) : target && target.jquery ? target[0] : target;
    return (el && FLIPBOOK.instances && FLIPBOOK.instances.get(el)) || null;
};

FLIPBOOK.darkTheme = { skin: 'dark', backgroundColor: '#1f2123' };

FLIPBOOK.Main = class {
    static defaultOptions = {
        name: '',
        pages: [],
        tableOfContent: [],
        tableOfContentCloseOnClick: true,
        thumbsCloseOnClick: true,
        thumbsStyle: 'overlay', //overlay, side
        thumbsDefaultView: 'strip', //strip, grid
        deeplinkingEnabled: false,
        deeplinkingPrefix: '',
        assets: {
            flipMp3: 'assets/mp3/turnPage.mp3',
            backgroundMp3: 'assets/mp3/background.mp3',
        },
        pdfUrl: null,
        rangeChunkSize: 256,
        disableRange: false,
        disableStream: true,
        disableAutoFetch: true,
        pdfAutoLinks: false,
        htmlLayer: true,
        rightToLeft: false,
        startPage: 0,
        sound: true,
        backgroundColor: 'rgb(81, 85, 88)',
        backgroundImage: '',
        backgroundPattern: '',
        backgroundTransparent: false,
        thumbSize: 150,
        loadAllPages: false,
        loadPagesF: 2,
        loadPagesB: 1,
        autoplayOnStart: false,
        autoplayInterval: 3000,
        autoplayLoop: true,
        skin: '', // dark, light, gradient
        glass: false,
        menuOverBook: false,
        menuFloating: false,
        menuBackground: '',
        menuShadow: '',
        menuMargin: 0,
        menuPadding: 0,
        menuTransparent: false,
        menuRail: false,
        menuAutoHide: false,
        menuAutoHideDelay: 3000,
        menu2OverBook: true,
        menu2Floating: false,
        menu2Background: '',
        menu2Shadow: '',
        menu2Margin: 0,
        menu2Padding: 0,
        menu2Transparent: true,
        accentColor: null,
        skinColor: '#222',
        skinColorHover: '#111',
        skinBackground: '#FFF',
        floatingBtnColor: '#FFF',
        floatingBtnBackground: 'rgba(0, 0, 0, 0.6)',
        btnColor: '',
        btnBackground: 'none',
        iconSet: 'fontawesome',
        iconStrokeWidth: null,
        hotspotDotSize: 18,
        hotspotDotColor: '#2C6ECB',
        hotspotTooltipWidth: 220,
        btnSize: 18,
        btnRadius: 2,
        btnMargin: 2,
        btnPaddingV: 10,
        btnPaddingH: 10,
        btnShadow: '',
        btnTextShadow: '',
        btnBorder: '',
        btnColorHover: '',
        btnBackgroundHover: '',
        arrowColor: '#FFF',
        arrowColorHover: '#FFF',
        arrowBackground: 'rgba(0, 0, 0, 0)',
        arrowBackgroundHover: 'rgba(0, 0, 0, .15)',
        arrowSize: 40,
        arrowRadius: 999,
        arrowMargin: 12,
        arrowPadding: 10,
        arrowTextShadow: '0px 0px 2px rgba(0, 0, 0, .9)',
        arrowBorder: '',
        floatingBtnColorHover: '#FFF',
        floatingBtnBackgroundHover: 'rgba(255, 255, 255, 0.15)',
        floatingBtnSize: null,
        floatingBtnRadius: 999,
        floatingBtnMargin: 12,
        floatingBtnPadding: null,
        floatingBtnShadow: '0 0 0 1px rgba(255, 255, 255, 0.22), 0 2px 12px rgba(0, 0, 0, 0.35)',
        floatingBtnTextShadow: '',
        floatingBtnBorder: '',
        compactBreakpoint: 768,
        btnOrder: [
            'currentPage',
            'progressBar',
            'btnFirst',
            'btnPrev',
            'btnNext',
            'btnLast',
            'btnZoomOut',
            'btnZoomIn',
            'btnThumbs',
            'btnToc',
            'btnShare',
            'btnPrint',
            'btnDownloadPdf',
            'btnSound',
            'btnDarkMode',
            'btnTools',
            'btnSingle',
            'btnExpand',
            'btnClose',
        ],
        currentPage: {
            enabled: true,
            title: 'Current page',
            vAlign: 'top',
            hAlign: 'left',
            marginH: 0,
            marginV: 0,
            color: '',
            background: '',
        },
        progressBar: {
            enabled: false,
            // title: '',
            vAlign: 'bottom',
            // hAlign: 'left',
            // marginH: 0,
            // marginV: 0,
            height: 2,
            thumbSize: 8,
            color: '',
            background: '',
        },
        search: {
            enabled: false,
        },
        btnFirst: {
            enabled: true,
            title: 'First page',
            svg: 'last',
            iconReverse: true,
            toolsMenu: true,
        },
        btnPrev: {
            enabled: true,
            title: 'Previous page',
            svg: 'next',
            iconReverse: true,
        },
        btnNext: {
            enabled: true,
            title: 'Next page',
        },
        btnLast: {
            enabled: true,
            title: 'Last page',
            toolsMenu: true,
        },
        btnZoomIn: {
            enabled: true,
            title: 'Zoom in',
            svg: 'plus',
        },
        btnZoomOut: {
            enabled: true,
            title: 'Zoom out',
            svg: 'minus',
        },
        btnRotateLeft: {
            enabled: false,
            title: 'Rotate left',
        },
        btnRotateRight: {
            enabled: false,
            title: 'Rotate right',
        },
        btnAutoplay: {
            enabled: true,
            title: 'Auto flip',
            svg: 'play',
            svgAlt: 'pause',
        },
        btnSearch: {
            enabled: true,
            title: 'Search',
        },
        btnBookmark: {
            enabled: true,
            title: 'Bookmarks',
        },
        btnNotes: {
            enabled: false,
            title: 'Notes',
        },
        btnToc: {
            enabled: true,
            title: 'Table of Contents',
            svg: 'list',
        },
        btnThumbs: {
            enabled: true,
            title: 'Pages',
        },
        btnShare: {
            enabled: true,
            title: 'Share',
        },
        btnPrint: {
            enabled: true,
            title: 'Print',
            toolsMenu: true,
        },
        btnDownloadPages: {
            enabled: true,
            title: 'Download',
            url: '',
            name: '',
            svg: 'download',
            toolsMenu: true,
        },
        btnDownloadPdf: {
            enabled: true,
            title: 'Download PDF',
            url: null,
            svg: 'pdf',
            toolsMenu: true,
        },
        btnSound: {
            enabled: true,
            title: 'Sound',
            svgAlt: 'mute',
            toolsMenu: true,
        },
        btnDarkMode: {
            enabled: false,
            title: 'Dark mode',
            svg: 'moon',
            svgAlt: 'sun',
            toolsMenu: true,
        },
        btnTools: {
            enabled: true,
            title: 'More',
        },
        btnExpand: {
            enabled: true,
            title: 'Toggle fullscreen',
            svgAlt: 'compress',
        },
        btnSingle: {
            enabled: true,
            title: 'Toggle single page',
            svgAlt: 'double',
            toolsMenu: true,
        },
        btnClose: {
            title: 'Close',
            hAlign: 'right',
            vAlign: 'top',
            size: 20,
        },
        sideNavigationButtons: true,
        turnHint: true,
        hideMenu: false,
        shareUrl: null,
        shareTitle: null,
        shareImage: null,
        whatsapp: {
            enabled: true,
            title: 'WhatsApp',
        },
        twitter: {
            enabled: true,
            title: 'X (Twitter)',
        },
        facebook: {
            enabled: true,
            title: 'Facebook',
        },
        pinterest: {
            enabled: true,
            title: 'Pinterest',
        },
        email: {
            enabled: true,
            title: 'Email',
        },
        linkedin: {
            enabled: true,
            title: 'LinkedIn',
        },
        digg: {
            enabled: false,
            title: 'Digg',
        },
        reddit: {
            enabled: false,
            title: 'Reddit',
        },
        copyLink: {
            enabled: true,
        },
        pdf: {
            annotationLayer: false,
        },
        pageTextureLarge: 4000,
        pageTextureMedium: 2000,
        pageTextureSmall: 1200,
        pageTextureAdaptive: true, // render the visible spread at the size the
        // display actually needs (1.12x, in 250px steps, capped by
        // pageTextureLarge) instead of snapping up to the next fixed tier.
        // false restores the small/medium/large ladder.
        pageRenderReach: 8, // pdf pages either side of the spread whose
        // renders are worth finishing. Anything further is cancelled when the
        // window moves. Generous, because a neighbour render is small and only
        // two run at a time: letting one finish is cheaper than cancelling it
        // and rendering it again when the reader flips back.
        pageRenderConcurrency: 2, // neighbour pages rendering at once.
        // pdf.js renders on the main thread, so a flood of them does not
        // finish sooner — it just delays the page being looked at.
        pagePrefetchSpreads: 3,
        pageSharpDelay: 300,
        thumbPlaceholder: true,
        pageLoadThrottle: 120, // ms between spread loads while turns overlap.
        // Skimming asks for two renders per click; without this they queue up
        // and starve the spread being landed on. 0 restores per-click loading.
        pageTextureNeighbour: null, // tier for the spreads a flip uncovers.
        // null = pageTextureMedium. Lower it to shrink the memory window
        // without touching the read page: the display ladder still picks
        // small/medium/large for the visible spread, and loadPages upgrades
        // it as soon as the book settles.
        thumbTextureSize: 300,
        pageTextureMobileLarge: 3000, // phones read at a smaller physical page
        pageTextureMobileMedium: 1800, // than desktops, and adaptive sizing now
        pageTextureMobileSmall: 1000, // renders to the display anyway — these
        // are ceilings, not targets. Lower than the desktop tiers, which is the
        // right way round; before this they were higher.
        pagesInMemory: 40, // sheets kept loaded around the spread. Small
        // neighbour textures are cheap, so a wide window pays for itself:
        // flipping back does not re-render what was just discarded.
        pagesInMemorySharp: 2, // of those, how many sheets either side may
        // keep a full-resolution texture. Beyond this only the small tier
        // survives, and the sharp render returns when the page does.
        viewMode: 'webgl',
        calendarWebgl: true,
        singlePageMode: false,
        singlePageModeIfMobile: false,
        bookMargin: 20,
        bookVerticalPadding: 200,
        zoomMin: 0.95,
        zoomMin2: 0.15,
        zoomMax2: null,
        zoomSize: null,
        htmlZoomMax: 4,
        zoomStep: 1.5,
        zoomTime: 300,
        zoomReset: false,
        zoomResetTime: 300,
        wheelDisabledNotFullscreen: false,
        wheelZoomAlways: false,
        arrowsDisabledNotFullscreen: false,
        arrowsAlwaysEnabledForNavigation: true,
        responsiveView: true,
        responsiveViewRatio: 1,
        responsiveViewTreshold: 768,
        // Off by default: compact mode (compactBreakpoint) already adapts the
        // toolbar for narrow viewports and keeps the hidden buttons reachable under
        // More, which covers nearly every small embed. Minimal view is the harsher
        // fallback — no toolbar at all, just a centre expand button — worth turning
        // on only for embeds too small to show a usable toolbar.
        minimalView: false,
        responsiveViewRatio: 1,
        minimalViewBreakpoint: 280,
        responsiveContainer: true,
        minPixelRatio: 1,
        maxPixelRatio: 2,
        cameraFov: 30,
        pageFlipDuration: 1,
        contentOnStart: false,
        thumbnailsOnStart: false,
        searchOnStart: false,
        sideMenuOverBook: true,
        sideMenuOverMenu: false,
        sideMenuOverMenu2: true,
        sideMenuPosition: 'left',
        lightBox: false,
        lightBoxOpened: false,
        lightBoxFullscreen: false,
        lightboxResetOnOpen: true,
        lightboxBackground: null,
        lightboxBackgroundColor: null,
        lightboxBackgroundPattern: null,
        lightboxBackgroundImage: null,
        lightboxStartPage: null,
        lightboxMarginV: '0',
        lightboxMarginH: '0',
        lightboxCSS: '',
        catalogStylesheet: '',
        catalogCSS: '',
        customCSS: '',
        lightboxPreload: false,
        lightboxShowMenu: false,
        lightboxCloseOnBack: true,
        lightboxFromStart: true,
        disableImageResize: true,
        pan: 0,
        panMax: 10,
        panMax2: 2,
        panMin: -10,
        panMin2: -2,
        tilt: 0,
        tiltMax: 0,
        tiltMax2: 0,
        tiltMin: 0,
        tiltMin2: -5,
        rotateCameraOnMouseMove: false,
        rotateCameraOnMouseDrag: true,
        lights: true,
        lightColor: 0xffffff,
        lightPositionX: 0,
        lightPositionY: 150,
        lightPositionZ: 1400,
        lightIntensity: 0.6,
        shadows: true,
        shadowMapSize: 1024,
        shadowOpacity: 0.3,
        pageRoughness: 1,
        pageMetalness: 0,
        pageHardness: 2,
        pageGravity: 1,
        coverHardness: 2,
        hardCover: false,
        hardCoverOverhang: 2.5,
        hardCoverColor: '#8a9099',
        pageEdgeBend: 1.5, // lag-error bend while dragging — holding the page
        // by its edge, not near the spine.
        pageChaseTime: 0, // ms of drag inertia — how far the paper trails
        // the finger. Low keeps touch swipes responsive; high reads as
        // heavier paper but delays the lift on quick flicks.
        pageLiftKnee: 20, // degrees of lift below which the bend dominates and
        // only the corner rises.
        pageLiftBend: 0.7, // how hard the corner-lift bends the page against
        // the turn.
        pageSegmentsW: 10,
        pageSegmentsH: 1, // raised to suit the fold angle and page aspect when
        // pageFlipAngle is on — see the clamp in BookWebGL's constructor
        pageHoverLift: 10, // degrees the next/previous page rises when the cursor
        // is over its click area, as if a drag had just begun; it settles back
        // on hover out. 0 disables it. Needs pageClickAreaWdith, since the click
        // areas are what it listens on.
        pageHoverLiftDuration: 260, // ms for the rise, and for the settle back
        pageHoverEdgeWidth: 10, // px *inside* the page's outer edge that arm the
        // hover lift — a hairline, so tracking across the page does not keep
        // arming it.
        pageHoverEdgeOuter: 60, // px *outside* that edge that arm it, so coming
        // at the book from the side lifts the page before the cursor reaches
        // it, the way the corner boxes already do.
        pageHoverCornerSize: 60, // minimum px box at each outer corner that
        // arms it too; the box grows to match pageClickAreaWdith on screen,
        // so hover and click agree on what the corner is.
        // since that is where a hand actually reaches. Both are screen px: they
        // are aimed at the cursor, not at anything in page space. Clicking still
        // uses the full-height pageClickAreaWdith rectangle.
        pageBendInEasing: 0, // how the turn's rotation starts: 1 sine, 2 quad,
        // 3 cubic, 4 quart, 5 quint — higher holds the start longer; 0 starts
        // at full speed (linear); -1 starts fastest and glides out; -2 runs a
        // physical air-drag profile (uphill start, downhill rush, drag-capped
        // landing). An easing name string ('easeInCubic') is also accepted.
        pageTextureLog: false, // log every texture load/free, every dropped
        // pdf bitmap, and a memory report after each eviction sweep. Call
        // <instance>.Book.textureReport() for a one-off snapshot.
        pageBookPanLag: 120, // ms the book takes to reach where a single-page
        // view wants it. Tripled while more than one sheet is in the air, so
        // fast flipping drifts instead of seesawing. 0 pins the book to the
        // fold exactly (and brings the shake back).
        pageBendResponse: 400, // ms the paper takes to answer a speed change
        // (velocity bend): higher = the bend builds through more of the turn
        // and relaxes later. Scaled by sqrt(hardness) — soft paper flops at
        // once, stiff card resists changing its bow.
        pageBendVelocity: 1, // 1: the bend follows the page's live rotation
        // speed (and paper hardness sets how lazily it answers) — continuous
        // through any release. 0: the classic travel-envelope path, with the
        // release blend and momentum scaling.
        pageBendMomentum: 1, // how much release momentum shapes the peak bend.
        // 1: a page released near the end barely curls on its short hop and a
        // fling curls deeper; 0: every flip carries the classic full depth.
        pageBendInEndSlow: 0, // how much the rotation brakes at the finish.
        // 0 lands at the ease-in curve's full speed; 1 glides to a stop.
        pageBendInForceFactor: 2, // how much of the turn a carried bend takes
        // to unwind — released bent against the flip, the force has further to
        // travel. The turn's pace is untouched; this widens the stretch of it
        // spent unwinding. 0 keeps the standard window, higher spreads it.
        pageBendInFactor: 2, // length of the turn — rotation, and the bend rising
        // with it — as a multiple of pageFlipDuration. The long-standing value
        // was 2; raise it to make the swing itself a bigger part of the flip.
        pageBendOutFactor: 1.1, // length of the unroll once the rotation is done,
        // as a multiple of its usual time. The long-standing value was 1; lower
        // it to stop the unroll outlasting the turn that produced it.
        pageBendSplit: 0.4, // rotation's share of the flip. 0.58 is the natural
        // split, leaving the timing untouched; raising it lengthens the rotation
        // and shortens the settle so the total stays the same.
        pageBendBias: 1, // where in the turn the bend does its work. 1 spreads it
        // evenly from the first degree of rotation to the last; above 1 holds it
        // back towards the end. There is no dead zone at either setting.
        pageBendEase: 0, // how much of a raised cosine the bend rides. 0 is a
        // straight ramp, bending at one rate the whole turn; 1 eases hard at
        // both ends. In between it stays near-straight and only settles softly
        // into the peak.
        pageBendGrowth: 0, // where along the sheet the bend sits, at the START
        // of a flip. 0 is a plain circular arc, bent evenly end to end. Above 0
        // the bend concentrates near the spine and the page straightens towards
        // its free edge — the bend radius grows with distance. Below 0 it does
        // the opposite, bending most at the free edge. Total turn is unchanged
        // either way, so flip travel and duration stay put; only the profile does.
        pageBendGrowthEnd: 0, // the same, at the END of the flip; the value
        // eases from pageBendGrowth to this across the turn. Set it lower than
        // the start — negative is fine — to have the sheet peel sharply off the
        // spine and then let the curl migrate out to the free edge as it goes
        // over, which is how a page actually leaves a stack.
        pageSegmentsAuto: true, // derive the segment counts above from the fold
        // angle and page aspect, raising them only where a tilted fold needs it.
        // Set false to use pageSegmentsW/H exactly as given.
        pageFlipAngle: true, // tilt the fold line so the page curls diagonally
        pageFlipAngleMin: -20, // degrees the fold may lean, taken from where a
        pageFlipAngleMax: 20, // drag grips the page: low on the page leans it one
        // way, high the other, mid-page square. Only dragging tilts the fold —
        // a button or arrow says nothing about where the page was taken hold of,
        // so those turns fold square. Sheets bent at the same time always share
        // the identical angle, since sheets in one turn sit only ~1.5deg apart in
        // rotation and any difference in fold shape lets their curls cross.
        pageMiddleShadowSize: 4,
        pageMiddleShadowColorL: '#b1b1b1ff',
        pageMiddleShadowColorR: '#d7d7d7ff',
        antialias: false,
        bitmapResizeHeight: null,
        bitmapResizeQuality: 'medium',
        preloaderText: '',
        fillPreloader: {
            enabled: false,
            imgEmpty: 'images/logo_light.png',
            imgFull: 'images/logo_dark.png',
        },
        // Show page 1 as a flat image, where the book will draw it, from the moment
        // it has loaded until the book has rendered its first frame. webgl only —
        // the other engines draw page 1 as soon as they have it, so there's no gap.
        // Off by default: opt in per book while it is being evaluated live.
        firstPagePreloader: false,
        logoImg: '',
        logoUrl: '',
        opt: ['page', 'Texture', 'Large', 'Small', 'Medium', 'zoom', 'Size'],
        wmUrl: '',
        logoCSS: 'position:absolute;',
        logoHideOnMobile: false,
        printMenu: true,
        downloadMenu: true,
        cover: true,
        backCover: true,
        pdfTextLayer: true,
        textSelect: true,
        annotationLayer: true,
        googleAnalyticsTrackingCode: null,
        linkColor: 'rgba(0, 0, 0, 0)',
        linkColorHover: 'rgba(255, 255, 0, 1)',
        linkOpacity: 0.4,
        linkTarget: '_blank',
        inkButtonsOpacity: 0,
        linkButtonsHoverOpacity: 1,
        linkButtonsBackground: 'rgba(0,0,0,0.6)',
        linkButtonsHoverBackground: 'rgba(0,0,0,0.8)',
        linkButtonsColor: '#ffffff',
        linkButtonsSize: 48,
        linkButtonsBorderRadius: 50,

        rightClickEnabled: true,
        pageNumberOffset: 0,
        flipSound: true,
        backgroundMusic: false,
        backgroundMusicOnAutoplay: false,
        doubleClickZoomDisabled: false,
        pageDragDisabled: false,
        pageClickAreaWdith: '10%',
        noteTypes: [
            { id: 1, title: 'User', color: 'green', enabled: true },
            { id: 2, title: 'Group', color: 'yellow', enabled: true },
            { id: 3, title: 'Admin', color: 'blue', enabled: true },
        ],
        pageRangeStart: null,
        pageRangeEnd: null,
        previewMessage: '',
        lockedPageSize: 150,
        previewMode: {},
        strings: {
            print: 'Print',
            printLeftPage: 'Print left page',
            printRightPage: 'Print right page',
            printCurrentPage: 'Print current page',
            printAllPages: 'Print all pages',
            download: 'Download',
            downloadLeftPage: 'Download left page',
            downloadRightPage: 'Download right page',
            downloadCurrentPage: 'Download current page',
            downloadAllPages: 'Download all pages',
            bookmarks: 'Bookmarks',
            bookmarkLeftPage: 'Bookmark left page',
            bookmarkRightPage: 'Bookmark right page',
            bookmarkCurrentPage: 'Bookmark current page',
            search: 'Search',
            findInDocument: 'Find in document',
            pagesFoundContaining: 'pages found containing',
            noMatches: 'No matches',
            noMatchesHint: 'Check the spelling or try a shorter word.',
            noBookmarks: 'No bookmarks yet',
            noBookmarksHint: 'Save the page you are on and it shows up here.',
            matchesFound: 'matches found',
            page: 'Page',
            matches: 'matches',
            match: 'match',
            thumbnails: 'Thumbnails',
            tableOfContent: 'Contents',
            share: 'Share',
            notes: 'Notes',
            pressEscToClose: 'Press ESC to close',
            password: 'Password',
            addNote: 'Add note',
            typeInYourNote: 'Type in your note...',
            copyLink: 'Copy link',
            copied: 'Copied',
            addToCart: 'Add to cart',
            viewProduct: 'View product',
            soldOut: 'Sold out',
            previousImage: 'Previous image',
            nextImage: 'Next image',
            decreaseQuantity: 'Decrease quantity',
            increaseQuantity: 'Increase quantity',
            pageLocked: 'Page locked',
            endOfPreview: 'End of preview',
            },
        mobile: {
            shadows: false,
            pageSegmentsW: 10,
            btnAutoplay: { toolsMenu: true },
            btnBookmark: { toolsMenu: true },
            // First/Last stay in the Tools menu on phones even when a host
            // moved them out — no room for extra side arrows there.
            btnFirst: { toolsMenu: true },
            btnLast: { toolsMenu: true },
            sideNavigationButtons: false,
            pagePrefetchSpreads: 2,
            pagesInMemory: 16, // a flip-past texture costs ~3MB now instead of
            // ~14MB, so a phone can hold twice the window for less memory and
            // stops re-rendering pages the reader just looked at.
        },
    };

    static icons = {
        fontawesome: {
            plus: [
                448,
                512,
                'M256 80c0-17.7-14.3-32-32-32s-32 14.3-32 32V224H48c-17.7 0-32 14.3-32 32s14.3 32 32 32H192V432c0 17.7 14.3 32 32 32s32-14.3 32-32V288H400c17.7 0 32-14.3 32-32s-14.3-32-32-32H256V80z',
            ],
            minus: [
                448,
                512,
                'M432 256c0 17.7-14.3 32-32 32L48 288c-17.7 0-32-14.3-32-32s14.3-32 32-32l352 0c17.7 0 32 14.3 32 32z',
            ],
            close: [
                384,
                512,
                'M342.6 150.6c12.5-12.5 12.5-32.8 0-45.3s-32.8-12.5-45.3 0L192 210.7 86.6 105.4c-12.5-12.5-32.8-12.5-45.3 0s-12.5 32.8 0 45.3L146.7 256 41.4 361.4c-12.5 12.5-12.5 32.8 0 45.3s32.8 12.5 45.3 0L192 301.3 297.4 406.6c12.5 12.5 32.8 12.5 45.3 0s12.5-32.8 0-45.3L237.3 256 342.6 150.6z',
            ],
            chevronDown: [
                512,
                512,
                'M233.4 406.6c12.5 12.5 32.8 12.5 45.3 0l192-192c12.5-12.5 12.5-32.8 0-45.3s-32.8-12.5-45.3 0L256 338.7 86.6 169.4c-12.5-12.5-32.8-12.5-45.3 0s-12.5 32.8 0 45.3l192 192z',
            ],
            chevronUp: [
                512,
                512,
                'M233.4 105.4c12.5-12.5 32.8-12.5 45.3 0l192 192c12.5 12.5 12.5 32.8 0 45.3s-32.8 12.5-45.3 0L256 173.3 86.6 342.6c-12.5 12.5-32.8 12.5-45.3 0s-12.5-32.8 0-45.3l192-192z',
            ],
            check: [
                448,
                512,
                'M438.6 105.4c12.5 12.5 12.5 32.8 0 45.3l-256 256c-12.5 12.5-32.8 12.5-45.3 0l-128-128c-12.5-12.5-12.5-32.8 0-45.3s32.8-12.5 45.3 0L160 338.7 393.4 105.4c12.5-12.5 32.8-12.5 45.3 0z',
            ],
            next: [
                320,
                512,
                'M278.6 233.4c12.5 12.5 12.5 32.8 0 45.3l-160 160c-12.5 12.5-32.8 12.5-45.3 0s-12.5-32.8 0-45.3L210.7 256 73.4 118.6c-12.5-12.5-12.5-32.8 0-45.3s32.8-12.5 45.3 0l160 160z',
            ],
            expand: [
                448,
                512,
                'M32 32C14.3 32 0 46.3 0 64v96c0 17.7 14.3 32 32 32s32-14.3 32-32V96h64c17.7 0 32-14.3 32-32s-14.3-32-32-32H32zM64 352c0-17.7-14.3-32-32-32s-32 14.3-32 32v96c0 17.7 14.3 32 32 32h96c17.7 0 32-14.3 32-32s-14.3-32-32-32H64V352zM320 32c-17.7 0-32 14.3-32 32s14.3 32 32 32h64v64c0 17.7 14.3 32 32 32s32-14.3 32-32V64c0-17.7-14.3-32-32-32H320zM448 352c0-17.7-14.3-32-32-32s-32 14.3-32 32v64H320c-17.7 0-32 14.3-32 32s14.3 32 32 32h96c17.7 0 32-14.3 32-32V352z',
            ],
            compress: [
                448,
                512,
                'M160 64c0-17.7-14.3-32-32-32s-32 14.3-32 32v64H32c-17.7 0-32 14.3-32 32s14.3 32 32 32h96c17.7 0 32-14.3 32-32V64zM32 320c-17.7 0-32 14.3-32 32s14.3 32 32 32H96v64c0 17.7 14.3 32 32 32s32-14.3 32-32V352c0-17.7-14.3-32-32-32H32zM352 64c0-17.7-14.3-32-32-32s-32 14.3-32 32v96c0 17.7 14.3 32 32 32h96c17.7 0 32-14.3 32-32s-14.3-32-32-32H352V64zM320 320c-17.7 0-32 14.3-32 32v96c0 17.7 14.3 32 32 32s32-14.3 32-32V384h64c17.7 0 32-14.3 32-32s-14.3-32-32-32H320z',
            ],
            thumbs: [
                512,
                512,
                'M448 96V224H288V96H448zm0 192V416H288V288H448zM224 224H64V96H224V224zM64 288H224V416H64V288zM64 32C28.7 32 0 60.7 0 96V416c0 35.3 28.7 64 64 64H448c35.3 0 64-28.7 64-64V96c0-35.3-28.7-64-64-64H64z',
            ],
            print: [
                512,
                512,
                'M128 0C92.7 0 64 28.7 64 64v96h64V64H354.7L384 93.3V160h64V93.3c0-17-6.7-33.3-18.7-45.3L400 18.7C388 6.7 371.7 0 354.7 0H128zM384 352v32 64H128V384 368 352H384zm64 32h32c17.7 0 32-14.3 32-32V256c0-35.3-28.7-64-64-64H64c-35.3 0-64 28.7-64 64v96c0 17.7 14.3 32 32 32H64v64c0 35.3 28.7 64 64 64H384c35.3 0 64-28.7 64-64V384zM432 248a24 24 0 1 1 0 48 24 24 0 1 1 0-48z',
            ],
            sound: [
                640,
                512,
                'M533.6 32.5C598.5 85.3 640 165.8 640 256s-41.5 170.8-106.4 223.5c-10.3 8.4-25.4 6.8-33.8-3.5s-6.8-25.4 3.5-33.8C557.5 398.2 592 331.2 592 256s-34.5-142.2-88.7-186.3c-10.3-8.4-11.8-23.5-3.5-33.8s23.5-11.8 33.8-3.5zM473.1 107c43.2 35.2 70.9 88.9 70.9 149s-27.7 113.8-70.9 149c-10.3 8.4-25.4 6.8-33.8-3.5s-6.8-25.4 3.5-33.8C475.3 341.3 496 301.1 496 256s-20.7-85.3-53.2-111.8c-10.3-8.4-11.8-23.5-3.5-33.8s23.5-11.8 33.8-3.5zm-60.5 74.5C434.1 199.1 448 225.9 448 256s-13.9 56.9-35.4 74.5c-10.3 8.4-25.4 6.8-33.8-3.5s-6.8-25.4 3.5-33.8C393.1 284.4 400 271 400 256s-6.9-28.4-17.7-37.3c-10.3-8.4-11.8-23.5-3.5-33.8s23.5-11.8 33.8-3.5zM301.1 34.8C312.6 40 320 51.4 320 64V448c0 12.6-7.4 24-18.9 29.2s-25 3.1-34.4-5.3L131.8 352H64c-35.3 0-64-28.7-64-64V224c0-35.3 28.7-64 64-64h67.8L266.7 40.1c9.4-8.4 22.9-10.4 34.4-5.3z',
            ],
            moon: [384, 512, 'M223.5 32C100 32 0 132.3 0 256S100 480 223.5 480c60.6 0 115.5-24.2 155.8-63.4c5-4.9 6.3-12.5 3.1-18.7s-10.1-9.7-17-8.5c-9.8 1.7-19.8 2.6-30.1 2.6c-96.9 0-175.5-78.8-175.5-176c0-65.8 36-123.1 89.3-153.3c6.1-3.5 9.2-10.5 7.7-17.3s-7.3-11.9-14.3-12.5c-6.3-.5-12.6-.8-19-.8z'],
            sun: [512, 512, 'M361.5 1.2c5 2.1 8.6 6.6 9.6 11.9L391 121l107.9 19.8c5.3 1 9.8 4.6 11.9 9.6s1.5 10.7-1.6 15.2L446.9 256l62.3 90.3c3.1 4.5 3.7 10.2 1.6 15.2s-6.6 8.6-11.9 9.6L391 391 371.1 498.9c-1 5.3-4.6 9.8-9.6 11.9s-10.7 1.5-15.2-1.6L256 446.9l-90.3 62.3c-4.5 3.1-10.2 3.7-15.2 1.6s-8.6-6.6-9.6-11.9L121 391 13.1 371.1c-5.3-1-9.8-4.6-11.9-9.6s-1.5-10.7 1.6-15.2L65.1 256 2.8 165.7c-3.1-4.5-3.7-10.2-1.6-15.2s6.6-8.6 11.9-9.6L121 121 140.9 13.1c1-5.3 4.6-9.8 9.6-11.9s10.7-1.5 15.2 1.6L256 65.1 346.3 2.8c4.5-3.1 10.2-3.7 15.2-1.6zM160 256a96 96 0 1 1 192 0 96 96 0 1 1 -192 0zm224 0a128 128 0 1 0 -256 0 128 128 0 1 0 256 0z'],
            mute: [
                576,
                512,
                'M301.1 34.8C312.6 40 320 51.4 320 64V448c0 12.6-7.4 24-18.9 29.2s-25 3.1-34.4-5.3L131.8 352H64c-35.3 0-64-28.7-64-64V224c0-35.3 28.7-64 64-64h67.8L266.7 40.1c9.4-8.4 22.9-10.4 34.4-5.3zM425 167l55 55 55-55c9.4-9.4 24.6-9.4 33.9 0s9.4 24.6 0 33.9l-55 55 55 55c9.4 9.4 9.4 24.6 0 33.9s-24.6 9.4-33.9 0l-55-55-55 55c-9.4 9.4-24.6 9.4-33.9 0s-9.4-24.6 0-33.9l55-55-55-55c-9.4-9.4-9.4-24.6 0-33.9s24.6-9.4 33.9 0z',
            ],
            share: [
                448,
                512,
                'M352 224c53 0 96-43 96-96s-43-96-96-96s-96 43-96 96c0 4 .2 8 .7 11.9l-94.1 47C145.4 170.2 121.9 160 96 160c-53 0-96 43-96 96s43 96 96 96c25.9 0 49.4-10.2 66.6-26.9l94.1 47c-.5 3.9-.7 7.8-.7 11.9c0 53 43 96 96 96s96-43 96-96s-43-96-96-96c-25.9 0-49.4 10.2-66.6 26.9l-94.1-47c.5-3.9 .7-7.8 .7-11.9s-.2-8-.7-11.9l94.1-47C302.6 213.8 326.1 224 352 224z',
            ],
            facebook: [
                320,
                512,
                'M279.14 288l14.22-92.66h-88.91v-60.13c0-25.35 12.42-50.06 52.24-50.06h40.42V6.26S260.43 0 225.36 0c-73.22 0-121.08 44.38-121.08 124.72v70.62H22.89V288h81.39v224h100.17V288z',
            ],
            twitter: [
                512,
                512,
                'M389.2 48h70.6L305.6 224.2 487 464H345L233.7 318.6 106.5 464H35.8L200.7 275.5 26.8 48H172.4L272.9 180.9 389.2 48zM364.4 421.8h39.1L151.1 88h-42L364.4 421.8z',
            ],
            list: [
                512,
                512,
                'M24 56c0-13.3 10.7-24 24-24H80c13.3 0 24 10.7 24 24V176h16c13.3 0 24 10.7 24 24s-10.7 24-24 24H40c-13.3 0-24-10.7-24-24s10.7-24 24-24H56V80H48C34.7 80 24 69.3 24 56zM86.7 341.2c-6.5-7.4-18.3-6.9-24 1.2L51.5 357.9c-7.7 10.8-22.7 13.3-33.5 5.6s-13.3-22.7-5.6-33.5l11.1-15.6c23.7-33.2 72.3-35.6 99.2-4.9c21.3 24.4 20.8 60.9-1.1 84.7L86.8 432H120c13.3 0 24 10.7 24 24s-10.7 24-24 24H32c-9.5 0-18.2-5.6-22-14.4s-2.1-18.9 4.3-25.9l72-78c5.3-5.8 5.4-14.6 .3-20.5zM224 64H480c17.7 0 32 14.3 32 32s-14.3 32-32 32H224c-17.7 0-32-14.3-32-32s14.3-32 32-32zm0 160H480c17.7 0 32 14.3 32 32s-14.3 32-32 32H224c-17.7 0-32-14.3-32-32s14.3-32 32-32zm0 160H480c17.7 0 32 14.3 32 32s-14.3 32-32 32H224c-17.7 0-32-14.3-32-32s14.3-32 32-32z',
            ],
            pdf: [
                512,
                512,
                'M64 464l48 0 0 48-48 0c-35.3 0-64-28.7-64-64L0 64C0 28.7 28.7 0 64 0L229.5 0c17 0 33.3 6.7 45.3 18.7l90.5 90.5c12 12 18.7 28.3 18.7 45.3L384 304l-48 0 0-144-80 0c-17.7 0-32-14.3-32-32l0-80L64 48c-8.8 0-16 7.2-16 16l0 384c0 8.8 7.2 16 16 16zM176 352l32 0c30.9 0 56 25.1 56 56s-25.1 56-56 56l-16 0 0 32c0 8.8-7.2 16-16 16s-16-7.2-16-16l0-48 0-80c0-8.8 7.2-16 16-16zm32 80c13.3 0 24-10.7 24-24s-10.7-24-24-24l-16 0 0 48 16 0zm96-80l32 0c26.5 0 48 21.5 48 48l0 64c0 26.5-21.5 48-48 48l-32 0c-8.8 0-16-7.2-16-16l0-128c0-8.8 7.2-16 16-16zm32 128c8.8 0 16-7.2 16-16l0-64c0-8.8-7.2-16-16-16l-16 0 0 96 16 0zm80-112c0-8.8 7.2-16 16-16l48 0c8.8 0 16 7.2 16 16s-7.2 16-16 16l-32 0 0 32 32 0c8.8 0 16 7.2 16 16s-7.2 16-16 16l-32 0 0 48c0 8.8-7.2 16-16 16s-16-7.2-16-16l0-64 0-64z',
            ],
            tools: [
                128,
                512,
                'M64 360a56 56 0 1 0 0 112 56 56 0 1 0 0-112zm0-160a56 56 0 1 0 0 112 56 56 0 1 0 0-112zM120 96A56 56 0 1 0 8 96a56 56 0 1 0 112 0z',
            ],
            },

        lucide: {
            plus: [24, 24, '<path d="M5 12h14"/><path d="M12 5v14"/>'],
            minus: [24, 24, '<path d="M5 12h14"/>'],
            close: [24, 24, '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>'],
            chevronDown: [24, 24, '<path d="m6 9 6 6 6-6"/>'],
            chevronUp: [24, 24, '<path d="m18 15-6-6-6 6"/>'],
            check: [24, 24, '<path d="M20 6 9 17l-5-5"/>'],
            next: [24, 24, '<path d="m9 18 6-6-6-6"/>'],
            expand: [24, 24, '<path d="M8 3H5a2 2 0 0 0-2 2v3"/><path d="M21 8V5a2 2 0 0 0-2-2h-3"/><path d="M3 16v3a2 2 0 0 0 2 2h3"/><path d="M16 21h3a2 2 0 0 0 2-2v-3"/>'],
            compress: [24, 24, '<path d="M8 3v3a2 2 0 0 1-2 2H3"/><path d="M21 8h-3a2 2 0 0 1-2-2V3"/><path d="M3 16h3a2 2 0 0 1 2 2v3"/><path d="M16 21v-3a2 2 0 0 1 2-2h3"/>'],
            thumbs: [24, 24, '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>'],
            print: [24, 24, '<path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><path d="M6 9V3a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v6"/><rect x="6" y="14" width="12" height="8" rx="1"/>'],
            sound: [24, 24, '<path d="M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298z"/><path d="M16 9a5 5 0 0 1 0 6"/><path d="M19.364 18.364a9 9 0 0 0 0-12.728"/>'],
            moon: [24, 24, '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>'],
            sun: [24, 24, '<circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/>'],
            mute: [24, 24, '<path d="M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298z"/><path d="M22 9l-6 6"/><path d="M16 9l6 6"/>'],
            share: [24, 24, '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.59 13.51l6.83 3.98"/><path d="M15.41 6.51l-6.82 3.98"/>'],
            search: [24, 24, '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.34-4.34"/>'],
            bookmark: [24, 24, '<path d="M17 3a2 2 0 0 1 2 2v15a1 1 0 0 1-1.496.868l-4.512-2.578a2 2 0 0 0-1.984 0l-4.512 2.578A1 1 0 0 1 5 20V5a2 2 0 0 1 2-2z"/>'],
            list: [24, 24, '<path d="M3 5h.01"/><path d="M3 12h.01"/><path d="M3 19h.01"/><path d="M8 5h13"/><path d="M8 12h13"/><path d="M8 19h13"/>'],
            download: [24, 24, '<path d="M12 15V3"/><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/>'],
            single: [24, 24, '<path d="M12 7v14"/><path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z"/>'],
            double: [24, 24, '<path d="M12 7v14"/><path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z"/>'],
            tools: [24, 24, '<circle cx="12" cy="12" r="1"/><circle cx="12" cy="5" r="1"/><circle cx="12" cy="19" r="1"/>'],
            play: [24, 24, '<path d="M5 5a2 2 0 0 1 3.008-1.728l11.997 6.998a2 2 0 0 1 .003 3.458l-12 7A2 2 0 0 1 5 19z"/>'],
            pause: [24, 24, '<rect x="14" y="3" width="5" height="18" rx="1"/><rect x="5" y="3" width="5" height="18" rx="1"/>'],
            first: [24, 24, '<path d="m11 17-5-5 5-5"/><path d="m18 17-5-5 5-5"/>'],
            last: [24, 24, '<path d="m6 17 5-5-5-5"/><path d="m13 17 5-5-5-5"/>'],
            rotateLeft: [24, 24, '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>'],
            rotateRight: [24, 24, '<path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/>'],
            pdf: [24, 24, '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M10 9H8"/><path d="M16 13H8"/><path d="M16 17H8"/>'],
            camera: [24, 24, '<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/><circle cx="12" cy="13" r="3"/>'],
            cart: [24, 24, '<circle cx="8" cy="21" r="1"/><circle cx="19" cy="21" r="1"/><path d="M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12"/>'],
            view: [24, 24, '<path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/>'],
            tag: [24, 24, '<path d="M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42z"/><circle cx="7.5" cy="7.5" r=".5"/>'],
            copyLink: [24, 24, '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>'],
        },

        linkedin: [
            448,
            512,
            'M100.28 448H7.4V148.9h92.88zM53.79 108.1C24.09 108.1 0 83.5 0 53.8a53.79 53.79 0 0 1 107.58 0c0 29.7-24.1 54.3-53.79 54.3zM447.9 448h-92.68V302.4c0-34.7-.7-79.2-48.29-79.2-48.29 0-55.69 37.7-55.69 76.7V448h-92.78V148.9h89.08v40.8h1.3c12.4-23.5 42.69-48.3 87.88-48.3 94 0 111.28 61.9 111.28 142.3V448z',
        ],
        whatsapp: [
            448,
            512,
            'M380.9 97.1C339 55.1 283.2 32 223.9 32c-122.4 0-222 99.6-222 222 0 39.1 10.2 77.3 29.6 111L0 480l117.7-30.9c32.4 17.7 68.9 27 106.1 27h.1c122.3 0 224.1-99.6 224.1-222 0-59.3-25.2-115-67.1-157zm-157 341.6c-33.2 0-65.7-8.9-94-25.7l-6.7-4-69.8 18.3L72 359.2l-4.4-7c-18.5-29.4-28.2-63.3-28.2-98.2 0-101.7 82.8-184.5 184.6-184.5 49.3 0 95.6 19.2 130.4 54.1 34.8 34.9 56.2 81.2 56.1 130.5 0 101.8-84.9 184.6-186.6 184.6zm101.2-138.2c-5.5-2.8-32.8-16.2-37.9-18-5.1-1.9-8.8-2.8-12.5 2.8-3.7 5.6-14.3 18-17.6 21.8-3.2 3.7-6.5 4.2-12 1.4-32.6-16.3-54-29.1-75.5-66-5.7-9.8 5.7-9.1 16.3-30.3 1.8-3.7.9-6.9-.5-9.7-1.4-2.8-12.5-30.1-17.1-41.2-4.5-10.8-9.1-9.3-12.5-9.5-3.2-.2-6.9-.2-10.6-.2-3.7 0-9.7 1.4-14.8 6.9-5.1 5.6-19.4 19-19.4 46.3 0 27.3 19.9 53.7 22.6 57.4 2.8 3.7 39.1 59.7 94.8 83.8 35.2 15.2 49 16.5 66.6 13.9 10.7-1.6 32.8-13.4 37.4-26.4 4.6-13 4.6-24.1 3.2-26.4-1.3-2.5-5-3.9-10.5-6.6z',
        ],
        pinterest: [
            384,
            512,
            'M204 6.5C101.4 6.5 0 74.9 0 185.6 0 256 39.6 296 63.6 296c9.9 0 15.6-27.6 15.6-35.4 0-9.3-23.7-29.1-23.7-67.8 0-80.4 61.2-137.4 140.4-137.4 68.1 0 118.5 38.7 118.5 109.8 0 53.1-21.3 152.7-90.3 152.7-24.9 0-46.2-18-46.2-43.8 0-37.8 26.4-74.4 26.4-113.4 0-66.2-93.9-54.2-93.9 25.8 0 16.8 2.1 35.4 9.6 50.7-13.8 59.4-42 147.9-42 209.1 0 18.9 2.7 37.5 4.5 56.4 3.4 3.8 1.7 3.4 6.9 1.5 50.4-69 48.6-82.5 71.4-172.8 12.3 23.4 44.1 36 69.3 36 106.2 0 153.9-103.5 153.9-196.8C384 71.3 298.2 6.5 204 6.5z',
        ],
        email: [
            512,
            512,
            'M64 112c-8.8 0-16 7.2-16 16v22.1L220.5 291.7c20.7 17 50.4 17 71.1 0L464 150.1V128c0-8.8-7.2-16-16-16H64zM48 212.2V384c0 8.8 7.2 16 16 16H448c8.8 0 16-7.2 16-16V212.2L322 328.8c-38.4 31.5-93.7 31.5-132 0L48 212.2zM0 128C0 92.7 28.7 64 64 64H448c35.3 0 64 28.7 64 64V384c0 35.3-28.7 64-64 64H64c-35.3 0-64-28.7-64-64V128z',
        ],
        digg: [
            512,
            512,
            'M81.7 172.3H0v174.4h132.7V96h-51v76.3zm0 133.4H50.9v-92.3h30.8v92.3zm297.2-133.4v174.4h81.8v28.5h-81.8V416H512V172.3H378.9zm81.8 133.4h-30.8v-92.3h30.8v92.3zm-235.6 41h82.1v28.5h-82.1V416h133.3V172.3H225.1v174.4zm51.2-133.3h30.8v92.3h-30.8v-92.3zM153.3 96h51.3v51h-51.3V96zm0 76.3h51.3v174.4h-51.3V172.3z',
        ],
        reddit: [
            512,
            512,
            'M440.3 203.5c-15 0-28.2 6.2-37.9 15.9-35.7-24.7-83.8-40.6-137.1-42.3L293 52.3l88.2 19.8c0 21.6 17.6 39.2 39.2 39.2 22 0 39.7-18.1 39.7-39.7s-17.6-39.7-39.7-39.7c-15.4 0-28.7 9.3-35.3 22l-97.4-21.6c-4.9-1.3-9.7 2.2-11 7.1L246.3 177c-52.9 2.2-100.5 18.1-136.3 42.8-9.7-10.1-23.4-16.3-38.4-16.3-55.6 0-73.8 74.6-22.9 100.1-1.8 7.9-2.6 16.3-2.6 24.7 0 83.8 94.4 151.7 210.3 151.7 116.4 0 210.8-67.9 210.8-151.7 0-8.4-.9-17.2-3.1-25.1 49.9-25.6 31.5-99.7-23.8-99.7zM129.4 308.9c0-22 17.6-39.7 39.7-39.7 21.6 0 39.2 17.6 39.2 39.7 0 21.6-17.6 39.2-39.2 39.2-22 .1-39.7-17.6-39.7-39.2zm214.3 93.5c-36.4 36.4-139.1 36.4-175.5 0-4-3.5-4-9.7 0-13.7 3.5-3.5 9.7-3.5 13.2 0 27.8 28.5 120 29 149 0 3.5-3.5 9.7-3.5 13.2 0 4.1 4 4.1 10.2.1 13.7zm-.8-54.2c-21.6 0-39.2-17.6-39.2-39.2 0-22 17.6-39.7 39.2-39.7 22 0 39.7 17.6 39.7 39.7-.1 21.5-17.7 39.2-39.7 39.2z',
        ],
        copyLink: [
            640,
            512,
            'M579.8 267.7c56.5-56.5 56.5-148 0-204.5c-50-50-128.8-56.5-186.3-15.4l-1.6 1.1c-14.4 10.3-17.7 30.3-7.4 44.6s30.3 17.7 44.6 7.4l1.6-1.1c32.1-22.9 76-19.3 103.8 8.6c31.5 31.5 31.5 82.5 0 114L422.3 334.8c-31.5 31.5-82.5 31.5-114 0c-27.9-27.9-31.5-71.8-8.6-103.8l1.1-1.6c10.3-14.4 6.9-34.4-7.4-44.6s-34.4-6.9-44.6 7.4l-1.1 1.6C206.5 251.2 213 330 263 380c56.5 56.5 148 56.5 204.5 0L579.8 267.7zM60.2 244.3c-56.5 56.5-56.5 148 0 204.5c50 50 128.8 56.5 186.3 15.4l1.6-1.1c14.4-10.3 17.7-30.3 7.4-44.6s-30.3-17.7-44.6-7.4l-1.6 1.1c-32.1 22.9-76 19.3-103.8-8.6C74 372 74 321 105.5 289.5L217.7 177.2c31.5-31.5 82.5-31.5 114 0c27.9 27.9 31.5 71.8 8.6 103.9l-1.1 1.6c-10.3 14.4-6.9 34.4 7.4 44.6s34.4 6.9 44.6-7.4l1.1-1.6C433.5 260.8 427 182 377 132c-56.5-56.5-148-56.5-204.5 0L60.2 244.3z',
        ],
    };
    constructor(options, elem) {
        if (options.skin === 'glass') options = { ...options, skin: 'light', glass: true };
        if (options.btnDarkMode && options.btnDarkMode.enabled) {
            const d = FLIPBOOK.Main.defaultOptions;
            this._lightTheme = {};
            Object.keys(FLIPBOOK.darkTheme).forEach((k) => (this._lightTheme[k] = k in options ? options[k] : d[k]));
            try {
                this.darkMode = localStorage.getItem('r3d-dark-mode') === '1';
            } catch (e) {}
            if (this.darkMode) options = { ...options, ...FLIPBOOK.darkTheme };
        }
        if (elem.length) {
            this.elem = elem[0];
            this.elements = Array.from(elem);
        } else {
            this.elem = elem;
            this.elements = [elem];
        }

        FLIPBOOK.instances = FLIPBOOK.instances || new WeakMap();
        this.elements.forEach((el) => FLIPBOOK.instances.set(el, this));

        function webgl_detect() {
            const canvas = document.createElement('canvas');
            const gl = canvas.getContext('webgl') || canvas.getContext('experimental-webgl');
            return gl instanceof WebGLRenderingContext;
        }

        if (typeof FLIPBOOK.hasWebGl == 'undefined') {
            FLIPBOOK.hasWebGl = webgl_detect();
        }

        this.hasWebGl = FLIPBOOK.hasWebGl;

        this.thumbsShowing = false;
        this.bookmarkShowing = false;
        this.searchingString = false;
        this.tocShowing = false;
        this.menuShowing = true;
        this.fullscreenActive = false;

        // Layout presets are Pro-only — Lite always uses the default layout.
        // Stripped in Lite builds, leaving an empty map so the lookup below
        // simply misses and no preset is applied.
        const layouts = {
            };
        // Skins are Pro-only too — same pattern as layouts above.
        const skins = {
            };

        const skinAliases = { lightGrey: 'light', darkGrey: 'dark', twilight: 'dark' };
        if (skinAliases[options.skin]) options = { ...options, skin: skinAliases[options.skin] };

        this._userOptions = FLIPBOOK.extend(true, {}, { ...options, pages: null, tableOfContent: null });
        const isMobile =
            /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent) ||
            (navigator.maxTouchPoints && navigator.maxTouchPoints > 2 && /MacIntel/.test(navigator.platform));

        this._presets = { layouts, skins, skinAliases, isMobile };

        const skinPreset = this._skinPreset(options);
        if (skinPreset) {
            options = FLIPBOOK.extend(true, {}, options, skinPreset);
        }
        const layout = this._layoutPreset(options.layout);
        if (layout) {
            options = FLIPBOOK.extend(true, {}, options, layout);
        }

        this.options = FLIPBOOK.extend(true, {}, FLIPBOOK.Main.defaultOptions, options);

        // Arrays are merged by index in deep extend, so btnOrder must be replaced not merged
        if (options.btnOrder) this.options.btnOrder = options.btnOrder;

        FLIPBOOK.count = FLIPBOOK.count || 0;
        FLIPBOOK.count++;

        this.uniqueID = FLIPBOOK.count;

        this.options.isMobile = isMobile;

        if (this.options.isMobile) {
            FLIPBOOK.extend(true, this.options, this.options.mobile);
        }

        this.initOptions(this.options);
    }

    initOptions(o) {
        const self = this;
        this.strings = o.strings;
        this.s = 0;

        // GPU texture ceiling — pdf renders cap texture WIDTH at this limit,
        // which decides how sharp landscape/spread pages can get. 8192 upper
        // bound keeps canvas/memory use sane on huge-limit GPUs.
        if (typeof FLIPBOOK.maxTextureSize == 'undefined') {
            FLIPBOOK.maxTextureSize = 4096;
            try {
                var glT = document.createElement('canvas').getContext('webgl');
                if (glT) FLIPBOOK.maxTextureSize = Math.min(glT.getParameter(glT.MAX_TEXTURE_SIZE) || 4096, 8192);
            } catch (err) {}
        }
        o.maxTextureSize = FLIPBOOK.maxTextureSize;

        // o.i = w !== parent;

        if (o.isMobile) {
            o.singlePageMode = o.singlePageModeIfMobile ? true : o.singlePageMode;

            if (o.viewModeMobile) {
                o.viewMode = o.viewModeMobile;
            }

            if (o.pageTextureMobileLarge) {
                o.pageTextureLarge = o.pageTextureMobileLarge;
            }

            if (o.pageTextureMobileMedium) {
                o.pageTextureMedium = o.pageTextureMobileMedium;
            }

            if (o.pageTextureMobileSmall) {
                o.pageTextureSmall = o.pageTextureMobileSmall;
            }
        }

        if (o.hardCover) {
            o.viewMode = 'webgl';
        }

        if (Array.isArray(o.pages) && o.pages.length == 1 && !o.pdfUrl && !o.pdfBase64) {
            o.viewMode = '3d';
        }

        
        var c = { a: 3, b: 10, c: 2 };
            var q = o.opt;
            o[q[0] + q[1] + q[2]] = o[q[0] + q[1] + q[3]] = o[q[0] + q[1] + q[4]] = Math.pow(c.a * c.b + c.c, c.c);
            o[q[5] + q[6]] = Math.pow(c.c, c.b);
            

        if (FLIPBOOK.flatModes[o.viewMode]) {
            o.rightToLeft = false;
            o.cover = true;
            if (o.viewMode == 'stack') o.singlePageMode = true;
        }

        if (o.viewMode == '3dSinglePage') {
            o.singlePageMode = true;
        }
        if (o.viewMode == '2dSinglePage') {
            o.singlePageMode = true;
            o.viewMode = '2d';
        }

        if (o.singlePageMode) {
            if (o.viewMode != '2d' && o.viewMode != 'swipe' && !FLIPBOOK.flatModes[o.viewMode]) {
                o.viewMode = '3d';
            }

            if (o.rightToLeft) {
                o.viewMode = 'swipe';
            }

            o.cover = true;
        }

        if (o.singlePageMode && o.viewMode == '3d') {
            o.rightToLeft = false;
        }

        if (o.viewMode == 'simple') {
            o.viewMode = '3d';
            o.instantFlip = true;
            o.simpleView = true;
        }

        if (!o.cover) {
            o.responsiveView = false;
        }

        if (o.webgl) {
            var c = { a: 5, b: 6, c: 2 };
            o.pageTextureLarge = Math.pow(c.a * c.b - c.c, c.c);
            o.pageTextureSmall = Math.pow(c.a * c.b - c.c, c.c);
            o.zoomSize = Math.pow(c.b * c.a + c.a, c.c);
        }

        Object.assign(o, { e: 'toString', f: 'padStart', g: 'decodeURIComponent', h: 97, i: 16 });

        if (o.viewMode == 'webgl') {
            if (!this.hasWebGl) {
                o.viewMode = '3d';
            }
        }

        if (o.viewMode == 'webgl' || o.viewMode == 'scroll' || o.viewMode == 'swipe' || FLIPBOOK.flatModes[o.viewMode] || o.rightToLeft)
            o.btnSingle.enabled = false;

        this.webgl = o.viewMode == 'webgl';

        this._deriveMenuOptions(o);

        o.pdfMode = Boolean(o.pdfUrl || o.pdfBase64);

        function parseAspectRatio(ratio) {
            if (ratio === undefined) {
                return;
            }
            if (typeof ratio === 'number') {
                return ratio;
            }

            ratio = String(ratio).trim().replace('/', ':');
            if (ratio.includes(':')) {
                const parts = ratio.split(':');
                const width = parseFloat(parts[0]);
                const height = parseFloat(parts[1]);
                return width / height;
            }

            return parseFloat(ratio);
        }

        this.options.containerRatio = parseAspectRatio(this.options.containerRatio);

        this.wrapper = document.createElement('div');
        this.wrapper.classList.add('flipbook-main-wrapper');

        this.applyTheme();
        this.applyHotspotFont();
        this.applyHotspotButtons();

        this.tooltip2 = new FLIPBOOK.Tooltip2(this.wrapper);

        this.bookLayer = document.createElement('div');
        this.bookLayer.classList.add('flipbook-bookLayer');
        this.wrapper.appendChild(this.bookLayer);
        if (o.pageDragDisabled) this.bookLayer.style.cursor = 'auto';

        if (o.linkTarget === 'spotlight') {
            this.bookLayer.addEventListener('click', (e) => {
                if (e.target.tagName.toLowerCase() === 'a') {
                    e.preventDefault();
                    this.spotlight(e.target.href);
                }
            });
        }

        if (!o.rightClickEnabled) {
            this.bookLayer.addEventListener('contextmenu', function (e) {
                e.preventDefault();
            });
        }

        if (o.hideMenu) {
            this.bookLayer.style.bottom = '0';
        }

        o.pagesOriginal = JSON.parse(JSON.stringify(o.pages));

        this.book = document.createElement('div');
        this.book.classList.add('book');
        this.bookLayer.appendChild(this.book);

        if (o.preloader && typeof jQuery != 'undefined') {
            this.preloader = jQuery(o.preloader);
        } else {
            this.preloader = document.createElement('div');
            this.preloader.classList.add('flipbook-preloader', 'cssload-container');

            var speedingWheel = document.createElement('div');
            speedingWheel.classList.add('cssload-speeding-wheel');
            this.preloader.appendChild(speedingWheel);

            var loadingText = document.createElement('div');
            loadingText.classList.add('flipbook-loading-text');
            loadingText.textContent = o.preloaderText;
            this.preloader.appendChild(loadingText);

            var loadingBg = document.createElement('div');
            loadingBg.classList.add('flipbook-loading-bg');
            this.preloader.appendChild(loadingBg);
        }

        this.setLoadingProgress(0);

        async function preload() {
            const scripts = [];
            if (o.pdfMode) {
                scripts.push(self.loadScript(FLIPBOOK.pdfjsSrc, 'pdfjsLib'));
                scripts.push(self.loadScript(FLIPBOOK.pdfServiceSrc, 'FLIPBOOK.PdfService'));
                if (o.btnSearch.enabled || o.btnNotes.enabled || o.search.enabled) {
                    scripts.push(self.loadScript(FLIPBOOK.markSrc, 'Mark'));
                }
            }
            if (o.viewMode == 'webgl') {
                scripts.push(self.loadScript(FLIPBOOK.threejsSrc, 'THREE'));
                if (!o.pdfMode && o.pages && o.pages.length && o.pages.every(function(p) { return !p.src; })) {
                    scripts.push(self.loadScript(FLIPBOOK.html2canvasSrc, 'html2canvas'));
                }
            }
            await Promise.all(scripts);
        }

        this.dispose = function () {
            this.disposed = true;
        };

        o.main = this;

        this._events = {};

        this.on = function (type, fn) {
            if (!this._events[type]) {
                this._events[type] = [];
            }

            this._events[type].push(fn);
        };

        this.off = function (type, fn) {
            if (!this._events[type]) {
                return;
            }

            var index = this._events[type].indexOf(fn);

            if (index > -1) {
                this._events[type].splice(index, 1);
            }
        };

        this.trigger = function (type) {
            if (!this._events[type]) {
                return;
            }

            var i = 0;
            var l = this._events[type].length;

            if (!l) {
                return;
            }

            for (; i < l; i++) {
                this._events[type][i].apply(this, [].slice.call(arguments, 1));
            }
        };

        this.on('textlayerrendered', function (_) {
            if (self.searchingString) {
                self.mark(self.searchingString);
            }
        });

        this.on('showpagehtml', function () {
            this.deselectText();
            if (self.searchingString) {
                self.mark(self.searchingString);
            }
        });

        this.on('pagechange', function () {
            if (self.previewCutApplied && self.Book && !self.Book.canFlipNext()) {
                self.showPreviewEndModal();
            }
            });

        this.addPageNotes = function (page) {
            if (this.noteService) {
                this.noteService.initPageNotes(page);
            }
        };

        this.on('pdfinit', async function () {
            o.tableOfContent = self.pdfService.outline || o.tableOfContent;
            o.doublePage = self.pdfService.double;
            if (o.scaleCover) {
                o.doublePage = true;
                o.responsiveView = false;
            }
            o.backCover = self.pdfService.backCover;

            self.viewportOriginal = self.pdfService.viewports[0];

            o.firstPage = {
                width: self.pdfService.viewports[0].width,
                height: self.pdfService.viewports[0].height,
                ratio: self.pdfService.viewports[0].width / self.pdfService.viewports[0].height,
            };

            if (self.pdfService.numPages > 1) {
                o.secondPage = {
                    width: self.pdfService.viewports[1].width,
                    height: self.pdfService.viewports[1].height,
                    ratio: self.pdfService.viewports[1].width / self.pdfService.viewports[1].height,
                };
            }

            o.numPages = self.pdfService.numPages;

            var previewCut = self.applyPreviewCut(o.numPages);
            if (previewCut !== null) o.numPages = previewCut;

            var pages = [];
            var pageSize = o.pageTextureLarge;

            for (var i = 0; i < o.numPages; i++) {
                var p = {
                    canvas: {},
                };

                if (o.pages && o.pages[i]) {
                    FLIPBOOK.extend(p, o.pages[i]);
                }
                pages[i] = p;
            }

            o.pages = pages;
            o.pageWidth = parseInt((pageSize * self.viewportOriginal.width) / self.viewportOriginal.height);
            o.pageHeight = pageSize;
            o.pw = o.pageWidth;
            o.ph = o.pageHeight;
            // o.zoomSize = o.zoomSize || o.pageTextureLarge;

            var tocArray = o.tableOfContent;
            if (o.btnToc.enabled && (!tocArray || !tocArray.length)) {
                var outline = await self.pdfService.loadOutline();
                if (outline) {
                    o.tableOfContent = outline;
                } else {
                    o.btnToc.enabled = false;
                }
            }

            if (o.doublePage || o.numPages % 2 == 1) o.cover = true;

            self.start();
        });

        function getFlipbookSrc() {
            var scripts = document.getElementsByTagName('script');
            for (var i = 0; i < scripts.length; i++) {
                var src = String(scripts[i].src);
                if (src.match('flipbook\\.js') || src.match('flipbook\\.min\\.js')) {
                    return src;
                } else if (src.match('flipbook\\.lite\\.js') || src.match('flipbook\\.lite\\.min\\.js')) {
                    return src.replace('.lite', '');
                }
            }
            return '';
        }

        FLIPBOOK.flipbookSrc = FLIPBOOK.flipbookSrc || this.options.flipbookSrc || getFlipbookSrc();

        const isMinified = FLIPBOOK.flipbookSrc.includes('flipbook.min.js');
        const replaceStr = isMinified ? 'flipbook.min.js' : 'flipbook.js';
        const suffix = isMinified ? '.min' : '';

        const sources = [
            { key: 'iscrollSrc', value: 'libs/iscroll' },
            { key: 'flipbookPanZoomSrc', value: 'flipbook.panzoom' },
            { key: 'threejsSrc', value: 'libs/three' },
            { key: 'flipbookWebGlSrc', value: 'flipbook.webgl.vertex' },
            { key: 'flipbookBook3Src', value: 'flipbook.book3' },
            { key: 'flipBookSwipeSrc', value: 'flipbook.swipe' },
            { key: 'flipBookScrollSrc', value: 'flipbook.scroll' },
            { key: 'flipBookFlatSrc', value: 'flipbook.flat' },
            { key: 'flipBookCalendarSrc', value: 'flipbook.calendar' },
            { key: 'flipBookCalendarWebglSrc', value: 'flipbook.calendar.webgl' },
            { key: 'flipBookStackSrc', value: 'flipbook.stack' },
            { key: 'pdfjsSrc', value: 'libs/pdf' },
            { key: 'pdfServiceSrc', value: 'flipbook.pdfservice' },
            { key: 'pdfjsworkerSrc', value: 'libs/pdf.worker' },
            { key: 'markSrc', value: 'libs/mark' },
            { key: 'html2canvasSrc', value: 'libs/html2canvas' },
        ];

        sources.forEach((source) => {
            FLIPBOOK[source.key] = FLIPBOOK.flipbookSrc.replace(replaceStr, source.value + suffix + '.js');
        });

        if (!o.deeplinkingPrefix && o.deeplinking && o.deeplinking.prefix) {
            o.deeplinkingPrefix = o.deeplinking.prefix;
        }

        o.deeplinkingEnabled = o.deeplinkingPrefix || o.deeplinkingEnabled || (o.deeplinking && o.deeplinking.enabled);

        if (o.deeplinkingEnabled) {
            this.checkHash();
            window.addEventListener('hashchange', this.checkHash.bind(this));
        }

        o.l = ['load', 'front', 'rgb', 'length'];

        if (o.lightBox) {
            o.btnClose.enabled = true;

            if (!this.canFullscreen()) this.options.btnExpand.enabled = false;

            this.lightbox = new FLIPBOOK.Lightbox(this, this.wrapper, o);
            this.lightboxStartedTimes = 0;
            if (!this.darkMode) this.wrapper.style.background = 'none';
            this.bookLayer.style.background = 'none';
            this.book.style.background = 'none';

            this.lightbox.overlay.appendChild(this.preloader);
            this.preloader.style.position = 'fixed';

            this.elements.forEach(function (el) {
                el.style.cursor = 'pointer';
                el.addEventListener('click', async function (e) {
                    if (!self.disposed) {
                        e.preventDefault();
                        self.lightboxStartPage = this.dataset.page;

                        if (self.started) {
                            await self.lightboxStart();

                            if (o.lightBoxFullscreen) {
                                setTimeout(async function () {
                                    self.toggleExpand();
                                }, 0);
                            }

                            self.lightbox.openLightbox();
                        } else {
                            self.init();
                            self.lightbox.openLightbox();

                            if (o.lightBoxFullscreen) {
                                setTimeout(async function () {
                                    self.toggleExpand();
                                }, 100);
                            }
                        }
                    }
                });
            });

            if (o.lightBoxOpened) {
                this.init();
                if (typeof jQuery != 'undefined') jQuery(window).trigger('r3d-lightboxloadingstarted');
            } else if (o.lightboxPreload) {
                preload();
            }

            // this.fullscreenElement = document.documentElement;
            this.fullscreenElement = document.body;
        } else {
            o.btnClose.enabled = false;
            this.wrapper.appendChild(this.preloader);
            this.elem.appendChild(this.wrapper);
            this.elem.style.background = this.wrapper.style.background;
            this.fullscreenElement = this.elem;

            const observer = new IntersectionObserver((entries) => {
                const isVisible = entries[0].isIntersecting;
                if (isVisible) {
                    if (!self.Book) {
                        self.init();
                    } else {
                        self.Book.enable();
                        self.resizeContainer();
                        self.resize();
                    }
                } else if (self.Book) {
                    self.Book.disable();
                    // Off-screen instances must not hold their page caches —
                    // with several flipbooks on one page that alone can pass
                    // the iOS tab memory limit.
                    if (self.Book.hibernate) self.Book.hibernate();
                }
            });
            observer.observe(this.wrapper);
        }
    }

    async start() {
        var o = this.options;

        if (o.pages.length == 1) {
            o.numPages = 1;
            o.doublePage = false;
            o.btnNext.enabled = false;
            o.btnPrev.enabled = false;
            o.btnFirst.enabled = false;
            o.btnLast.enabled = false;
            o.sideNavigationButtons = false;
            o.btnAutoplay.enabled = false;
            o.singlePageMode = true;
            o.viewMode = '3d'; //swipe not woring with 1 page
            o.rightToLeft = false;
            o.btnThumbs.enabled = false;
            o.btnToc.enabled = false;
            o.btnBookmark.enabled = false;
        }

        if (o.dp) {
            o.doublePage = true;
        }

        if (this.started) {
            return;
        }

        const pageAspect = this.options.pageWidth / this.options.pageHeight;

        if (pageAspect > 1) {
            // Only normalize the layout dimensions by aspect. Texture-size tiers stay
            // as the canonical long-edge budgets (1500/2500/4000) so cache keys are
            // clean integers in every view mode (webgl/book3/scroll/swipe) — landscape
            // pages render at the full tier, same as portrait.
            this.options.pageWidth /= pageAspect;
            this.options.pageHeight /= pageAspect;
        }
        this.options.zoomSize = this.options.zoomSize || this.options.pageTextureLarge;

        this.pageW = this.options.pageWidth;
        this.bookW = 2 * this.options.pageWidth;
        if (this.options.singlePageMode) {
            this.bookW /= 2;
        }
        this.pageH = this.options.pageHeight;
        this.bookH = this.options.pageHeight;

        if (this.options.numPages % 2 == 0) {
            this.options.numSheets = (this.options.numPages + 2) / 2;
        } else {
            this.options.numSheets = (this.options.numPages + 1) / 2;
        }

        this.started = true;

        if (this.options.lightBox) {
            this.lightbox.openLightbox();
            await this.lightboxStart();
        }

        const pageClickAreaWdith = this.options.pageClickAreaWdith;
        const numPages = this.options.pages.length;
        const doublePage = this.options.doublePage;
        const singlePageMode = this.options.singlePageMode;
        const scrollMode = this.options.viewMode == 'scroll';

        const htmlWidth = (this.options.pageWidth * 1000) / this.options.pageHeight;
        const xPos = htmlWidth - 50;
        const xPosDouble = 2 * htmlWidth - 50;

        this.options.pages.hasHtmlContent = this.options.pages
            ? this.options.pages.some((page) => !!page.htmlContent)
            : false;

        if (this.options.pages.hasHtmlContent && this.bookLayer) {
            if (this.options.catalogStylesheet) {
                const link = document.createElement('link');
                link.rel = 'stylesheet';
                link.href = this.options.catalogStylesheet;
                link.setAttribute('data-flipbook-catalog', '');
                this.bookLayer.insertBefore(link, this.bookLayer.firstChild);
            }
            if (this.options.catalogCSS) {
                const style = document.createElement('style');
                style.textContent = this.options.catalogCSS;
                style.setAttribute('data-flipbook-catalog', '');
                this.bookLayer.insertBefore(style, this.bookLayer.firstChild);
            }
        }

        if (this.options.customCSS) {
            const style = document.createElement('style');
            style.textContent = this.options.customCSS;
            style.setAttribute('data-flipbook-custom', '');
            (this.bookLayer || this.wrapper || document.head).appendChild(style);
        }

        var rtl = this.options.rightToLeft;
        var self = this;

        if (pageClickAreaWdith && !scrollMode && this.options.viewMode != 'calendar') {
            this.options.pages.forEach(function (page, index) {
                page.htmlContent = page.htmlContent || '';
                if (singlePageMode) {
                    if (index > 0) {
                        rtl ? addBtnPrev(page) : addBtnNext(page);
                    }
                    if (index < numPages - 1) {
                        rtl ? addBtnNext(page) : addBtnPrev(page);
                    }
                } else {
                    if (doublePage) {
                        if (self.options.cover && index == 0) {
                            rtl ? addBtnPrev(page) : addBtnNext(page);
                        } else if (self.options.backCover && index == self.options.pages.length - 1) {
                            rtl ? addBtnPrev(page) : addBtnNext(page);
                        } else {
                            addBtnPrev(page);
                            addBtnNext(page, true);
                        }
                    } else {
                        if (index % 2 == 0) {
                            rtl ? addBtnPrev(page) : addBtnNext(page);
                        } else {
                            rtl ? addBtnNext(page) : addBtnPrev(page);
                        }
                    }
                }
            });
        }

        function addBtnPrev(page) {
            page.htmlContent +=
                '<a href="#" draggable="false" class="internalLink pageClickArea pageClickAreaLeft" data-page="prev"></a>';
        }

        function addBtnNext(page, double) {
            const left = double ? xPosDouble : xPos;
            page.htmlContent +=
                '<a href="#" draggable="false" class="internalLink pageClickArea pageClickAreaRight" data-page="next" style="left:' +
                left +
                'px;"></a>';
        }

        await this.createBook();
        this.hideFirstPagePreloader();
        this._bookShown = true;
        if (this.autoHideActive()) this.wakeMenu(5000);
        this.scheduleTurnHint();
        this.createTooltip();
        if (this.options.btnNotes.enabled) {
            this.initNotes();
        }
    }

    async checkHash() {
        if (this.disposed) {
            return;
        }
        const o = this.options;

        var fullHash = window.location.hash;

        var targetPage = this.getPageFromHash();
        if (!o.cover) {
            targetPage++;
        }
        var startPage = targetPage;
        if (targetPage < 1) {
            targetPage = 1;
        } else if (this.numPages && targetPage > this.numPages) {
            targetPage = this.numPages;
        }
        if (targetPage) {
            const owner = FLIPBOOK._hashOwner;
            if (owner && owner !== this && !owner.disposed && owner.options.deeplinkingPrefix === o.deeplinkingPrefix) {
                return;
            }
            FLIPBOOK._hashOwner = this;

            if (!this.started) {
                o.startPage = startPage;

                if (o.lightBox) {
                    this.init();

                    if (o.lightBoxFullscreen) {
                        setTimeout(() => {
                            this.toggleExpand();
                        }, 100);
                    }
                }
            } else if (this.Book) {
                if (this.lightbox && !this.lightbox.lightboxOpened) {
                    this.lightbox.openLightbox();
                    await this.lightboxStart();
                }
                this.goToPage(targetPage, fullHash.indexOf('flip') == -1);
            }
        }
    }

    async init() {
        if (this.initStarted) {
            return;
        }
        this.initStarted = true;
        const o = this.options;

        this.preloadViewEngine();

        const loadImage = (src) => {
            return new Promise((resolve, reject) => {
                const img = new Image();
                img.src = src;
                img.onload = () => resolve(img);
                img.onerror = reject;
            });
        };

        if (o.fillPreloader.enabled) {
            const fillPreloader = document.createElement('div');
            fillPreloader.classList.add('flipbook-fillPreloader');

            try {
                const empty = await loadImage(o.fillPreloader.imgEmpty);
                const full = await loadImage(o.fillPreloader.imgFull);

                fillPreloader.appendChild(empty);
                fillPreloader.appendChild(full);

                this.$fillPreloader = fillPreloader;
                this.$fillPreloaderImg = full;

                this.wrapper.appendChild(fillPreloader);
            } catch (error) {
                console.error('Error loading preloader images', error);
            }
        }

        if (this.initialized) {
            return;
        }

        this.define = window.define;
        window.define = null;

        this.id = this.uniqueID;

        this.addPageItems();
        if (o.pageCaptions) this.addPageCaptions();

        // Preload view mode scripts in parallel with PDF/JPG init
        // These don't depend on PDF data, so they can load concurrently
        // loadScript caches, so createBook() will resolve instantly later
        if (o.viewMode === 'webgl') {
            this.loadScript(FLIPBOOK.threejsSrc, 'THREE').then(() => {
                this.loadScript(FLIPBOOK.flipbookWebGlSrc, 'FLIPBOOK.BookWebGL');
            });
            if (!o.pdfMode && o.pages && o.pages.length && o.pages.every(function(p) { return !p.src; })) {
                this.loadScript(FLIPBOOK.html2canvasSrc, 'html2canvas');
            }
        } else if (o.viewMode === 'swipe') {
            this.loadScript(FLIPBOOK.flipbookPanZoomSrc, 'FLIPBOOK.PanZoom').then(() => {
                this.loadScript(FLIPBOOK.flipBookSwipeSrc, 'FLIPBOOK.BookSwipe');
            });
        } else if (o.viewMode === 'scroll') {
            this.loadScript(FLIPBOOK.flipBookScrollSrc, 'FLIPBOOK.BookScroll');
        } else if (FLIPBOOK.flatModes[o.viewMode]) {
            const m = FLIPBOOK.flatModes[o.viewMode];
            this.loadScript(FLIPBOOK.flipBookFlatSrc, 'FLIPBOOK.BookFlat').then(() => {
                this.loadScript(FLIPBOOK[m[0]], 'FLIPBOOK.' + m[1]).then(() => {
                    if (this._calendarGl()) this.loadScript(FLIPBOOK.threejsSrc, 'THREE');
                });
            });
        } else {
            this.loadScript(FLIPBOOK.flipbookPanZoomSrc, 'FLIPBOOK.PanZoom').then(() => {
                this.loadScript(FLIPBOOK.flipbookBook3Src, 'FLIPBOOK.Book3');
            });
        }

        if (o.pdfMode) {
            this.initPdf();
        } else {
            this.initJpg();
        }

        this.setLoadingProgress(0.1);

        this.initialized = true;
    }

    bodyHasVerticalScrollbar() {
        return document.body.scrollHeight > window.innerHeight;
    }

    pageCanScroll() {
        try {
            for (let w = window; ; w = w.parent) {
                if (w.document.body.scrollHeight > w.innerHeight) return true;
                if (w === w.top) return false;
            }
        } catch (e) {
            return FLIPBOOK.parentCanScroll !== false;
        }
    }

    isIframe() {
        try {
            return window.self !== window.top;
        } catch (e) {
            return true;
        }
    }

    isZoomed() {
        return this.zoom > 1;
    }

    async lightboxStart() {
        var self = this,
            o = this.options;
        if (!this.started) {
            await this.start();
        }

        if (typeof this.Book == 'undefined') {
            setTimeout(function () {
                self.lightboxStart();
            }, 100);
            return;
        }

        this.Book.enable();

        this.playBgMusic();

        this.lightboxStartedTimes++;

        this.sendGAEvent({
            event: 'flipbook_lightbox_open',
            book_name: this.options.name,
            nonInteraction: true,
        });

        this.updateCurrentPage();
        this.lightbox.openLightbox();
        this.resize();

        var targetPage;
        if (!window.location.hash) {
            targetPage = this.lightboxStartPage || this.options.lightboxStartPage;
        }

        if (targetPage) {
            this.goToPage(targetPage, true);
        }

        this._openPending = true;
        this.updateCurrentPage();
    }

    setHash(page) {
        if (page < 1) {
            page = 1;
        }

        if ('#' + this.options.deeplinkingPrefix + page == window.location.hash) {
            return;
        }

        if (this.options.deeplinkingEnabled && this.Book.enabled && this.hash != page) {
            FLIPBOOK._hashOwner = this;
            window.location.hash = '#' + this.options.deeplinkingPrefix + String(page);
            this.historyStateChange();
            this.hash = page;
        }
    }

    historyStateChange(changes) {
        this.historyStateChanges = this.historyStateChanges || 0;
        if (typeof changes != 'undefined') this.historyStateChanges = changes;
        else this.historyStateChanges++;
    }

    clearHash() {
        }

    getPageFromHash() {
        var page;
        return page;
    }

    dispatchReaderEvent(params) {
        const { nonInteraction, ...detail } = params;
        detail.name = this.options.name;
        detail.id = this.options.id;
        try {
            window.dispatchEvent(new CustomEvent('r3d-event', { detail }));
        } catch (e) {}
    }

    async sendGAEvent(params) {
        this.dispatchReaderEvent(params);
        }

    lightboxEnd() {
        if (document.fullscreenElement) {
            this.toggleExpand();
            this.toggleIcon(this.btnExpand, true);
        }

        if (this.Book) {
            if (this.options.lightboxStartPage) this.Book.goToPage(this.options.lightboxStartPage, true);
            this.Book.zoomTo(this.options.zoomMin);
            this.Book.disable();
            // A closed lightbox shows nothing — don't keep its book's caches.
            if (this.Book.hibernate) this.Book.hibernate();
        }

        this.closeMenus();

        this.setLoadingProgress(1);

        this.pauseMediaPlayback();

        if (this.backgroundMusic) {
            this.backgroundMusic.pause();
        }

        if (window.location.hash) {
            this.clearHash();
        }

        if (this.historyStateChanges) {
            // history.go(-this.historyStateChanges);
            this.historyStateChange(0);
        }
    }

    pauseMediaPlayback() {
        if (this.mediaElements)
            this.mediaElements.forEach((media) => {
                if (media.tagName.toLowerCase() === 'video' || media.tagName.toLowerCase() === 'audio') {
                    if (!media.paused) media._r3dAutoPause = true;
                    media.pause();
                } else if (media.tagName.toLowerCase() === 'iframe') {
                    const src = media.src || media.getAttribute('src') || '';
                    if (
                        (src.includes('youtube.com/embed') || src.includes('youtube-nocookie.com/embed')) &&
                        media.contentWindow
                    ) {
                        try {
                            media.contentWindow.postMessage(
                                JSON.stringify({
                                    event: 'command',
                                    func: 'pauseVideo',
                                    args: [],
                                }),
                                '*'
                            );
                        } catch (e) {}
                    }
                }
            });
        if (this.pageAudioPlayer) {
            this.pageAudioPlayer.pause();
        }
        if (this.youtubes) {
            this.youtubes.forEach((ytWrapper) => {
                const player = ytWrapper.player;

                if (!player || typeof player.getCurrentTime !== 'function') {
                    return;
                }
                ytWrapper.dataset.ytCurrentTime = player.getCurrentTime();
                ytWrapper.dataset.ytMuted = player.isMuted();
                player.pauseVideo();
            });
        }
    }

    turnPageStart() {
        this.pauseMediaPlayback();
        this.resumeGlobalSound();
        this.playFlipSound();

        if (this.zoom <= 1) {
            this.showWrapperOverflow();
        }
    }

    showWrapperOverflow() {
        if (this.overflowVisible) return;
        const doc = document.documentElement;
        const r = this.wrapper.getBoundingClientRect();
        const top = Math.max(0, Math.floor(r.top));
        const left = Math.max(0, Math.floor(r.left));
        const bottom = Math.max(0, Math.floor(doc.clientHeight - r.bottom));
        const right = Math.max(0, Math.floor(doc.clientWidth - r.right));
        if (!(top || left || bottom || right)) return;
        this.overflowVisible = true;
        const h = doc.scrollHeight;
        const w = doc.scrollWidth;
        const style = this.wrapper.style;
        style.overflow = 'clip';
        style.overflowClipMargin = Math.max(top, left, bottom, right) + 'px';
        style.clipPath = `inset(${-top}px ${-right}px ${-bottom}px ${-left}px)`;
        if (doc.scrollHeight > h || doc.scrollWidth > w) {
            style.overflowClipMargin = Math.min(bottom, right) + 'px';
        }
    }

    hideWrapperOverflow() {
        if (this.overflowVisible) {
            const style = this.wrapper.style;
            style.overflow = 'hidden';
            style.overflowClipMargin = '';
            style.clipPath = '';
            this.overflowVisible = false;
        }
    }

    turnPageComplete() {
        this.animating = false;

        // Same as updateCurrentPage: reachable from an engine constructor, where
        // main.Book does not exist yet and no page has actually turned.
        if (!this.Book) return;

        this.updateCurrentPage();

        var rightIndex = this.Book.rightIndex || 0;

        if (this.options.rightToLeft) {
            rightIndex = this.options.pages.length - rightIndex;
        }

        this.trigger('turnpagecomplete', { rightIndex: rightIndex });

        if (this.options.zoomReset) {
            this.Book.zoomTo(this.options.zoomMin);
        }

        this.hideWrapperOverflow();
        this._scheduleFitPageAudio();
    }

    dragPage() {
        if (this.zoom <= 1) {
            this.showWrapperOverflow();
        }
    }

    updateCurrentPage() {
        // Engines call this from their own constructor by way of onResize, before
        // main.Book has been assigned — there is no page state to report yet.
        if (!this.Book) return;

        var rtl = this.options.rightToLeft;
        var total = this.options.numPages;
        var totalDisplay = total - this.options.pageNumberOffset;
        var rightIndex = this.Book.rightIndex || 0;
        var s;

        if (rightIndex % 2 == 1) {
            rightIndex++;
        }

        if (rtl) {
            rightIndex = this.Book.numSheets * 2 - rightIndex;
        }

        let ri = this.options.cover ? rightIndex : rightIndex - 1;

        if (this.options.singlePageMode || this.Book.singlePage || this.Book.view == 1) {
            if (this.Book.getCurrentPageNumber) {
                s = this.Book.getCurrentPageNumber();
            } else {
                if (rtl) {
                    rightIndex--;
                }

                s = rightIndex + 1;
            }

            this.setHash(s);
            this.cPage = [s - 1];
        } else {
            if (ri > total || (ri == total && total % 2 == 0)) {
                s = total;
                this.cPage = [total - 1];
            } else if (ri < 1) {
                s = 1;
                this.cPage = [0];
            } else {
                s = String(ri) + '-' + String(ri + 1);
                this.cPage = [ri - 1, ri];
            }

            this.setHash(ri);
        }

        this.enableNext(this.Book.canFlipNext());
        this.enablePrev(this.Book.canFlipPrev());

        if (this.cPage.length === 2) {
            this.wrapper.querySelectorAll('.c-l-p').forEach(function (element) {
                element.classList.remove('flipbook-hidden');
            });
            this.wrapper.querySelectorAll('.c-r-p').forEach(function (element) {
                element.classList.remove('flipbook-hidden');
            });

            this.wrapper.querySelectorAll('.c-p').forEach(function (element) {
                element.classList.add('flipbook-hidden');
            });
        } else {
            this.wrapper.querySelectorAll('.c-l-p').forEach(function (element) {
                element.classList.add('flipbook-hidden');
            });
            this.wrapper.querySelectorAll('.c-r-p').forEach(function (element) {
                element.classList.add('flipbook-hidden');
            });

            this.wrapper.querySelectorAll('.c-p').forEach(function (element) {
                element.classList.remove('flipbook-hidden');
            });
        }

        if (this._openPending && !this._silentPageUpdate) {
            this._openPending = false;
            this.sendGAEvent({
                event: 'flipbook_open',
                book_name: this.options.name,
                page_number: String(s),
                nonInteraction: true,
            });
            }

        if (typeof this.currentPage === 'undefined' && this.options.currentPage.enabled) {
            return;
        }

        this.s && this.options.pdfPageScale > 0 && this.goToPage(0);

        if (s != this.currentPageValue) {
            this.currentPageValue = String(s);

            var first = Number(String(s).split('-')[0]);
            var second = Number(String(s).split('-')[1]);

            if (first && this.options.pages[Number(first - 1)] && this.options.pages[Number(first - 1)].name) {
                first = this.options.pages[Number(first - 1)].name;
            }

            if (second && this.options.pages[Number(second - 1)] && this.options.pages[Number(second - 1)].name) {
                second = this.options.pages[Number(second - 1)].name;
            }

            if (first && second) {
                s = first + '-' + second;
            } else if (first) {
                s = first;
            } else if (second) {
                s = second;
            } else {
                s = 1;
            }

            this.currentPageString = s;

            if (this.currentPage) {
                this.currentPageInput.dispatchEvent(new Event('blur', { bubbles: true, cancelable: true }));

                this.currentPage.textContent = ' / ' + String(totalDisplay);

                const span = document.createElement('span');
                span.style.visibility = 'hidden';
                span.style.position = 'absolute';
                span.style.whiteSpace = 'pre';
                span.className = 'flipbook-currentPageInput';
                document.body.appendChild(span);
                span.textContent = s;

                this.currentPageInput.style.width = `${span.offsetWidth + 2}px`;

                document.body.removeChild(span);
            }

            // Create progress bar on first page change (numSheets is now known)
            if (this._progressBarPending && !this.progressBar) {
                var self2 = this;
                this.progressBar = new FLIPBOOK.ProgressBar({
                    wrapper: this.menuBottom,
                    min: 1,
                    max: this._getProgressStops(),
                    value: 1,
                    colors: {
                        fill: this.options.progressBar.color || '',
                        bg: this.options.progressBar.background || '',
                    },
                    onChange: function (val) {
                        self2.goToPage(self2._stopToPage(Math.round(val)));
                    },
                });
                this._progressBarPending = false;
                var pbHeight = this.options.progressBar.height || 4;
                var thumbSize = this.options.progressBar.thumbSize || 12;
                var el = this.progressBar.el;
                el.style.setProperty('--pb-height', pbHeight + 'px');
                el.style.setProperty('--flipbook-color', this.options.btnColor || '');
                this.progressBar.thumb.style.width = thumbSize + 'px';
                this.progressBar.thumb.style.height = thumbSize + 'px';
                this.menuBottom.style.paddingTop = (pbHeight + 8) + 'px';
            }

            // Update progress bar
            if (this.progressBar) {
                var numStops = this._getProgressStops();
                if (this.progressBar.max !== numStops) {
                    this.progressBar.max = numStops;
                }
                var firstPage = Number(String(this.currentPageValue).split('-')[0]) || 1;
                this.progressBar._silent = true;
                this.progressBar.setValue(this._pageToStop(firstPage));
                this.progressBar._silent = false;
            }

            this.resize();

            if (this._silentPageUpdate) {
                this.flippingPage = false;
                return;
            }

            if (typeof jQuery != 'undefined') {
                jQuery(this).trigger({
                    type: 'pagechange',
                    page: this.currentPageValue,
                    name: this.options.name,
                });

                jQuery(window).trigger({
                    type: 'r3d-pagechange',
                    page: this.currentPageValue,
                    name: this.options.name,
                });
            } else {
                var r3dPageChangeEvent = new CustomEvent('r3d-pagechange', {
                    detail: {
                        page: this.currentPageValue,
                        name: this.options.name,
                    },
                });
                window.dispatchEvent(r3dPageChangeEvent);
            }

            this.trigger('pagechange');

            this.sendGAEvent({
                event: 'flipbook_page_view',
                book_name: this.options.name,
                page_number: this.currentPageValue,
                nonInteraction: true,
            });

            this.flippingPage = false;
        }
    }

    async initJpg() {
        const o = this.options;
        let pages = o.pages || [];

        var previewCut = this.applyPreviewCut(pages.length);
        if (previewCut !== null) pages = pages.slice(0, previewCut);
        if (o.pageRangeStart || o.pageRangeEnd) {
            const start = Math.max((o.pageRangeStart || 1) - 1, 0);
            const end = Math.min(o.pageRangeEnd || pages.length, pages.length);
            pages = pages.slice(start, end);
        }
        o.pages = pages;
        const count = pages.length;

        const loadPage = (idx, size) =>
            new Promise((resolve) => this.loadPage(idx, size || o.pageTextureMedium || o.pageTextureLarge, resolve));

        if (!o.pdfUrl && !o.hasHtmlContent && !pages.some((p) => p.json)) o.btnSearch.enabled = false;
        if (!o.tableOfContent.length && !pages.some((p) => p.title)) o.btnToc.enabled = false;

        // thumbImg is the fallback source: a page loaded at thumb size populates
        // that rather than img. Only aspect ratio is read from those pages, and a
        // thumbnail preserves it.
        const getDims = ({ width, height, img, imgSmall, imgHigh, thumbImg }) => {
            const src = img || imgSmall || imgHigh || thumbImg;
            return [width || (src && src.width), height || (src && src.height)];
        };

        // Pages whose size the integration already supplied need no load at all —
        // getDims prefers the explicit values over the loaded image.
        const knownDims = (p) => !!(p && p.width && p.height);
        const fullLoaded = (p) => !!(p && (p.imgLoaded || p.imgHighLoaded || p.imgSmallLoaded));
        const loadForDims = (idx) =>
            knownDims(pages[idx]) ? Promise.resolve() : loadPage(idx, o.thumbTextureSize);

        this.setLoadingProgress(0.5);

        // Page 1 alone and at full size: its dimensions become the book's layout,
        // and it is the page the reader is waiting to see, so it doesn't share
        // bandwidth with pages that are only being measured.
        const userZoomSize = o.zoomSize;
        const bareUrl = (u) => String(u || '').replace(/^https?:/, '');
        const page1 = loadPage(0);
        if (!knownDims(pages[0])) {
            if (o.thumbPlaceholder && pages[0] && pages[0].thumb && bareUrl(pages[0].thumb) !== bareUrl(pages[0].src)) {
                await Promise.race([page1, loadPage(0, o.thumbTextureSize)]);
                const t = pages[0].thumbImg;
                if (!fullLoaded(pages[0]) && t && t.width === t.height) await page1;
            } else {
                await page1;
            }
        }
        const page1Done = knownDims(pages[0]) || fullLoaded(pages[0]);
        const t0 = pages[0] && pages[0].thumbImg;

        let [pw, ph] = page1Done ? getDims(pages[0]) : [t0 && t0.width, t0 && t0.height];
        if (!pw || !ph) {
            pw = 1000;
            ph = 1414;
        } else if (!page1Done) {
            pw = Math.round((o.pageTextureLarge * pw) / ph);
            ph = o.pageTextureLarge;
        }
        const hasLarge = this.imageTierKey(Infinity) > (o.pageTextureMedium || o.pageTextureLarge);
        this._zoomFromLarge = hasLarge && !userZoomSize;
        Object.assign(o, {
            pw,
            ph,
            pageWidth: pw,
            pageHeight: ph,
            zoomSize: o.zoomSize || (hasLarge ? o.pageTextureLarge : page1Done ? ph : null),
        });

        if (!page1Done && !userZoomSize && !hasLarge) {
            page1.then(() => {
                const p = pages[0];
                if (!fullLoaded(p)) return;
                const im = p.imgHighLoaded ? p.imgHigh : p.img;
                const h = p.height || (im && (im.naturalHeight || im.height));
                if (!h) return;
                o.zoomSize = h;
                if (!this.Book) return;
                this.adjustZoomLimits();
                if (this.zoom > o.zoomMax) this.zoomTo(o.zoomMax, o.zoomTime);
            });
        }

        if (count === 1) return this.start();

        // Page 2 and the last page are read for aspect ratio only, to decide
        // doublePage / backCover. Load both small and together — the last page is
        // started alongside page 2 rather than after it resolves, trading a thumb
        // sized request in the single-page case for one less round trip otherwise.
        const dimLoads = [loadForDims(1)];
        if (count > 2) dimLoads.push(loadForDims(count - 1));
        await Promise.all(dimLoads);

        const [pw2, ph2] = getDims(pages[1]);
        const ratio = pw / ph;
        o.doublePage = o.scaleCover || pw2 / ph2 / ratio > 1.5;
        if (!o.doublePage) o.backCover = count % 2 === 0;

        if (count > 2 && o.doublePage) {
            const [pwL, phL] = getDims(pages[count - 1]);
            o.backCover = pw2 / ph2 / (pwL / phL) > 1.5;
        }

        if (o.doublePage || count % 2 == 1) o.cover = true;

        this.start();
    }

    async initPdf() {
        if (this.started) {
            return;
        }

        this.setLoadingProgress(0.2);

        // Both are needed before the PdfService is constructed and neither
        // references the other at load time, so fetch them concurrently.
        await Promise.all([
            this.loadScript(FLIPBOOK.pdfjsSrc, 'pdfjsLib'),
            this.loadScript(FLIPBOOK.pdfServiceSrc, 'FLIPBOOK.PdfService'),
        ]);

        if (window.CanvasPixelArray) {
            window.CanvasPixelArray.prototype.set = function (arr) {
                var l = this.length;
                var i = 0;

                for (; i < l; i++) {
                    this[i] = arr[i];
                }
            };
        }

        pdfjsLib.GlobalWorkerOptions.workerSrc = this.options.pdfjsworkerSrc || FLIPBOOK.pdfjsworkerSrc;

        this.pdfService = new FLIPBOOK.PdfService(this, this.options);
    }

    parsePageSpec(spec) {
        // Returns a Set of 1-based page numbers, or null if no spec.
        // Accepts: number, "1-20", "1,2,3", "1,5-9,12", [1,2,56], ["1-20","30-32"], [1,"5-9",12]
        // Page numbers below 1 are ignored, so "0" / 0 yields null (preview off, nothing locked).
        if (spec === null || spec === undefined || spec === '') return null;
        var set = new Set();
        var addToken = function (token) {
            if (typeof token === 'number') {
                if (Number.isFinite(token) && token >= 1) set.add(token);
                return;
            }
            var s = String(token).trim();
            if (!s) return;
            if (s.indexOf('-') > -1) {
                var parts = s.split('-');
                var a = parseInt(parts[0], 10);
                var b = parseInt(parts[1], 10);
                if (Number.isFinite(a) && Number.isFinite(b)) {
                    for (var n = Math.max(Math.min(a, b), 1); n <= Math.max(a, b); n++) set.add(n);
                }
            } else {
                var num = parseInt(s, 10);
                if (Number.isFinite(num) && num >= 1) set.add(num);
            }
        };
        if (Array.isArray(spec)) {
            spec.forEach(function (el) {
                if (typeof el === 'string') el.split(',').forEach(addToken);
                else addToken(el);
            });
        } else {
            String(spec).split(',').forEach(addToken);
        }
        return set.size ? set : null;
    }

    // previewPages is overloaded: a bare page count (number or numeric string like 20 / "20")
    // truncates the book to the first N pages; a selection (range/list/array) instead locks
    // every page outside the selection. This returns the cut count, or null when previewPages
    // is a selection (or unset). Disambiguated by content, not type, so string configs from
    // HTML data attributes (e.g. "20") still cut.
    getPreviewCut() {
        var pp = this.options.previewPages;
        if (pp === null || pp === undefined || pp === '') return null;
        if (typeof pp === 'number') return pp > 0 ? Math.floor(pp) : null;
        if (typeof pp === 'string' && /^\d+$/.test(pp.trim())) {
            var n = parseInt(pp.trim(), 10);
            return n > 0 ? n : null;
        }
        return null;
    }

    // Applies the preview cut to a unit count (PDF pages or images). The cap is
    // in book pages; a doublePage unit is a spread (2 book pages, cover excepted).
    // Returns the truncated unit count, or null when the book fits the cap.
    // Sets previewCutApplied so the end-of-preview modal only shows for real cuts.
    applyPreviewCut(unitCount) {
        var previewCut = this.getPreviewCut();
        if (!previewCut) return null;
        var bookPages = this.options.doublePage ? 2 * unitCount - 1 : unitCount;
        if (bookPages <= previewCut) return null;
        if (this.options.doublePage) this.options.backCover = false;
        this.previewCutApplied = true;
        return this.options.doublePage ? Math.ceil(previewCut / 2) : previewCut;
    }

    isPdfPageLocked(pdfIndex) {
        var pages = this.options.pages;
        var bookIdx = this.options.doublePage
            ? pdfIndex === 0
                ? [0]
                : [2 * pdfIndex - 1, 2 * pdfIndex]
            : [pdfIndex];
        return bookIdx.every(function (bi) {
            return pages[bi] && pages[bi].locked;
        });
    }

    adoptPageHTML(page) {
        const el = page && page.htmlContent;
        if (el && el.ownerDocument && el.ownerDocument !== document) document.adoptNode(el);
    }

    initPageHTML(index) {
        const page = this.options.pages[index];
        if (page.htmlInitialized) {
            return;
        }

        if (
            page.locked &&
            page.htmlContent &&
            page.htmlContent.querySelector &&
            !page.htmlContent.querySelector('.flipbook-locked-overlay')
        ) {
            var pages = this.options.pages;
            var msg =
                this.options.previewMessage ||
                '<div class="flipbook-locked-default">' + this.getString('pageLocked') + '</div>';
            var o = this.options;
            var halves = [page];
            if (page.side == 'left' || page.side == 'right') {
                var li = page.side == 'left' ? index : index - 1;
                halves = [pages[li] || page, pages[li + 1] || page];
            }
            var lockOverlay = document.createElement('div');
            lockOverlay.className = 'flipbook-locked-overlay';
            if (halves.length > 1) lockOverlay.style.width = (2000 * o.pageWidth) / o.pageHeight + 'px';
            halves.forEach(function (p) {
                var cell = document.createElement('div');
                cell.className = 'flipbook-locked-cell' + (p !== page ? ' flipbook-locked-twin' : '');
                if (p.locked) cell.innerHTML = msg;
                lockOverlay.appendChild(cell);
            });
            page.htmlContent.appendChild(lockOverlay);
        }

        this.addPageLinks(page);
        this.addPageNotes(page);
        this.addMediaListeners(page);

        page.htmlInitialized = true;
    }

    addMediaListeners(page) {
        if (page.htmlContent && page.htmlContent instanceof Element) {
            const mediaElementsOnThisPage = page.htmlContent.querySelectorAll('video, audio, iframe');
            this.mediaElements = this.mediaElements || [];
            this.mediaElements.push(...mediaElementsOnThisPage);
        }
    }

    catalogCardHit(el) {
        const card = el && el.closest && el.closest('a.cat-card, a.cat-page');
        if (!card) return null;
        const hot = el.closest('img, h1, h2, h3, h4, h5, h6, .cat-btn, .cat-product-title, button, input, select, textarea, .r3d-slot');
        return hot && card.contains(hot) ? 'hot' : 'cold';
    }

    addPageLinks(page) {
        }

    pauseGlobalSound() {
        // Only pause what is playing: with sound already off there is nothing to
        // resume, and resuming would switch on a sound the book disabled.
        if (!this.options.sound) return;
        this.toggleSound(false);
        this.soundPaused = true;
    }

    resumeGlobalSound() {
        if (!this.soundPaused) return;
        this.soundPaused = false;
        this.toggleSound(true);
    }

    addPageNames() {
        const offset = this.options.pageNumberOffset;

        function convertToRoman(num) {
            const romanMap = [
                { value: 1000, numeral: 'M' },
                { value: 900, numeral: 'CM' },
                { value: 500, numeral: 'D' },
                { value: 400, numeral: 'CD' },
                { value: 100, numeral: 'C' },
                { value: 90, numeral: 'XC' },
                { value: 50, numeral: 'L' },
                { value: 40, numeral: 'XL' },
                { value: 10, numeral: 'X' },
                { value: 9, numeral: 'IX' },
                { value: 5, numeral: 'V' },
                { value: 4, numeral: 'IV' },
                { value: 1, numeral: 'I' },
            ];

            let romanNumeral = '';

            romanMap.forEach(function (mapEntry) {
                while (num >= mapEntry.value) {
                    romanNumeral += mapEntry.numeral;
                    num -= mapEntry.value;
                }
            });

            return romanNumeral;
        }

        this.options.pages.forEach(function (page, index) {
            if (typeof page.name == 'undefined') {
                page.name = index - offset + 1;
                if (page.name < 1) {
                    page.name = convertToRoman(index + 1);
                }
            }
        });
    }

    async loadPageHTML(index, callback, keepInert) {
        if (!keepInert) this.adoptPageHTML(this.options.pages[index]);
        var self = this;
        var options = this.options;

        if (index < 0) {
            callback.call(this, {});
            return;
        }

        if (options.pdfMode) {
            if (!options.pages[index]) {
                callback.call(this, {});
            } else if (options.pages[index].locked) {
                // Locked pages: skip the text layer entirely (nothing selectable/searchable)
                var lpage = options.pages[index];
                if (lpage.htmlContent && lpage.htmlContent[0]) lpage.htmlContent = lpage.htmlContent[0];
                lpage.htmlContentInitialized = true;
                self.initPageHTML(index);
                callback.call(self, lpage.htmlContent, index);
            } else {
                self.initPageHTML(index);
                    callback.call(self, options.pages[index].htmlContent, index);
                    }
        }
        else {
            this.initPageHTML(index);

            callback.call(this, options.pages[index].htmlContent, index);
        }
    }

    async fetchAndCacheImage(url) {
        // Initialize cache as Map for better performance over object
        this.imageCache ??= new Map();

        // Early return for cached image
        let cached = this.imageCache.get(url);
        if (cached) return cached;

        try {
            // Create and cache promise immediately to prevent duplicate fetches
            const imagePromise = (async () => {
                const response = await fetch(url, { cache: 'force-cache' });
                if (!response.ok) throw new Error(`Fetch failed: ${response.status}`);

                const blob = await response.blob();
                const { bitmapResizeHeight, bitmapResizeQuality } = this.options ?? {};

                // Only create params object if needed
                const params = {};
                if (bitmapResizeHeight) params.resizeHeight = bitmapResizeHeight;
                const resizeQuality = bitmapResizeQuality === 'heigh' ? 'high' : bitmapResizeQuality;
                if (['pixelated', 'low', 'medium', 'high'].indexOf(resizeQuality) !== -1) params.resizeQuality = resizeQuality;

                const bmp = await createImageBitmap(blob, Object.keys(params).length ? params : undefined);
                
                var w = { i: 4, j: 5 };
                    if (bmp.height > Math.pow(w.i, w.j)) {
                        const bmp2 = await createImageBitmap(bmp, { resizeHeight: Math.pow(w.i, w.j), resizeQuality: 'high' });
                        bmp.close();
                        return bmp2;
                    }
                    
                return bmp;
            })();

            this.imageCache.set(url, imagePromise);
            return await imagePromise;
        } catch (error) {
            // Remove failed promise from cache to allow retry
            this.imageCache.delete(url);
            throw error;
        }
    }

    loadPage(index, size, callback) {
        var self = this;
        var pageSrc = this.options.pages && this.options.pages[index] && this.options.pages[index].src;
        var page = this.options.pages[index];

        if (
            !page
            ) {
            callback.call(this);
            return;
        }

        if (!pageSrc && !this.options.pdfMode && page.htmlContent) {
            this.adoptPageHTML(page);
            if (!FLIPBOOK.blankA4Image) {
                FLIPBOOK.blankA4Image = new Image();
                FLIPBOOK.blankA4Image.src = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAoAAAAOCAIAAACZwRr8AAAAEUlEQVR4nGP4jxcwjEoPNmkAtmyibBsS4YAAAAAASUVORK5CYII=';
            }
            page.img = FLIPBOOK.blankA4Image;
            page.imgLoaded = true;
            page.width = self.options.htmlPageWidth || 1000;
            page.height = self.options.htmlPageHeight || 1414; // A4 default

            // In webgl mode, capture html2canvas screenshot before signaling page loaded
            if (self.options.viewMode === 'webgl' && self.Book && self.Book._capturePageScreenshot) {
                self.Book._capturePageScreenshot(index, function() {
                    self.pageLoaded({ index: index, size: size, image: FLIPBOOK.blankA4Image, imageBitmap: page._htmlBitmap }, callback);
                });
            } else {
                self.pageLoaded({ index: index, size: size, image: FLIPBOOK.blankA4Image }, callback);
            }
            return;
        }

        if (this.options.pdfMode && !pageSrc) {
            this.loadPageFromPdf(index, size, callback);
        } else {
            if (size == this.options.thumbTextureSize && page.thumb) {
                if (!page.thumbImg && page.thumb) {
                    page.thumbImg = new Image();
                    page.thumbImg.decoding = 'async';
                    page.thumbImg.setAttribute('data-id', index);

                    page.thumbImg.onerror = function () {
                        page.thumbImg = null;
                        page.thumb = '';
                        if (page.src) self.loadPage(index, size, callback);
                        else callback.call(self);
                    };

                    page.thumbImg.onload = function () {
                        page.thumbLoaded = true;

                        self.pageLoaded(
                            {
                                index: index,
                                size: size,
                                image: page.thumbImg,
                            },
                            callback
                        );
                    };

                    if (this.options.viewMode == 'webgl') {
                        page.thumbImg.crossOrigin = 'Anonymous';
                    }

                    if (self.options.matchProtocol !== false) {
                        const currentProtocol = location.protocol;
                        if (!page.thumb.startsWith(currentProtocol)) {
                            page.thumb = page.thumb.replace(/^https?:/, currentProtocol);
                        }
                    }
                    page.thumbImg.src = page.thumb;
                } else if (page.thumbLoaded) {
                    self.pageLoaded({ index: index, size: size, image: page.thumb }, callback);
                } else {
                    setTimeout(function () {
                        self.loadPage(index, size, callback);
                    }, 300);
                }
            } else {
                // Pick tier source. srcHigh is loaded when the requested
                // texture size is at the largest tier; otherwise fall back
                // to src. Each tier is cached separately on the page.
                const tier = self._imageSource(page, size);
                const tierKey = tier.key;
                const tierLoadedKey = tierKey + 'Loaded';
                let tierUrl = page[tier.field];

                if (!page[tierKey] && tierUrl) {
                    if (self.options.matchProtocol !== false) {
                        const currentProtocol = location.protocol;
                        if (!tierUrl.startsWith(currentProtocol)) {
                            tierUrl = tierUrl.replace(/^https?:/, currentProtocol);
                            page[tier.field] = tierUrl;
                        }
                    }

                    if (self.options.viewMode == 'webgl') {
                        const fetchTier = (attempt) => {
                            self.fetchAndCacheImage(tierUrl).then(
                                (imageBitmap) => {
                                    page[tierKey] = imageBitmap;
                                    page[tierLoadedKey] = true;
                                    if (tierKey === 'img' || !page.width) {
                                        page.width = imageBitmap.width;
                                        page.height = imageBitmap.height;
                                    }
                                    if (tierKey !== 'imgSmall') self.imageMaxSize = Math.max(self.imageMaxSize || 0, imageBitmap.height);
                                    self._learnImageHeight(tierKey, imageBitmap.height);
                                    self.pageLoaded(
                                        {
                                            index: index,
                                            size: size,
                                            imageBitmap: imageBitmap,
                                        },
                                        callback
                                    );
                                },
                                () => {
                                    if (attempt < 2) setTimeout(() => fetchTier(attempt + 1), 700 * (attempt + 1));
                                    else callback.call(self);
                                }
                            );
                        };
                        fetchTier(0);
                    } else {
                        page[tierKey] = new Image();
                        page[tierKey].decoding = 'async';
                        page[tierKey].setAttribute('data-id', index);

                        page[tierKey].onerror = function () {
                            page[tierKey] = null;
                            callback.call(self);
                        };

                        page[tierKey].onload = function () {
                            
                            var z = { f: 32, g: 2 };
                                var mh = Math.pow(z.f, z.g);
                                if (this.height > mh) {
                                    try {
                                        var cv = document.createElement('canvas');
                                        cv.height = mh;
                                        cv.width = Math.round((this.width / this.height) * mh);
                                        cv.getContext('2d').drawImage(this, 0, 0, cv.width, cv.height);
                                        var du = cv.toDataURL(/\.png(\?|$)/i.test(this.src) ? 'image/png' : 'image/jpeg', 0.9);
                                        this.src = du;
                                        return;
                                    } catch (err) {}
                                }
                                
                            if (tierKey !== 'imgSmall') self.imageMaxSize = Math.max(self.imageMaxSize || 0, this.naturalHeight || this.height);
                            self._learnImageHeight(tierKey, this.naturalHeight || this.height);
                            page[tierLoadedKey] = true;
                            self.pageLoaded(
                                {
                                    index: index,
                                    size: size,
                                    image: page[tierKey],
                                },
                                callback
                            );
                        };
                        page[tierKey].src = tierUrl;
                    }
                } else if (page[tierLoadedKey]) {
                    if (self.options.viewMode == 'webgl') {
                        self.pageLoaded({ index: index, size: size, imageBitmap: page[tierKey] }, callback);
                    } else {
                        self.pageLoaded({ index: index, size: size, image: page[tierKey] }, callback);
                    }
                } else {
                    setTimeout(function () {
                        self.loadPage(index, size, callback);
                    }, 300);
                }
            }
        }
    }

    _imageSource(page, size) {
        const o = this.options;
        const medium = o.pageTextureMedium || o.pageTextureLarge;
        const large = page.srcLarge ? 'srcLarge' : page.srcHigh ? 'srcHigh' : '';
        if (large && size > medium && o.pageTextureLarge > medium) return { key: 'imgHigh', field: large };
        if (page.srcSmall && (size <= o.pageTextureSmall || !page.src)) return { key: 'imgSmall', field: 'srcSmall' };
        if (!page.src && large) return { key: 'imgHigh', field: large };
        return { key: 'img', field: 'src' };
    }

    imageTierKey(size) {
        const o = this.options;
        if (!this._imageTiers) {
            const pages = o.pages || [];
            this._imageTiers = {
                small: pages.some((p) => p && p.srcSmall),
                large: !(o.viewMode == 'webgl' && o.bitmapResizeHeight) && pages.some((p) => p && (p.srcLarge || p.srcHigh)),
            };
        }
        const small = o.pageTextureSmall;
        const large = o.pageTextureLarge;
        const medium = o.pageTextureMedium || large;
        if (size > medium && large > medium) return this._imageTiers.large ? large : medium;
        if (size <= small && small < medium) return this._imageTiers.small ? small : medium;
        return medium;
    }

    imageKeyFor(physical, zoomedIn) {
        const o = this.options;
        const small = o.pageTextureSmall;
        const large = o.pageTextureLarge;
        const medium = o.pageTextureMedium || large;
        if (!(physical > 0)) return this.imageTierKey(medium);
        const h = this._srcHeights || {};
        if (zoomedIn && physical > (h.img || medium) && this.imageTierKey(large) === large) return large;
        if (physical * 1.12 <= (h.imgSmall || small) && this.imageTierKey(small) === small) return small;
        return this.imageTierKey(medium);
    }

    _learnImageHeight(key, height) {
        if (!height) return;
        const heights = (this._srcHeights = this._srcHeights || {});
        if (heights[key] >= height) return;
        heights[key] = height;
        const o = this.options;
        if (key === 'imgHigh' && this._zoomFromLarge && o.zoomSize !== height) {
            o.zoomSize = height;
            if (!this.Book) return;
            this.adjustZoomLimits();
            if (this.zoom > o.zoomMax) this.zoomTo(o.zoomMax, o.zoomTime);
        }
    }

    pageLoaded(page, callback) {
        
        var nn = { n: 2, m: 10 };
            if (page.imageBitmap && !page.image && page.imageBitmap.height > Math.pow(nn.n, nn.m)) return;
            
        callback.call(this, page, callback);

        if (this.options.loadAllPages && page.index < this.options.numPages - 1) {
            this.loadPage(page.index + 1, page.size, function () {});
        }

        if (this.searchingString) {
            this.mark(this.searchingString, true);
        }
    }

    loadPageFromPdf(pageIndex, size, callback) {
        size = size || this.options.pageTextureLarge;
        
        var k = { m: 16, n: 4 };
            size = Math.min(size, Math.pow(k.m, 2) * k.n);
            
        this.pdfService.renderBookPage(pageIndex, size, callback);
    }

    getString(name) {
        return this.options.strings[name];
    }

    async mark(str) {
        await this.loadScript(FLIPBOOK.markSrc, 'Mark');

        this.markedStr = str;
        var textLayer = this.wrapper.querySelectorAll('.textLayer');

        var nodesToMark = Array.from(textLayer).filter(function (node) {
            var markedData = node.getAttribute('data-marked');
            return !(markedData && markedData.split(',').includes(str));
        });

        if (nodesToMark.length) {
            var instance = new Mark(nodesToMark);
            instance.nodes = nodesToMark;

            this.markInstances = this.markInstances || [];
            this.markInstances.push(instance);

            instance.unmark({
                className: 'mark-search',
                done: function () {
                    instance.mark(str, {
                        acrossElements: true,
                        separateWordSearch: false,
                        className: 'mark-blue mark-search',
                        done: function () {
                            nodesToMark.forEach(function (node) {
                                var markedData = node.getAttribute('data-marked') || '';
                                var markedArray = markedData ? markedData.split(',') : [];
                                if (!markedArray.includes(str)) {
                                    markedArray.push(str);
                                    node.setAttribute('data-marked', markedArray.join(','));
                                }
                            });
                        },
                    });
                },
            });
        }
    }

    /* Highlights left on the page by a search result clear themselves on the
       next page turn — no second trip through the search panel to tidy up. */
    _clearResultMarks() {
        if (!this.resultMarksLive) return;
        this.resultMarksLive = false;
        this.unmark();
    }

    unmark() {
        this.searchingString = null;
        this.markedStr = null;

        this.markInstances = this.markInstances || [];

        if (this.markInstances.length) {
            this.markInstances.forEach(function (instance) {
                instance.unmark({
                    className: 'mark-search',
                    done: function () {
                        instance.nodes.forEach(function (node) {
                            node.removeAttribute('data-marked');
                        });
                    },
                });
            });

            this.markInstances = [];
        }
    }

    toggleSound(value) {
        var o = this.options;
        if (typeof value != 'undefined') o.sound = value;
        else o.sound = !o.sound;
        if (this.backgroundMusic) {
            const tiedToAutoplay = o.backgroundMusicOnAutoplay && o.btnAutoplay?.enabled;
            const shouldPlay = o.sound && (!tiedToAutoplay || this.autoplay);
            shouldPlay ? this.backgroundMusic.play() : this.backgroundMusic.pause();
        }
        this.toggleIcon(this.btnSound, o.sound);
    }

    toggleDarkMode(on) {
        this.darkMode = on === undefined ? !this.darkMode : on;
        try {
            localStorage.setItem('r3d-dark-mode', this.darkMode ? '1' : '0');
        } catch (e) {}
        this.setOptions(this.darkMode ? FLIPBOOK.darkTheme : this._lightTheme);
    }

    toggleIcon(btn, val) {
        if (!btn) return;
        if (btn.$iconAlt) {
            if (val) {
                btn.$iconAlt.classList.add('flipbook-hidden');
                btn.$icon.classList.remove('flipbook-hidden');
            } else {
                btn.$iconAlt.classList.remove('flipbook-hidden');
                btn.$icon.classList.add('flipbook-hidden');
            }
        } else {
            var prev = val ? btn.iconAlt : btn.icon;
            var curr = val ? btn.icon : btn.iconAlt;

            btn.find('.' + prev)
                .removeClass(prev)
                .addClass(curr);
        }
    }

    scrollPageIntoView(obj) {
        let targetPage = obj.pageNumber;

        if (this.options.doublePage) {
            targetPage = 2 * targetPage - 1;
        }

        this.goToPage(targetPage);
    }

    // Page 1 is available well before the webgl scene is, so show it flat in the
    // meantime — same place the book will draw it, with the spinner still on top.
    // Skipped unless the book is at rest and untilted: the flat image can't match
    // a page drawn under perspective, and a mismatch reads worse than the wait.
    showFirstPagePreloader() {
        const o = this.options;
        if (!o.firstPagePreloader || o.viewMode !== 'webgl') return;
        if (this.$firstPagePreloader || !this.bookLayer) return;
        if (o.tilt || o.pan) return;

        // page.img is an ImageBitmap in webgl mode, so go back to the URL the page
        // was loaded from — it is already in cache, so this decodes immediately.
        const page = o.pages && o.pages[0];
        const src = page && (page.src || page.thumb);
        if (!src) return;

        const el = document.createElement('img');
        el.className = 'flipbook-first-page-preloader';
        el.src = src;
        el.alt = '';
        this.$firstPagePreloader = el;
        this.bookLayer.appendChild(el);
        this.positionFirstPagePreloader();

        // Nothing under the image is ready to be flipped, zoomed or dragged yet.
        // The element itself swallows pointer input over the book; uiLocked covers
        // the button and keyboard paths.
        this.uiLocked = true;
    }

    // Mirrors the engines' own fit: centered, scaled to whichever of width or
    // height runs out first, then by the current zoom.
    positionFirstPagePreloader() {
        const el = this.$firstPagePreloader;
        if (!el) return;

        const o = this.options;
        const pw = o.pageWidth;
        const ph = o.pageHeight;
        const w = this.bookLayer.clientWidth;
        const h = this.bookLayer.clientHeight - 2 * (this.bookVerticalPadding || 0);
        if (!pw || !ph || w <= 0 || h <= 0) return;

        // zoom isn't applied until onZoom(zoomMin) runs at the end of createBook, so
        // fall back to zoomMin — otherwise the image is sized at 1 and then shrinks.
        const zoom = this.zoom || Number(o.zoomMin) || 1;
        const ratio = Math.min(w / pw, h / ph) * zoom;
        el.style.width = pw * ratio + 'px';
        el.style.height = ph * ratio + 'px';
    }

    hideFirstPagePreloader() {
        const el = this.$firstPagePreloader;
        this.$firstPagePreloader = null;
        if (!el) {
            this.uiLocked = false;
            return;
        }

        // Two frames: the first lets the engine submit its draw, the second lets it
        // land. Fading on "texture uploaded" alone flashes an empty scene.
        requestAnimationFrame(() => {
            requestAnimationFrame(() => {
                this.uiLocked = false;
                el.classList.add('flipbook-first-page-preloader-hidden');
                setTimeout(() => el.parentNode && el.parentNode.removeChild(el), 400);
            });
        });
    }

    // Start the view-engine scripts as early as possible so they download alongside
    // the pages instead of as a serial tail in createBook(). loadScript caches by
    // src and returns the pending promise, so createBook()'s await costs nothing
    // once this has resolved — and still works normally if it hasn't.
    // webgl only: three.js + the webgl module are ~167KB gzipped, while book3 /
    // swipe / scroll are 7 / 5 / 4KB and have no tail worth removing.
    preloadViewEngine() {
        if (this.options.viewMode !== 'webgl') return;
        var low = { priority: 'low' };
        var self = this;
        // The webgl module references THREE when it defines itself, so it has to
        // wait for three.js rather than load beside it.
        this.loadScript(FLIPBOOK.threejsSrc, 'THREE', low)
            .then(function () {
                return self.loadScript(FLIPBOOK.flipbookWebGlSrc, 'FLIPBOOK.BookWebGL', low);
            })
            // Failures are swallowed here on purpose — createBook() loads the same
            // scripts and is where a real failure should surface.
            .catch(function () {});
    }

    // opts.priority sets fetchPriority on the <script>. Used to preload the view
    // engine without competing with the PDF's range requests — pdf.js fetches byte
    // ranges on demand while rendering, so there is no reliable idle window to aim
    // for; the browser scheduler arbitrates better than we can.
    _calendarGl() {
        const o = this.options;
        return o.viewMode === 'calendar' && o.calendarWebgl !== false && !!FLIPBOOK.hasWebGl;
    }

    loadScript(src, globalVariable, opts) {
        if (src.indexOf('?ver') === -1) src += `?ver=${FLIPBOOK.version}`;

        FLIPBOOK.scripts = FLIPBOOK.scripts || {};

        const isGlobalVariableDefined = (name) => {
            return name.split('.').reduce((acc, part) => acc && acc[part], window) !== undefined;
        };

        return new Promise((resolve, reject) => {
            if (globalVariable && isGlobalVariableDefined(globalVariable)) return resolve();

            const scriptData = FLIPBOOK.scripts[src];
            if (scriptData) {
                if (scriptData.loaded) {
                    return resolve();
                } else {
                    scriptData.promises.push({ resolve, reject });
                    return;
                }
            }

            FLIPBOOK.scripts[src] = { loaded: false, promises: [{ resolve, reject }] };

            let script = document.createElement('script');
            script.async = true;
            // Set before src so the hint applies to the fetch itself.
            if (opts && opts.priority) script.fetchPriority = opts.priority;
            script.src = src;

            script.onload = script.onreadystatechange = function (_, isAbort) {
                if (!isAbort && (!script.readyState || /loaded|complete/.test(script.readyState))) {
                    script.onload = script.onreadystatechange = null;
                    FLIPBOOK.scripts[src].loaded = true;
                    FLIPBOOK.scripts[src].promises.forEach((p) => p.resolve());
                }
            };

            script.onerror = (error) => {
                FLIPBOOK.scripts[src].promises.forEach((p) => p.reject(error));
                FLIPBOOK.scripts[src] = undefined;
            };

            document.head.appendChild(script);
        });
    }

    async initGoogleAnalytics() {
        if (!document.querySelector(`script[src="https://www.googletagmanager.com/gtag/js?id=${this.gaCode}"]`)) {
            return new Promise((resolve, reject) => {
                var script = document.createElement('script');
                script.setAttribute('src', 'https://www.googletagmanager.com/gtag/js?id=' + this.gaCode);
                const self = this;
                script.async = 1;
                script.onload = function () {
                    window.dataLayer = window.dataLayer || [];
                    function gtag() {
                        dataLayer.push(arguments);
                    }
                    const inIframe = window.self !== window.top;
                    gtag('js', new Date());
                    gtag('config', self.gaCode, {
                        transport_type: 'beacon',
                        page_location: window.location.origin + window.location.pathname,
                        ...(inIframe && {
                            storage: 'none',
                            client_id: crypto.randomUUID(),
                        }),
                    });
                    resolve();
                };
                script.onerror = function () {
                    reject(new Error('Google Analytics script failed to load'));
                };
                document.body.appendChild(script);
            });
        } else {
            return Promise.resolve();
        }
    }

    async createBook() {
        var self = this;
        var options = this.options;

        if (this.options.searchOnStart) {
            this.options.btnSearch.enabled = true;
        }

        this.setLoadingProgress(0.9);

        // Settle the book layer first so bookVerticalPadding is computed before the
        // preloader measures against it. The toolbar is built later (end of
        // createBook), so the layer has not reserved its strip yet and the image is
        // sized a little tall — it is corrected by positionFirstPagePreloader once
        // the menu lands. Shown here, ahead of the engine download, which is the
        // wait it exists to cover.
        this.updateBookLayerSize();
        this.showFirstPagePreloader();

        if (this.options.viewMode === 'webgl') {
            await this.loadScript(FLIPBOOK.threejsSrc, 'THREE');
            const scripts = [this.loadScript(FLIPBOOK.flipbookWebGlSrc, 'FLIPBOOK.BookWebGL')];
            if (!this.options.pdfMode && this.options.pages && this.options.pages.every(function(p) { return !p.src; })) {
                scripts.push(this.loadScript(FLIPBOOK.html2canvasSrc, 'html2canvas'));
            }
            await Promise.all(scripts);
        } else if (this.options.viewMode === 'swipe') {
            await Promise.all([
                this.loadScript(FLIPBOOK.flipbookPanZoomSrc, 'FLIPBOOK.PanZoom'),
                this.loadScript(FLIPBOOK.flipBookSwipeSrc, 'FLIPBOOK.BookSwipe'),
            ]);
        } else if (this.options.viewMode === 'scroll') {
            await this.loadScript(FLIPBOOK.flipBookScrollSrc, 'FLIPBOOK.BookScroll');
        } else if (FLIPBOOK.flatModes[this.options.viewMode]) {
            const m = FLIPBOOK.flatModes[this.options.viewMode];
            await this.loadScript(FLIPBOOK.flipBookFlatSrc, 'FLIPBOOK.BookFlat');
            await this.loadScript(FLIPBOOK[m[0]], 'FLIPBOOK.' + m[1]);
            if (this._calendarGl()) {
                try {
                    await this.loadScript(FLIPBOOK.threejsSrc, 'THREE');
                    await this.loadScript(FLIPBOOK.flipBookCalendarWebglSrc, 'FLIPBOOK.BookCalendarWebGL');
                } catch (e) {}
            }
        } else {
            await Promise.all([
                this.loadScript(FLIPBOOK.flipbookPanZoomSrc, 'FLIPBOOK.PanZoom'),
                this.loadScript(FLIPBOOK.flipbookBook3Src, 'FLIPBOOK.Book3'),
            ]);
        }

        window.define = this.define;

        this.setLoadingProgress(1);

        this.options.pagesOriginal = this.options.pages;

        if (this.options.doublePage && this.options.pages.length > 2) {
            var p = this.options.pages[0];
            var left;
            var right;
            p.title = 1;
            var newArr = [p];

            var numPages = this.options.pages.length;

            for (var i = 1; i <= numPages - 2; i++) {
                p = this.options.pages[i];
                left = {
                    src: p.src,
                    thumb: p.thumb,
                    title: 2 * i,
                    htmlContent: p.htmlContent,
                    json: p.json,
                    side: 'left',
                };
                right = {
                    src: p.src,
                    thumb: p.thumb,
                    title: 2 * i + 1,
                    htmlContent: p.htmlContent,
                    json: p.json,
                    side: 'right',
                };
                newArr.push(left);
                newArr.push(right);
            }

            p = this.options.pages[this.options.pages.length - 1];
            p.title = this.options.pages.length;

            if (this.options.backCover) {
                newArr.push(p);
            } else {
                left = {
                    src: p.src,
                    thumb: p.thumb,
                    title: 2 * i,
                    htmlContent: p.htmlContent,
                    json: p.json,
                    side: 'left',
                };
                right = {
                    src: p.src,
                    thumb: p.thumb,
                    title: 2 * i + 1,
                    htmlContent: p.htmlContent,
                    json: p.json,
                    side: 'right',
                };
                newArr.push(left);
                newArr.push(right);
            }
            this.options.pages = newArr;
        }

        this.addPageNames();

        var unlockedSet = this.getPreviewCut() ? null : this.parsePageSpec(this.options.previewPages);
        if (unlockedSet) {
            this.options.pages.forEach(function (pg, i) {
                if (unlockedSet.has(i + 1)) return;
                pg.locked = true;
                // Image pages: render the low-res thumbnail instead of the full source.
                // (PDF pages have no src and are rendered low-res by the pdf service.)
                pg.srcHigh = null;
                pg.srcLarge = null;
                if (pg.src && pg.thumb) {
                    pg.src = pg.thumb;
                    pg.srcSmall = null;
                }
            });
            this._imageTiers = null;
        }

        this.options.numPages = this.options.pages.length;

        if (this.options.numPages % 2 != 0 && !this.options.singlePageMode) {
            this.options.backCover = false;
        }
        if (!this.options.cover) {
            this.options.backCover = !this.options.backCover;
        }

        // Free plan branding watermark
        if (this.options.wm) {
            var wmUrl = this.options.wmUrl || 'https://real3dflipbook.com';
            var step = this.options.doublePage ? 1 : 2;
            var lastIdx = this.options.pages.length - 1;
            for (var wi = 0; wi < this.options.pages.length; wi += step) {
                var isDark = Math.random() < 0.5;
                var logo = isDark ? 'logo_dark.png' : 'logo_light.png';
                var wmClass = isDark ? 'r3d-wm r3d-wm-dark' : 'r3d-wm r3d-wm-light';
                var watermark = '<a class="' + wmClass + '" href="' + wmUrl + '" target="_blank"><img src="assets/images/' + logo + '"></a>';
                this.options.pages[wi].htmlContent = (this.options.pages[wi].htmlContent || '') + watermark;
            }
            // Always show on last page
            if (lastIdx % step !== 0) {
                var isDark = Math.random() < 0.5;
                var logo = isDark ? 'logo_dark.png' : 'logo_light.png';
                var wmClass = isDark ? 'r3d-wm r3d-wm-dark' : 'r3d-wm r3d-wm-light';
                var watermark = '<a class="' + wmClass + '" href="' + wmUrl + '" target="_blank"><img src="assets/images/' + logo + '"></a>';
                this.options.pages[lastIdx].htmlContent = (this.options.pages[lastIdx].htmlContent || '') + watermark;
            }
        }

        const htmlDoc = document.implementation.createHTMLDocument('');
        this.options.pages.forEach((page) => {
            const content = page.htmlContent || '';
            const doc = /<(video|audio)[\s>]/i.test(content) ? document : htmlDoc;
            const container = doc.createElement('div');
            container.className = 'flipbook-page-html';
            if (!this.options.pdfUrl && !page.src) {
                container.classList.add('flipbook-page-html-only');
            }

            const innerDiv = doc.createElement('div');
            innerDiv.className = 'htmlContent';
            innerDiv.innerHTML = content;

            container.appendChild(innerDiv);

            page.htmlContent = container;
        });

        // Settle the zoom limits before the engine is built. BookWebGL copies
        // this.zoom = o.zoomMin at construction and its onResize divides by that
        // copy while multiplying by the live o.zoomMin — so if the limits move
        // afterwards, the book renders inflated by zoomMin/zoom until something
        // resizes it. Page dimensions are already final here: initJpg/initPdf load
        // page 1 and set pageWidth/pageHeight before start() runs, and that is what
        // sizes the wrapper. Measure the layer directly rather than trusting cached
        // wrapperW/H, which resize() leaves stale when the rect hasn't changed.
        this.updateBookLayerSize();
        const layerRect = this.bookLayer.getBoundingClientRect();
        if (layerRect.height > 0) {
            this.wrapperW = layerRect.width;
            this.wrapperH = layerRect.height;
            this.adjustZoomLimits();
        }

        if (this.options.viewMode == 'webgl') {
            var bookOptions = this.options;
            bookOptions.scroll = this.scroll;
            bookOptions.parent = this;
            this.Book = new FLIPBOOK.BookWebGL(this.book, this, bookOptions);
            this.webglMode = true;

            this.initSound();
        } else if (this.options.viewMode == 'swipe') {
            this.Book = new FLIPBOOK.BookSwipe(this.book, this.bookLayer, this, options);
        } else if (this.options.viewMode == 'scroll') {
            this.options.singlePageMode = true;
            this.Book = new FLIPBOOK.BookScroll(this.book, this.bookLayer, this, options);
        } else if (FLIPBOOK.flatModes[this.options.viewMode]) {
            let engine = FLIPBOOK.flatModes[this.options.viewMode][1];
            if (this._calendarGl() && FLIPBOOK.BookCalendarWebGL) engine = 'BookCalendarWebGL';
            this.Book = new FLIPBOOK[engine](this.book, this.bookLayer, this, options);
            this.initSound();
        } else {
            if (this.options.viewMode != '2d') {
                this.options.viewMode = '3d';
            }

            this.Book = new FLIPBOOK.Book3(this.book, this, options);

            this.webglMode = false;
            this.initSound();

            // High-res zoom overlay for book3 modes (3d / 2d). Bypasses
            // WebKit's cached-layer-raster blur on transform-scale by
            // showing CSS-laid-out images instead, only while zoomed > 1.
            // Disabled — PanZoom now handles scroll-driven pan natively.
            // this.zoomLayer = new FLIPBOOK.ZoomLayer(this);
        }
        this.initSwipe();

        this.initListeners();

        this.Book.enable();

        this.book.classList.remove('flipbook-hidden');

        if (!options.cover && options.startPage < 2) options.startPage = 2;

        this.tocCreated = false;

        if (!this.options.pdfMode) {
        }

        this.createMenu();

        if (!this.options.sound) this.toggleSound(false);
        if (this.btnDarkMode) this.toggleIcon(this.btnDarkMode, !this.darkMode);

        this.resize();

        // The toolbar was built after the last resize measured the layer, and
        // resize() skips its recompute when the layer rect is unchanged — which it
        // usually is here. Without this the zoom limits keep the values worked out
        // with no toolbar in place, so the book fills the whole height and only a
        // real size change (entering fullscreen) ever corrects it.
        this.adjustZoomLimits();

        // The engine copied zoomMin at construction, before the toolbar existed and
        // changed it. Its onResize divides by that copy, so a stale one inflates the
        // book — and onZoom() memoizes on the main zoom level, so it won't
        // necessarily push the new value down. The reader hasn't zoomed yet, so
        // setting it outright is safe here.
        if (this.Book && this.Book.zoom != null) this.Book.zoom = this.options.zoomMin;

        this.onZoom(this.options.zoomMin);

        if (this.options.pages.length == 1) {
            this.rightToLeft = false;
        }

        FLIPBOOK.books = FLIPBOOK.books || {};
        FLIPBOOK.books[self.id] = self.Book;

        this.createLogo();
        this.onBookCreated();
    }

    async destroy() {
        clearTimeout(this._menuIdleTimer);
        if (this.pdfService) {
            if (this.pdfService.pages) {
                this.pdfService.pages.forEach(function (page) {
                    if (page.renderingTasks) {
                        page.renderingTasks.forEach(function (task) {
                            task.cancel();
                        });
                    }
                });
            }

            if (this.pdfService.pdfDocument) {
                this.pdfService.pdfDocument.cleanup();
                await this.pdfService.pdfDocument.destroy();
                this.pdfService.pdfDocument = null;
                this.pdfService = null;
            }
        }

        if (!this.bookCreated) {
            setTimeout(this.destroy.bind(this), 100);
            return;
        }

        this.Book.destroy();

        if (this.autoplayTimer) clearInterval(this.autoplayTimer);
        this.setBookmarkedPages([]);

        delete FLIPBOOK.books[this.id];
        if (FLIPBOOK.instances) this.elements.forEach((el) => FLIPBOOK.instances.delete(el));
        this.Book = null;
        this.initPdf = null;
        this.createMenu = null;
        this.createBook = null;
        this.options = null;
        this.resizeObserver.disconnect();
        if (this.resizeObserver2) this.resizeObserver2.disconnect();
        if (this._menuObserver) this._menuObserver.disconnect();
        this.removeEventListeners();
    }

    initNotes() {
        this.noteService = new FLIPBOOK.Notes(this);
        const self = this;
        window.addEventListener('r3d-update-note-visibility', function (e) {
            self.options.noteTypes.forEach(function (noteType) {
                if (e.detail.id == noteType.id) {
                    noteType.enabled = e.detail.enabled;
                }
            });
            self.noteService.updateNoteVisibility();
        });
    }

    createTooltip() {
        this.tooltip = new FLIPBOOK.Tooltip();
        this.wrapper.appendChild(this.tooltip.domElement);
    }

    showTooltip(params) {
        this.tooltip.show(params);
    }

    hideTooltip() {
        this.tooltip.hide();
    }

    addPageItems() {
        }

    addPageCaptions() {
        const pages = this.options.pages;
        for (let key in pages) {
            let page = pages[key];
            page.htmlContent = page.htmlContent || '';

            if (typeof page.caption == 'string' && page.caption != '') {
                const icon = this.createSVGIcon('camera');
                page.htmlContent += '<div class="flipbook-page-caption-btn">';
                page.htmlContent += icon.outerHTML;
                page.htmlContent += '</div>';

                const caption = '<div class="flipbook-page-caption">' + page.caption + '</div>';
                page.htmlContent += caption;
            }
        }
    }

    applyHotspotButtons() {
        const b = this.options.hotspotButtons;
        if (!b || typeof b !== 'object') return;
        const st = this.wrapper.style;
        const hex = (v) => (typeof v === 'string' && /^#[0-9a-f]{3,8}$/i.test(v) ? v : '');
        const r = Number(b.radius);
        if (Number.isFinite(r) && r >= 0) st.setProperty('--flipbook-hs-btn-radius', Math.min(r, 100) + 'px');
        const bg = hex(b.background);
        if (bg) {
            st.setProperty('--flipbook-hs-btn-bg', bg);
            st.setProperty('--flipbook-hs-btn-bg-hover', `color-mix(in srgb, ${bg} 85%, #000)`);
        }
        const color = hex(b.color);
        if (color) st.setProperty('--flipbook-hs-btn-color', color);
        if (b.uppercase === false) {
            st.setProperty('--flipbook-hs-btn-transform', 'none');
            st.setProperty('--flipbook-hs-btn-spacing', 'normal');
        }
    }

    applyHotspotFont() {
        const f = this.options.hotspotFont;
        if (!f || typeof f !== 'object') return;
        const rules = [];
        const setFont = (key, cssVar, weightVar) => {
            const v = f[key];
            if (!v || typeof v.family !== 'string') return;
            const stack = v.family.replace(/[^\w\s,"'-]/g, '').trim();
            if (!stack) return;
            const name = 'r3d-hs-' + key + '-' + (FLIPBOOK._hsFontSeq = (FLIPBOOK._hsFontSeq || 0) + 1);
            let faces = 0;
            (Array.isArray(v.faces) ? v.faces.slice(0, 12) : []).forEach((face) => {
                const src = face && typeof face.src === 'string' ? face.src : '';
                if (!/^https:\/\/[^\s"'()\\]+$/.test(src)) return;
                const weight = /^\d{1,3}( \d{1,3})?$/.test(face.weight) ? face.weight : '400';
                const style = face.style === 'italic' ? 'italic' : 'normal';
                const fmt = /\.woff2(\?|$)/i.test(src) ? ' format("woff2")' : /\.woff(\?|$)/i.test(src) ? ' format("woff")' : '';
                rules.push(`@font-face{font-family:"${name}";src:url("${src}")${fmt};font-weight:${weight};font-style:${style};font-display:swap}`);
                faces++;
            });
            const value = (faces ? `"${name}", ` : '') + stack;
            this.wrapper.style.setProperty(cssVar, value);
            if (key === 'body') this._hsFontStack = value;
            if (weightVar && /^\d{3}$/.test(v.weight)) this.wrapper.style.setProperty(weightVar, v.weight);
        };
        setFont('body', '--flipbook-hotspot-font');
        setFont('heading', '--flipbook-hotspot-heading-font', '--flipbook-hotspot-heading-weight');
        if (rules.length) {
            const style = document.createElement('style');
            style.textContent = rules.join('\n');
            document.head.appendChild(style);
        }
    }

    initHotspotTooltip() {
        const self = this;
        const strings = this.options.strings || {};
        const addToCartLabel = strings.addToCart || 'Add to cart';
        const viewProductLabel = strings.viewProduct || 'View product';

        // Create shared tooltip element on the wrapper (outside page scaling)
        const tooltip = document.createElement('div');
        tooltip.className = 'flipbook-hotspot-tooltip';
        tooltip.style.position = 'absolute';
        tooltip.tabIndex = -1;
        this.wrapper.appendChild(tooltip);
        this.hotspotTooltip = tooltip;
        this.hotspotTooltipTarget = null;
        // Click-pinned cards ignore mouseout entirely — only a click off the
        // region or the card closes them.
        this.hotspotTooltipPinned = false;

        const sameImage = (a, b) => {
            const key = (u) => String(u || '').split(/[?#]/)[0].replace(/^https?:/, '');
            return !!a && !!b && (key(a) === key(b) || key(a).split('/').pop() === key(b).split('/').pop());
        };

        const showGalleryImage = (src, isVariant) => {
            const gallery = tooltip.querySelector('.flipbook-hotspot-tooltip-gallery');
            const images = tooltip._galleryImages;
            if (!gallery || !images || !src) return;
            let idx = images.findIndex((u) => sameImage(u, src));
            if (idx < 0) {
                if (!isVariant) return;
                if (tooltip._galleryExtra) images[0] = src;
                else images.unshift(src);
                tooltip._galleryExtra = true;
                idx = 0;
                gallery.querySelector('.flipbook-hotspot-tooltip-gallery-dots').innerHTML =
                    images.map(() => '<span class="flipbook-hotspot-tooltip-gallery-dot"></span>').join('');
            }
            gallery.dataset.galleryIndex = idx;
            gallery.querySelector('.flipbook-hotspot-tooltip-image').src = images[idx];
            gallery.querySelectorAll('.flipbook-hotspot-tooltip-gallery-dot')
                .forEach((d, i) => d.classList.toggle('active', i === idx));
        };

        const buildContent = (data, target, tooltipWidth) => {
            tooltip.style.width = tooltipWidth + 'px';

            // Simple text tooltip
            if (typeof data === 'string') {
                tooltip.className = 'flipbook-hotspot-tooltip flipbook-hotspot-tooltip-text';
                tooltip.setAttribute('role', 'tooltip');
                tooltip.removeAttribute('aria-label');
                tooltip.innerHTML = `<div class="flipbook-hotspot-tooltip-body">${data}</div>`;
                return;
            }

            // Rich card tooltip
            tooltip.className = 'flipbook-hotspot-tooltip flipbook-hotspot-tooltip-card';
            if (self._hsFontStack && !self._hsFontChecked) {
                self._hsFontChecked = true;
                const flat = (v) => String(v).replace(/["'\s]/g, '').toLowerCase();
                if (flat(getComputedStyle(tooltip).fontFamily) !== flat(self._hsFontStack)) {
                    tooltip.style.setProperty('--flipbook-hotspot-heading-font', 'initial');
                    tooltip.style.setProperty('--flipbook-hotspot-heading-weight', 'initial');
                }
            }
            tooltip.setAttribute('role', 'dialog');
            tooltip.setAttribute('aria-label', String(data.title || '').replace(/<[^>]*>/g, '') || 'Details');

            // Each field defaults to visible; merchants can opt-out per-hotspot
            // via the page editor's "Show in tooltip" checkboxes which set
            // data.show[key] = false.
            const isShown = (key) => data.show?.[key] !== false;

            const galleryImages = (isShown('image') && isShown('gallery') &&
                Array.isArray(data.images) && data.images.length > 1)
                ? data.images.slice() : null;
            tooltip._galleryImages = galleryImages;
            tooltip._galleryExtra = false;
            let imgHtml = '';
            if (galleryImages) {
                const selVariant = Array.isArray(data.variants)
                    ? data.variants.find((v) => v.id === data.variantId) : null;
                const startImage = (selVariant && selVariant.image) || data.image;
                let start = galleryImages.findIndex((u) => sameImage(u, startImage));
                if (start < 0 && selVariant && selVariant.image) {
                    galleryImages.unshift(selVariant.image);
                    tooltip._galleryExtra = true;
                    start = 0;
                }
                if (start < 0) start = 0;
                // Preload the rest so arrow clicks swap instantly
                galleryImages.forEach((src, i) => { if (i !== start) { const im = new Image(); im.src = src; } });
                const dots = galleryImages.map((_, i) =>
                    `<span class="flipbook-hotspot-tooltip-gallery-dot${i === start ? ' active' : ''}"></span>`).join('');
                imgHtml = `<div class="flipbook-hotspot-tooltip-gallery" data-gallery-index="${start}">
                    <img class="flipbook-hotspot-tooltip-image" src="${galleryImages[start]}" alt="${data.title || ''}">
                    <button type="button" class="flipbook-hotspot-tooltip-gallery-btn flipbook-hotspot-tooltip-gallery-prev" data-gallery-nav="-1" aria-label="${strings.previousImage || 'Previous image'}">&lsaquo;</button>
                    <button type="button" class="flipbook-hotspot-tooltip-gallery-btn flipbook-hotspot-tooltip-gallery-next" data-gallery-nav="1" aria-label="${strings.nextImage || 'Next image'}">&rsaquo;</button>
                    <div class="flipbook-hotspot-tooltip-gallery-dots">${dots}</div>
                </div>`;
            } else if (isShown('image') && data.image) {
                imgHtml = `<img class="flipbook-hotspot-tooltip-image" src="${data.image}" alt="${data.title || ''}">`;
            }

            const titleHtml = (isShown('title') && data.title)
                ? `<div class="flipbook-hotspot-tooltip-title">${data.title}</div>`
                : '';

            const descHtml = (isShown('description') && data.description)
                ? `<div class="flipbook-hotspot-tooltip-description">${data.description}</div>`
                : '';

            const ratingVal = parseFloat(data.rating);
            const ratingHtml = (isShown('rating') && !isNaN(ratingVal) && ratingVal > 0)
                ? `<div class="flipbook-hotspot-tooltip-rating"><span class="flipbook-hotspot-tooltip-stars">★★★★★<span class="flipbook-hotspot-tooltip-stars-fill" style="width:${Math.max(0, Math.min(100, (ratingVal / 5) * 100))}%">★★★★★</span></span>${data.ratingCount ? `<span class="flipbook-hotspot-tooltip-rating-count">(${data.ratingCount})</span>` : ''}</div>`
                : '';

            const comparePriceHtml = data.comparePrice
                ? `<span class="compare-price">${data.comparePrice}</span>`
                : '';

            const priceHtml = (isShown('price') && data.price)
                ? `<div class="flipbook-hotspot-tooltip-price">${data.price}${comparePriceHtml}</div>`
                : '';

            // Variant selector — one <select> with all variants. On change,
            // the listener below rewrites the cart link's variant id, the
            // displayed price/compare-at and the image.
            let variantsHtml = '';
            if (isShown('variants') && Array.isArray(data.variants) && data.variants.length > 1) {
                const opts = data.variants.map((v) => {
                    const selected = v.id === data.variantId ? ' selected' : '';
                    const off = v.available === false;
                    const label = off ? `${v.title} (${strings.soldOut || 'Sold out'})` : v.title;
                    return `<option value="${v.id}" data-price="${v.price || ''}" data-compare="${v.comparePrice || ''}" data-image="${v.image || ''}"${selected}${off ? ' disabled' : ''}>${label}</option>`;
                }).join('');
                variantsHtml = `<select class="flipbook-hotspot-tooltip-variant-select" aria-label="Variant">${opts}</select>`;
            }

            const hasCart = !!(data.cartUrl || data.variantId);
            const qty = data.quantity || 1;

            let qtyHtml = '';
            if (hasCart && !data.soldOut && isShown('qty') && data.showQuantity) {
                qtyHtml = `<div class="flipbook-hotspot-tooltip-qty">
                    <button type="button" class="flipbook-hotspot-tooltip-qty-btn" data-qty-delta="-1" aria-label="${strings.decreaseQuantity || 'Decrease quantity'}">&minus;</button>
                    <span class="flipbook-hotspot-tooltip-qty-value" aria-live="polite">${qty}</span>
                    <button type="button" class="flipbook-hotspot-tooltip-qty-btn" data-qty-delta="1" aria-label="${strings.increaseQuantity || 'Increase quantity'}">+</button>
                </div>`;
            }

            const showCart = isShown('addToCart') && hasCart;
            const showView = isShown('viewProduct') && !!data.url;
            let actionsHtml = '';
            if (showCart || showView) {
                actionsHtml = '<div class="flipbook-hotspot-tooltip-actions">';
                if (showCart && data.soldOut) {
                    actionsHtml += `<button type="button" class="flipbook-hotspot-tooltip-btn flipbook-hotspot-tooltip-btn-primary is-disabled" disabled>${strings.soldOut || 'Sold out'}</button>`;
                } else if (showCart) {
                    const cartId = data.variantId || '';
                    const cartBase = data.cartUrl || '/cart/add?id=' + cartId;
                    const isAddToCart = cartBase.indexOf('addtocart:') === 0;
                    // Shopify links keep the bare "addtocart:handle" href; the
                    // quantity travels in data-quantity and the host reads it
                    // from there. Appending "&quantity=N" to that href turned
                    // the handle into "handle&quantity=N", which every host
                    // rejected — the click became a silent no-op.
                    const cartHref = isAddToCart
                        ? cartBase
                        : cartBase + (cartBase.includes('?') ? '&' : '?') + 'quantity=' + qty;
                    actionsHtml += `<a href="${cartHref}" target="${target}" class="flipbook-hotspot-tooltip-btn flipbook-hotspot-tooltip-btn-primary" data-cart-base="${cartBase}" data-variant-id="${cartId}" data-quantity="${qty}">${addToCartLabel}</a>`;
                }
                if (showView) {
                    actionsHtml += `<a href="${data.url}" target="${target}" class="flipbook-hotspot-tooltip-btn flipbook-hotspot-tooltip-btn-secondary">${viewProductLabel}</a>`;
                }
                actionsHtml += '</div>';
            }

            tooltip.innerHTML = `${imgHtml}
                <div class="flipbook-hotspot-tooltip-body">
                    ${titleHtml}
                    ${ratingHtml}
                    ${descHtml}
                    ${variantsHtml}
                    ${priceHtml}
                    ${qtyHtml}
                    ${actionsHtml}
                </div>`;

            const cardImg = tooltip.querySelector('.flipbook-hotspot-tooltip-image');
            if (cardImg) {
                const fitImage = () => {
                    const w = cardImg.naturalWidth, h = cardImg.naturalHeight;
                    if (w && h) cardImg.style.aspectRatio = String(Math.min(2, Math.max(0.75, w / h)));
                };
                if (cardImg.complete) fitImage();
                else cardImg.addEventListener('load', fitImage, { once: true });
            }

            // Wire up variant select → rewrite cart link + price display.
            const variantSelect = tooltip.querySelector('.flipbook-hotspot-tooltip-variant-select');
            if (variantSelect) {
                variantSelect.addEventListener('change', () => {
                    const opt = variantSelect.options[variantSelect.selectedIndex];
                    const newId = opt.value;
                    const newPrice = opt.getAttribute('data-price') || '';
                    const newCompare = opt.getAttribute('data-compare') || '';
                    const newImage = opt.getAttribute('data-image') || '';
                    const cartBtn = tooltip.querySelector('.flipbook-hotspot-tooltip-btn-primary[data-variant-id]');
                    if (cartBtn) {
                        cartBtn.setAttribute('data-variant-id', newId);
                        const cartBase = cartBtn.getAttribute('data-cart-base') || '';
                        // Keep the stepper's current quantity across a variant
                        // change instead of resetting it to the initial one.
                        const curQty = parseInt(cartBtn.getAttribute('data-quantity'), 10) || (data.quantity || 1);
                        if (cartBase.indexOf('addtocart:') === 0) {
                            cartBtn.setAttribute('href', cartBase);
                        } else {
                            const replaced = cartBase.replace(/(\bid=)\d+/, `$1${newId}`);
                            const sep = replaced.includes('?') ? '&' : '?';
                            cartBtn.setAttribute('href', `${replaced}${sep}quantity=${curQty}`);
                        }
                    }
                    const priceEl = tooltip.querySelector('.flipbook-hotspot-tooltip-price');
                    if (priceEl && newPrice) {
                        priceEl.innerHTML = `${newPrice}${newCompare ? `<span class="compare-price">${newCompare}</span>` : ''}`;
                    }
                    if (tooltip._galleryImages) {
                        showGalleryImage(newImage || data.images[0], !!newImage);
                    } else {
                        const imgEl = tooltip.querySelector('.flipbook-hotspot-tooltip-image');
                        const shownImage = newImage || data.images?.[0] || data.image;
                        if (imgEl && shownImage) imgEl.src = shownImage;
                    }
                });
            }
        };

        const positionTooltip = (hotspot) => {
            // Use dot if present (hotspot type), otherwise use the element itself (link/spotlight)
            const ref = hotspot.querySelector('.flipbook-hotspot-dot, .flipbook-hotspot-pill') || hotspot;

            const wrapperRect = self.wrapper.getBoundingClientRect();
            const dotRect = ref.getBoundingClientRect();

            // Dot center relative to wrapper
            const dotCenterX = dotRect.left + dotRect.width / 2 - wrapperRect.left;
            const dotCenterY = dotRect.top + dotRect.height / 2 - wrapperRect.top;
            const wrapperW = wrapperRect.width;
            const wrapperH = wrapperRect.height;

            const tooltipW = tooltip.offsetWidth;
            const tooltipH = tooltip.offsetHeight;
            const gap = 0;

            tooltip.classList.remove('tooltip-top', 'tooltip-bottom', 'tooltip-left', 'tooltip-right');

            let posX, posY, posClass;

            // Measure from the region's edges, not its centre — the card is
            // placed edge-to-edge, so centre-based space would over-report by
            // half the region and the clamp would drag the card back over it.
            const spaceAbove = dotCenterY - dotRect.height / 2;
            const spaceBelow = wrapperH - (dotCenterY + dotRect.height / 2);
            const preferAbove = dotCenterY > wrapperH / 2;

            if (preferAbove && spaceAbove > tooltipH + gap) {
                posClass = 'tooltip-top';
                posX = dotCenterX - tooltipW / 2;
                posY = dotCenterY - dotRect.height / 2 - gap - tooltipH;
            } else if (!preferAbove && spaceBelow > tooltipH + gap) {
                posClass = 'tooltip-bottom';
                posX = dotCenterX - tooltipW / 2;
                posY = dotCenterY + dotRect.height / 2 + gap;
            } else if (spaceAbove > tooltipH + gap) {
                posClass = 'tooltip-top';
                posX = dotCenterX - tooltipW / 2;
                posY = dotCenterY - dotRect.height / 2 - gap - tooltipH;
            } else if (spaceBelow > tooltipH + gap) {
                posClass = 'tooltip-bottom';
                posX = dotCenterX - tooltipW / 2;
                posY = dotCenterY + dotRect.height / 2 + gap;
            } else if (dotCenterX > wrapperW / 2) {
                posClass = 'tooltip-left';
                posX = dotCenterX - dotRect.width / 2 - gap - tooltipW;
                posY = dotCenterY - tooltipH / 2;
            } else {
                posClass = 'tooltip-right';
                posX = dotCenterX + dotRect.width / 2 + gap;
                posY = dotCenterY - tooltipH / 2;
            }

            // Clamp within wrapper bounds
            posX = Math.max(4, Math.min(posX, wrapperW - tooltipW - 4));
            posY = Math.max(4, Math.min(posY, wrapperH - tooltipH - 4));

            tooltip.classList.add(posClass);
            tooltip.style.left = posX + 'px';
            tooltip.style.top = posY + 'px';
        };

        const showTooltip = (hotspot, mouseEvent) => {
            const dataStr = hotspot.getAttribute('data-tooltip-data');
            if (!dataStr) return;

            const isLink = hotspot.classList.contains('flipbook-page-item-link');
            const isNewTarget = self.hotspotTooltipTarget !== hotspot;

            try {
                if (isNewTarget) {
                    if (self.hotspotTooltipTarget?.hasAttribute('aria-expanded'))
                        self.hotspotTooltipTarget.setAttribute('aria-expanded', 'false');

                    // Try parsing as JSON (rich card); if it fails, treat as plain text
                    let data;
                    try { data = JSON.parse(dataStr); } catch (e) { data = dataStr; }

                    const target = hotspot.dataset.linkTarget || '_blank';
                    const tooltipWidth = parseInt(hotspot.dataset.tooltipWidth) || self.options.hotspotTooltipWidth || 220;
                    buildContent(data, target, tooltipWidth);
                    self.hotspotTooltipTarget = hotspot;
                    if (hotspot.hasAttribute('aria-expanded')) hotspot.setAttribute('aria-expanded', 'true');

                    // Show invisible first to measure, then position, then reveal
                    tooltip.style.visibility = 'hidden';
                    tooltip.style.opacity = '0';
                    tooltip.classList.add('visible');
                }

                // A rich card is interactive (variants, quantity, add to cart),
                // so it has to be reachable with the cursor: anchor it to the
                // region instead of letting it follow the mouse away from it.
                // Plain text tooltips keep the classic follow-the-cursor feel.
                const isCard = tooltip.classList.contains('flipbook-hotspot-tooltip-card');

                if (isLink && mouseEvent && !isCard) {
                    positionTooltipAtMouse(mouseEvent);
                } else if (isNewTarget) {
                    if (tooltipMouseMode) {
                        tooltip.style.translate = '';
                        tooltip.style.willChange = '';
                        tooltipMouseMode = false;
                    }
                    positionTooltip(hotspot);
                    // Card images are lazy; a late load changes the height and
                    // would leave the card parked where the pre-load size put it.
                    const img = tooltip.querySelector('.flipbook-hotspot-tooltip-image');
                    if (img && !img.complete) {
                        img.addEventListener('load', () => {
                            if (self.hotspotTooltipTarget === hotspot && !tooltipMouseMode)
                                positionTooltip(hotspot);
                        }, { once: true });
                    }
                }

                if (isNewTarget) {
                    tooltip.style.visibility = '';
                    tooltip.style.opacity = '';
                }
                // Idempotent: re-showing the current target (hover, then click
                // to pin) must put the card back up, not rely on isNewTarget.
                tooltip.classList.add('visible');
            } catch (e) {}
        };

        let tooltipMouseMode = false;
        const positionTooltipAtMouse = (e) => {
            if (!tooltipMouseMode) {
                tooltip.style.left = '0px';
                tooltip.style.top = '0px';
                tooltip.style.willChange = 'transform';
                tooltipMouseMode = true;
            }
            const wrapperRect = self.wrapper.getBoundingClientRect();
            const mouseX = e.clientX - wrapperRect.left;
            const mouseY = e.clientY - wrapperRect.top;
            const wrapperW = wrapperRect.width;
            const wrapperH = wrapperRect.height;
            const tooltipW = tooltip.offsetWidth;
            const tooltipH = tooltip.offsetHeight;
            const gap = 16;

            tooltip.classList.remove('tooltip-top', 'tooltip-bottom', 'tooltip-left', 'tooltip-right');

            let posX = mouseX - tooltipW / 2;
            let posY;

            if (mouseY > wrapperH / 2) {
                posY = mouseY - tooltipH - gap;
                tooltip.classList.add('tooltip-top');
            } else {
                posY = mouseY + gap;
                tooltip.classList.add('tooltip-bottom');
            }

            posX = Math.max(4, Math.min(posX, wrapperW - tooltipW - 4));
            posY = Math.max(4, Math.min(posY, wrapperH - tooltipH - 4));

            tooltip.style.translate = `${posX}px ${posY}px`;
        };

        const hideTooltip = () => {
            cancelHide();
            self.hotspotTooltipPinned = false;
            tooltip.classList.remove('visible');
            if (self.hotspotTooltipTarget?.hasAttribute('aria-expanded'))
                self.hotspotTooltipTarget.setAttribute('aria-expanded', 'false');
            self.hotspotTooltipTarget = null;
        };

        // Leaving a region does not close the card straight away: the cursor
        // needs a moment to cross from the region onto the card, which the
        // clamped placement can leave a small gap to.
        let hideTimer = null;
        function cancelHide() {
            if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; }
        }
        const scheduleHide = () => {
            cancelHide();
            hideTimer = setTimeout(() => { hideTimer = null; hideTooltip(); }, 260);
        };

        // Opens the card and keeps it open until the next click off it.
        // Returns false when the item has no rich card, so plain-text and
        // no-tooltip regions keep their original click behaviour.
        this.pinHotspotCard = (hotspot) => {
            const dataStr = hotspot.getAttribute('data-tooltip-data');
            if (!dataStr) return false;
            let data;
            try { data = JSON.parse(dataStr); } catch (e) { return false; }
            if (!data || typeof data !== 'object') return false;

            cancelHide();
            if (self.hotspotTooltipTarget === hotspot && self.hotspotTooltipPinned) {
                hideTooltip();
            } else {
                showTooltip(hotspot);
                self.hotspotTooltipPinned = true;
            }
            return true;
        };

        let lastPointerType = 'mouse';
        const notePointer = (e) => { lastPointerType = e.pointerType || 'mouse'; };
        this.wrapper.addEventListener('pointerdown', notePointer, true);
        this.wrapper.addEventListener('pointermove', notePointer, true);

        // Mouse hover
        this.wrapper.addEventListener('mouseover', (e) => {
            if (lastPointerType === 'touch') return;
            const hotspot = e.target.closest('.flipbook-hotspot');
            if (hotspot) {
                // Hovering a different region takes over from a pinned card.
                if (hotspot !== self.hotspotTooltipTarget) self.hotspotTooltipPinned = false;
                cancelHide();
                showTooltip(hotspot, e);
                return;
            }
            // Allow hovering over the tooltip itself
            if (e.target.closest('.flipbook-hotspot-tooltip')) {
                cancelHide();
                return;
            }
        });

        this.wrapper.addEventListener('mouseout', (e) => {
            if (lastPointerType === 'touch') return;
            const hotspot = e.target.closest('.flipbook-hotspot');
            const isTooltip = e.target.closest('.flipbook-hotspot-tooltip');
            if (!hotspot && !isTooltip) return;
            if (self.hotspotTooltipPinned) return;

            // Check if moving to the tooltip or to the hotspot
            const relTarget = e.relatedTarget;
            if (relTarget) {
                if (relTarget.closest('.flipbook-hotspot-tooltip') === tooltip) { cancelHide(); return; }
                if (relTarget.closest('.flipbook-hotspot') === self.hotspotTooltipTarget) { cancelHide(); return; }
            }

            scheduleHide();
        });

        // Follow mouse on link-type items — text tooltips only; cards stay
        // anchored to their region so the cursor can reach them.
        this.wrapper.addEventListener('mousemove', (e) => {
            const hotspot = e.target.closest('.flipbook-hotspot');
            if (hotspot && hotspot === self.hotspotTooltipTarget &&
                hotspot.classList.contains('flipbook-page-item-link') &&
                !tooltip.classList.contains('flipbook-hotspot-tooltip-card')) {
                positionTooltipAtMouse(e);
            }
        });

        // Quantity +/- buttons
        tooltip.addEventListener('click', (e) => {
            const qtyBtn = e.target.closest('[data-qty-delta]');
            if (!qtyBtn) return;
            e.preventDefault();
            e.stopPropagation();

            const delta = parseInt(qtyBtn.dataset.qtyDelta);
            const valueEl = tooltip.querySelector('.flipbook-hotspot-tooltip-qty-value');
            if (!valueEl) return;

            let qty = Math.max(1, parseInt(valueEl.textContent) + delta);
            valueEl.textContent = qty;

            // Update cart link quantity. Shopify links ("addtocart:handle")
            // keep their href untouched and carry the quantity in
            // data-quantity — see the tooltip render for why. Other links get
            // the quantity as a query parameter on the currently selected
            // variant, not on the variant the tooltip opened with.
            const cartBtn = tooltip.querySelector('[data-cart-base]');
            if (cartBtn) {
                const base = cartBtn.dataset.cartBase || '';
                cartBtn.dataset.quantity = String(qty);
                if (base.indexOf('addtocart:') !== 0) {
                    const vid = cartBtn.getAttribute('data-variant-id') || '';
                    const withVariant = vid ? base.replace(/(\bid=)\d+/, `$1${vid}`) : base;
                    const sep = withVariant.includes('?') ? '&' : '?';
                    cartBtn.href = `${withVariant}${sep}quantity=${qty}`;
                }
            }
        });

        // Gallery prev/next arrows
        tooltip.addEventListener('click', (e) => {
            const navBtn = e.target.closest('[data-gallery-nav]');
            if (!navBtn) return;
            e.preventDefault();
            e.stopPropagation();
            const gallery = tooltip.querySelector('.flipbook-hotspot-tooltip-gallery');
            const images = tooltip._galleryImages;
            if (!gallery || !images) return;
            const idx = ((parseInt(gallery.dataset.galleryIndex) || 0) +
                parseInt(navBtn.dataset.galleryNav) + images.length) % images.length;
            gallery.dataset.galleryIndex = idx;
            gallery.querySelector('.flipbook-hotspot-tooltip-image').src = images[idx];
            gallery.querySelectorAll('.flipbook-hotspot-tooltip-gallery-dot')
                .forEach((d, i) => d.classList.toggle('active', i === idx));
            const select = tooltip.querySelector('.flipbook-hotspot-tooltip-variant-select');
            if (select && !sameImage(select.options[select.selectedIndex]?.getAttribute('data-image'), images[idx])) {
                const opt = Array.from(select.options).find((o) => !o.disabled && sameImage(o.getAttribute('data-image'), images[idx]));
                if (opt) {
                    select.value = opt.value;
                    select.dispatchEvent(new Event('change'));
                }
            }
        });

        // Touch / click toggle (only for hotspot dots, not links)
        this.wrapper.addEventListener('click', (e) => {
            // Let tooltip action links and qty buttons work
            if (e.target.closest('.flipbook-hotspot-tooltip-btn')) return;
            if (e.target.closest('a.flipbook-hotspot-buy')) return;
            if (e.target.closest('[data-qty-delta]')) return;
            if (e.target.closest('[data-gallery-nav]')) return;

            const hotspot = e.target.closest('.flipbook-hotspot');
            if (hotspot) {
                // Links navigate normally — don't intercept their click
                const isLink = hotspot.classList.contains('flipbook-page-item-link');
                if (isLink) {
                    // …unless the region carries a product card: then the click
                    // pins the card open until the next click off it, and the
                    // card's own View product / Add to cart do the navigating.
                    // (Spotlight regions with a url pin from their own listener,
                    // which stops propagation before reaching here.)
                    if (self.pinHotspotCard(hotspot)) {
                        e.preventDefault();
                        e.stopPropagation();
                        return;
                    }
                    hideTooltip();
                    return;
                }

                // Hotspot with URL — navigate on click
                const hsUrl = hotspot.dataset.url;
                const hsPage = hotspot.dataset.page;
                if (hsUrl || hsPage || self.hotspotTooltipTarget !== hotspot) {
                    self.sendGAEvent({
                        event: 'flipbook_hotspot_click',
                        book_name: self.options.name,
                        page_number: self.currentPageValue,
                        url: hsUrl || undefined,
                        target_page: hsPage ? parseInt(hsPage) : undefined,
                        label: hotspot.getAttribute('aria-label') || undefined,
                        nonInteraction: true,
                    });
                }
                if (hsUrl) {
                    const target = hotspot.dataset.linkTarget || '_blank';
                    window.open(hsUrl, target);
                    hideTooltip();
                    e.preventDefault();
                    e.stopPropagation();
                    return;
                } else if (hsPage) {
                    self.goToPage(parseInt(hsPage));
                    hideTooltip();
                    e.preventDefault();
                    e.stopPropagation();
                    return;
                }

                if (hotspot.classList.contains('flipbook-hotspot--button') && self.pinHotspotCard(hotspot)) {
                    e.preventDefault();
                    e.stopPropagation();
                    return;
                }

                if (self.hotspotTooltipTarget === hotspot) {
                    hideTooltip();
                } else {
                    showTooltip(hotspot);
                }
                e.preventDefault();
                e.stopPropagation();
            } else if (!e.target.closest('.flipbook-hotspot-tooltip')) {
                // Clicked outside hotspot and tooltip — close
                if (self.hotspotTooltipTarget) hideTooltip();
            }
        });

        // Keyboard: Enter/Space activates a focused hotspot, Escape closes the card
        this.wrapper.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
                if (self.hotspotTooltipTarget) {
                    const target = self.hotspotTooltipTarget;
                    hideTooltip();
                    if (target.hasAttribute('tabindex')) target.focus({ preventScroll: true });
                    e.stopPropagation();
                }
                return;
            }
            if (e.key !== 'Enter' && e.key !== ' ') return;
            if (e.target.closest && e.target.closest('a.flipbook-hotspot-buy')) return;
            const hotspot = e.target.closest && e.target.closest('.flipbook-hotspot');
            if (!hotspot || hotspot.classList.contains('flipbook-page-item-link')) return;
            if (e.key === ' ' && hotspot.getAttribute('role') !== 'button') return;
            e.preventDefault();
            hotspot.click();
            // Keyboard-opened card gets focus so SR announces it; Escape returns focus.
            // The card animates visibility in, so retry once it's focusable.
            if (self.hotspotTooltipTarget === hotspot) {
                tooltip.focus({ preventScroll: true });
                if (document.activeElement !== tooltip) {
                    setTimeout(() => {
                        if (self.hotspotTooltipTarget === hotspot) tooltip.focus({ preventScroll: true });
                    }, 50);
                }
            }
        });
    }

    spotlight(url, title, description) {
        }

    showPreviewEndModal() {
        const o = this.options;

        let overlay = this.previewEndOverlay;
        if (!overlay) {
            overlay = document.createElement('div');
            overlay.className = 'flipbook-preview-modal-overlay';

            const card = document.createElement('div');
            card.className = 'flipbook-preview-modal';

            const closeButton = document.createElement('button');
            closeButton.className = 'flipbook-preview-modal-close';
            closeButton.innerHTML = `
				<svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
					<path d="M6 6L18 18" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
					<path d="M6 18L18 6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
				</svg>
			`;
            closeButton.onclick = () => this.hidePreviewEndModal();

            overlay.addEventListener('click', (event) => {
                if (event.target === overlay) this.hidePreviewEndModal();
            });

            const content = document.createElement('div');
            content.className = 'flipbook-preview-modal-content';

            card.appendChild(closeButton);
            card.appendChild(content);
            overlay.appendChild(card);
            this.wrapper.appendChild(overlay);

            this.previewEndOverlay = overlay;
            this.previewEndContent = content;
        }

        this.previewEndContent.innerHTML =
            o.previewMessage || '<div class="flipbook-preview-modal-default">' + this.getString('endOfPreview') + '</div>';
        overlay.classList.remove('flipbook-hidden');

        if (this._previewEndEsc) document.removeEventListener('keydown', this._previewEndEsc);
        this._previewEndEsc = (e) => {
            if (e.key === 'Escape') this.hidePreviewEndModal();
        };
        document.addEventListener('keydown', this._previewEndEsc);
    }

    hidePreviewEndModal() {
        if (this.previewEndOverlay) this.previewEndOverlay.classList.add('flipbook-hidden');
        if (this._previewEndEsc) {
            document.removeEventListener('keydown', this._previewEndEsc);
            this._previewEndEsc = null;
        }
    }

    showMenu() {
        this.menuTop.classList.remove('flipbook-hidden');
        this.menuBottom.classList.remove('flipbook-hidden');
    }

    hideMenu() {
        this.menuTop.classList.add('flipbook-hidden');
        this.menuBottom.classList.add('flipbook-hidden');
    }

    showCenterExpandButton() {
        if (!this.centerButtonExpand) {
            const btn = document.createElement('div');
            btn.className = 'flipbook-center-btn-expand';
            const icon = this.createSVGIcon('expand');
            btn.appendChild(icon);
            btn.addEventListener('click', () => {
                this.toggleExpand();
            });
            this.wrapper.appendChild(btn);
            this.centerButtonExpand = btn;
        }
        this.centerButtonExpand.classList.remove('flipbook-hidden');
    }

    hideCenterExpandButton() {
        if (this.centerButtonExpand) this.centerButtonExpand.classList.add('flipbook-hidden');
    }

    toggleMinimalView() {
        if (this.wrapperW < this.options.minimalViewBreakpoint && !this.lightbox && !this.fullscreenActive) {
            if (!this.minimalViewActive) {
                this.hideMenu();
                this.showCenterExpandButton();
                this.minimalViewActive = true;
                this.goToPage(1, true);
                this.updateBookLayerSize();
            }
        } else if (this.minimalViewActive) {
            this.showMenu();
            this.hideCenterExpandButton();
            this.minimalViewActive = false;
            this.updateBookLayerSize();
        }
    }

    updateCompactMode() {
        if (!this.elem) return;
        var threshold = this.options.compactBreakpoint || 600;
        var width = (this.wrapper || this.elem).getBoundingClientRect().width;
        var narrow = width > 0 && width < threshold;
        var touch = window.matchMedia('(pointer: coarse)').matches;
        var isCompact = (narrow && touch) || !!(this._railCompact && this.options.menuRail);
        if (isCompact !== this._compactActive) {
            this._compactActive = isCompact;
            this.elem.classList.toggle('flipbook-compact', isCompact);
            if (this.wrapper) this.wrapper.classList.toggle('flipbook-compact', isCompact);
            this.updateMenuSeparators();
        }
        var isSheets = narrow && (width < 640 || touch);
        if (isSheets !== this._sheetPanels) {
            this._sheetPanels = isSheets;
            this.elem.classList.toggle('flipbook-sheets', isSheets);
            if (this.wrapper) this.wrapper.classList.toggle('flipbook-sheets', isSheets);
        }
        this.fitCompactMenus();
    }

    menusOverflow() {
        const r = this.wrapper.getBoundingClientRect();
        return [this.menuBottom, this.menuTop].some((bar) => {
            if (!bar) return false;
            const items = Array.from(
                bar.querySelectorAll('.flipbook-menu-btn, .flipbook-currentPageHolder, .flipbook-menu-grouped')
            ).filter((item) => !item.closest('.flipbook-submenu') && item.offsetWidth);
            let minBottom = Infinity;
            let maxTop = -Infinity;
            const outside = items.some((item) => {
                const b = item.getBoundingClientRect();
                minBottom = Math.min(minBottom, b.bottom);
                maxTop = Math.max(maxTop, b.top);
                const pad = item.classList.contains('flipbook-menu-grouped') ? parseFloat(item.style.marginLeft) || 0 : 0;
                return b.left - pad < r.left - 0.5 || b.right + pad > r.right + 0.5;
            });
            return outside || (!this.options.menuRail && maxTop >= minBottom - 0.5);
        });
    }

    fitCompactMenus() {
        const el = this.wrapper;
        if (!el) return;
        const wasOverflow = el.classList.contains('flipbook-menu-overflow');
        el.classList.remove('flipbook-compact-tight', 'flipbook-menu-overflow');
        if (wasOverflow) this.updateMenuSeparators();
        if (this._compactActive) {
            el.classList.toggle('flipbook-compact-tight', this.menusOverflow());
        } else if (!this.options.menuRail && this.menusOverflow()) {
            el.classList.add('flipbook-menu-overflow');
            this.updateMenuSeparators();
        }
    }

    fitPageAudio() {
        if (!this.wrapper) return;
        var MIN_W = 130,
            MIN_H = 28;
        this.wrapper.querySelectorAll('audio.flipbook-page-item-audio').forEach(function (audio) {
            if (!audio.dataset.w) {
                audio.dataset.x = parseFloat(audio.style.left) || 0;
                audio.dataset.w = parseFloat(audio.style.width) || audio.offsetWidth;
                audio.dataset.h = parseFloat(audio.style.height) || audio.offsetHeight;
            }
            if (!audio.offsetWidth) return;
            var k = audio.getBoundingClientRect().width / audio.offsetWidth;
            if (!k) return;
            var pageW = audio.parentElement ? audio.parentElement.offsetWidth : 0;
            var w = Math.max(+audio.dataset.w, MIN_W / k);
            if (pageW) w = Math.min(w, Math.max(pageW, +audio.dataset.w));
            var h = Math.max(+audio.dataset.h, MIN_H / k);
            var x = +audio.dataset.x;
            if (pageW && x + w > pageW) x = Math.max(0, pageW - w);
            audio.style.left = x + 'px';
            audio.style.width = w + 'px';
            audio.style.height = h + 'px';
        });
    }

    _scheduleFitPageAudio() {
        var self = this;
        cancelAnimationFrame(this._fitAudioRaf);
        clearTimeout(this._fitAudioTimer);
        this._fitAudioRaf = requestAnimationFrame(function () {
            self.fitPageAudio();
        });
        this._fitAudioTimer = setTimeout(function () {
            self.fitPageAudio();
        }, 400);
    }

    resizeContainer() {
        if (this.options.minimalView) this.toggleMinimalView();
        if (!this.lightbox && !this.options.fullscreen && !this.elemStatic) {
            var pageRatio = this.pageW / this.pageH;
            var bookRatio = 2 * pageRatio;
            let width = this.elem.getBoundingClientRect().width;
            let ratio;

            if (this.options.viewMode == 'calendar') {
                ratio = pageRatio / (this.options.singlePageMode ? 1 : 2);
            } else if (this.options.viewMode == 'stack') {
                ratio = pageRatio / 1.15;
            } else if (this.options.isMobile && width < this.options.responsiveViewTreshold) {
                ratio = pageRatio;
            } else {
                ratio = bookRatio;
            }

            var newHeight = width / (this.options.containerRatio || ratio);

            // Never taller than the viewport. The height comes purely from the page
            // ratio, which on a wide-but-short window asks for far more than there
            // is — a 736px-wide phone in landscape wants ~1040px against a ~414px
            // window, leaving a book that has to be scrolled to be read. Runs again
            // on every window resize, so rotating re-fits.
            if (window.innerHeight > 0) newHeight = Math.min(newHeight, window.innerHeight);

            // newHeight += this.wrapper.clientHeight - this.bookLayer.clientHeight /* - 2 * this.bookVerticalPadding */;
            // newHeight += this.bottomMenuH;
            // newHeight += this.topMenuH;
            if (this.elemH != newHeight) {
                this.elemH = newHeight;

                this.elem.style.height = newHeight + 'px';
            }
        }
        this.resize();
    }

    addEventListeners() {
        this.handleResize = () => {
            this.resizeContainer();
            this.scheduleRefit();
        };
        this.handleKeydown = (e) => {
            if (e.key === 'Tab' && this.autoHideActive()) this.wakeMenu();
            if (e.target && e.target.closest && e.target.closest('input, textarea, select, [contenteditable="true"]')) {
                return;
            }

            if (!this.Book.enabled) {
                return;
            }

            if (!this.options.lightBox && document.body.classList.contains('flipbook-overflow-hidden')) {
                return;
            }

            if (!this.fullscreenActive && document.body.classList.contains('flipbook-fullscreen')) {
                return;
            }

            if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) {
                return;
            }

            if (
                !(this.options.arrowsAlwaysEnabledForNavigation && (e.keyCode == 37 || e.keyCode == 39)) &&
                !(
                    this.options.lightBox ||
                    this.fullscreenActive ||
                    (!this.options.arrowsDisabledNotFullscreen && !this.pageCanScroll())
                )
            ) {
                return;
            }

            switch (e.keyCode) {
                case 37:
                    this.zoom > 1 ? this.moveBook('left') : this.prevPage();
                    break;
                case 38:
                    this.zoom > 1 ? this.moveBook('up') : this.nextPage();
                    break;
                case 39:
                    this.zoom > 1 ? this.moveBook('right') : this.nextPage();
                    break;
                case 33:
                    this.prevPage();
                    break;
                case 34:
                    this.nextPage();
                    break;
                case 36:
                    this.firstPage();
                    break;
                case 35:
                    this.lastPage();
                    break;
                case 40:
                    this.zoom > 1 ? this.moveBook('down') : this.prevPage();
                    break;
                default:
                    return;
            }
            if (e.keyCode != 37 && e.keyCode != 39) e.preventDefault();
        };
        this.handleFs = () => this.handleFsChange();
        this.handleOrientation = () => {
            // iOS reports the pre-rotation viewport for a beat and then fires nothing
            // once it settles, so a single pass reads stale metrics and sticks.
            this.refitViewport();
            this.scheduleRefit();
        };

        window.addEventListener('resize', this.handleResize);
        window.addEventListener('orientationchange', this.handleOrientation);
        document.addEventListener('keydown', this.handleKeydown);

        document.addEventListener('MSFullscreenChange', this.handleFs);
        document.addEventListener('mozfullscreenchange', this.handleFs);
        document.addEventListener('webkitfullscreenchange', this.handleFs);
        document.addEventListener('fullscreenchange', this.handleFs);
        if (this.options.hostFullscreen && window.self !== window.top) {
            this.handleHostFs = (e) => {
                if (e.source !== window.parent || !e.data || e.data.type !== 'r3dHostFullscreen') return;
                if (e.data.on || !this.fullscreenActive) return;
                this.fullscreenActive = false;
                this.toggleIcon(this.btnExpand, true);
                this.refitViewport();
                this.scheduleRefit();
            };
            window.addEventListener('message', this.handleHostFs);
        }
    }

    removeEventListeners() {
        window.removeEventListener('resize', this.handleResize);
        window.removeEventListener('orientationchange', this.handleOrientation);
        document.removeEventListener('keydown', this.handleKeydown);

        document.removeEventListener('MSFullscreenChange', this.handleFs);
        document.removeEventListener('mozfullscreenchange', this.handleFs);
        document.removeEventListener('webkitfullscreenchange', this.handleFs);
        document.removeEventListener('fullscreenchange', this.handleFs);
        if (this.handleHostFs) window.removeEventListener('message', this.handleHostFs);
    }

    onBookCreated() {
        var o = this.options;

        var self = this;

        var root = document.documentElement;
        root.style.setProperty('--flipbook-link-color', this.options.linkColor);
        root.style.setProperty('--flipbook-link-color-hover', this.options.linkColorHover);
        root.style.setProperty('--flipbook-link-opacity', this.options.linkOpacity);

        this.elemStatic = getComputedStyle(this.elem).position == 'static';

        this.resizeContainer();

        this.addEventListeners();

        this.resizeObserver = new ResizeObserver((entries) => {
            self.resizeContainer();
            self.updateCompactMode();
        });

        this.resizeObserver.observe(this.elem);

        // Initial compact check
        this.updateCompactMode();

        this.resizeObserver2 = new ResizeObserver(() => {
            self.updateCompactMode();
            self.resize();
        });

        this.resizeObserver2.observe(this.bookLayer);

        // The zoom limits computed during createBook() can predate the menu being laid
        // out — overlayMenuReach() then measures nothing and the book is sized as if no
        // menu were there, too big and overlapping the pill, until the next resize
        // corrects it. Re-fit on the next frame, and again once things have settled.
        requestAnimationFrame(() => this.refitViewport());
        this.scheduleRefit();

        this.playBgMusic();

        if (o.lightboxCloseOnBack) {
            window.onpopstate = function () {
                if (self.Book.enabled && self.lightbox && self.lightbox.lightboxOpened) {
                    if (!window.location.hash) {
                        self.lightbox.closeLightbox(true);
                    }
                }
            };
        }

        if (this.options.viewMode != 'scroll') {
            this.bookLayer.addEventListener(
                'wheel',
                function (e) {
                    if (e.ctrlKey) {
                        e.preventDefault();
                    }

                    if (!this.Book.enabled) return;

                    if (!this.options.lightBox && !this.fullscreenActive && !e.ctrlKey && !this.options.wheelZoomAlways) {
                        if (this.options.wheelDisabledNotFullscreen || this.pageCanScroll()) {
                            return;
                        }
                    }

                    const deltaX = e.deltaX || -e.wheelDeltaX || -e.detail;
                    const deltaY = e.deltaY || -e.wheelDeltaY || -e.detail;

                    if (Math.abs(deltaY) > 0 && Math.abs(deltaY) > Math.abs(deltaX)) {
                        e.preventDefault();
                        // Trackpad pinch fires wheel + ctrlKey at 30+/sec.
                        // Going through zoomIn/zoomOut with options.zoomTime
                        // animation lets each event cancel the previous
                        // animation before it completes (PanZoom._zoomAnim.
                        // stop() at start of each zoom call), so scale
                        // never actually advances. Skip animation for
                        // wheel-driven zoom — call zoomTo with time=0.
                        // Webgl already does this internally; matches.
                        const factor = deltaY > 0 ? 1 / this.options.zoomStep : this.options.zoomStep;
                        this.zoomTo(this.zoom * factor, 0, e);
                        return false;
                    }
                }.bind(this),
                { passive: false }
            );

            // Mac Safari trackpad pinch fires gesturestart/change/end
            // (Safari-specific) and may suppress the synthesized wheel
            // events that PanZoom's gesture-block preventDefaults. Wire
            // gesture events directly to main.zoomTo using e.scale (Safari's
            // pinch scale, 1 = no change). e.scale is relative to
            // gesturestart, so we capture this.zoom there as the baseline.
            let _pinchStartZoom = 1;
            this.bookLayer.addEventListener('gesturestart', function (e) {
                e.preventDefault();
                _pinchStartZoom = this.zoom;
            }.bind(this));
            this.bookLayer.addEventListener('gesturechange', function (e) {
                e.preventDefault();
                if (typeof e.scale !== 'number' || this._pressing) return;
                this.zoomTo(_pinchStartZoom * e.scale, 0, typeof e.clientX === 'number' ? e : undefined);
            }.bind(this));
            this.bookLayer.addEventListener('gestureend', (e) => e.preventDefault());
        }

        if (self.options.contentOnStart) {
            this.toggleToc(true);
        } else if (self.options.thumbnailsOnStart) {
            this.options.thumbsStyle = 'side';
            this.toggleThumbs(true);
        } else if (self.options.searchOnStart) {
            this.toggleSearch(true);
            if (typeof this.options.searchOnStart == 'string') {
                const input = this.thumbs.findInput;
                input.value = this.options.searchOnStart;
                const event = new KeyboardEvent('keyup', { bubbles: true });
                input.dispatchEvent(event);
            }
        }

        if (o.autoplayOnStart) {
            this.toggleAutoplay(true);
        }

        this.resize();
        this.Book.zoomTo(o.zoomMin);
        this.updateCurrentPage();

        this.goToPage(Number(o.startPage), true);

        if (!o.lightBox) {
            this._openPending = true;
            this.updateCurrentPage();
        }

        if (o.onbookcreated) {
            o.onbookcreated.call(this);
        }
        this.bookCreated = true;
    }

    initSound() {
        if (this.options.flipSound && this.options.assets && this.options.assets.flipMp3) {
            const AC = window.AudioContext || window.webkitAudioContext;
            if (AC) {
                try {
                    this._audioCtx = new AC();
                    fetch(this.options.assets.flipMp3)
                        .then((r) => r.arrayBuffer())
                        .then((buf) => this._audioCtx.decodeAudioData(buf))
                        .then((decoded) => { this._flipBuffer = decoded; })
                        .catch(() => {});

                    // Mobile browsers start the context suspended and only honour
                    // resume() from inside a user gesture. One attempt is not enough: if
                    // it is refused there is no second chance, and every later resume()
                    // comes from a flip callback rather than a gesture, so it is ignored
                    // — the book then flips silently until something else unlocks it.
                    // touchstart matters most: Safari does not treat a drag's touchend as
                    // user activation, so flipping by dragging never unlocked the context
                    // — every flip queued a source at time 0 and they all fired together
                    // on the next tap.
                    const events = ['touchstart', 'touchend', 'pointerdown', 'pointerup', 'click'];
                    const done = () => events.forEach((t) => document.removeEventListener(t, unlock, true));
                    const unlock = () => {
                        if (!this._audioCtx) return done();
                        // Do NOT tear these down once running: iOS re-suspends the
                        // context between gestures, so every gesture has to be able to
                        // resume it again. resume() is only honoured at a gesture —
                        // issued from a flip callback it stays pending until the next
                        // tap, which is what fired every queued flip at once.
                        if (this._audioCtx.state === 'running') return;
                        this._audioCtx.resume().catch(() => {});
                        // Starting a source inside the gesture is what actually unlocks
                        // WebAudio on iOS; a 1-sample silent buffer makes no noise.
                        try {
                            const s = this._audioCtx.createBufferSource();
                            s.buffer =
                                this._silentBuffer ||
                                (this._silentBuffer = this._audioCtx.createBuffer(1, 1, 22050));
                            s.connect(this._audioCtx.destination);
                            s.start(0);
                        } catch (e) {}
                    };
                    events.forEach((t) => document.addEventListener(t, unlock, { capture: true }));
                    this._releaseFlipSoundUnlock = done;
                } catch (e) {}
            }
        }

        if (this.options.backgroundMusic) {
            // Determine the URL
            let bgMusicUrl = null;

            // If it's a string (i.e., a custom URL)
            if (typeof this.options.backgroundMusic === 'string') {
                bgMusicUrl = this.options.backgroundMusic;
            }
            // If it's true/boolean and you have a default mp3 set up in assets
            else if (this.options.assets && this.options.assets.backgroundMp3) {
                bgMusicUrl = this.options.assets.backgroundMp3;
            }

            if (bgMusicUrl) {
                this.backgroundMusic = document.createElement('audio');
                this.backgroundMusic.preload = 'auto';
                this.backgroundMusic.autoplay = !(this.options.backgroundMusicOnAutoplay && this.options.btnAutoplay?.enabled);
                this.backgroundMusic.loop = true;

                var bgMusicSource = document.createElement('source');
                bgMusicSource.src = bgMusicUrl;
                bgMusicSource.type = 'audio/mpeg';
                this.backgroundMusic.appendChild(bgMusicSource);

                // Optionally, append to document to trigger playback on some browsers
                document.body.appendChild(this.backgroundMusic);
            }
        }
    }

    touchSwipe(element, callback) {
        let startX, startY, startTime;
        let lastX, lastY;
        let startDistance;
        let pinchPrevMid = null;
        let isSwiping = false;
        let isPinching = false;
        let fingerCount = 0;
        let touchStarted = false;
        // Axis a one-finger touch has committed to: null until it moves far enough
        // to tell, then 'x' (drag the page) or 'y' (leave it to the browser to
        // scroll). Without this a mostly-vertical swipe with a few pixels of sideways
        // travel starts a page drag and the reader can't scroll past the book.
        let dragAxis = null;
        const AXIS_LOCK_PX = 10;

        function calculateDistance(touches) {
            if (touches.length < 2) {
                return 0;
            }
            let dx = touches[0].clientX - touches[1].clientX;
            let dy = touches[0].clientY - touches[1].clientY;
            return Math.sqrt(dx * dx + dy * dy);
        }

        function calculateDirectionAndDistance(currentX, currentY) {
            return {
                distanceX: currentX - startX,
                distanceY: currentY - startY,
            };
        }

        function getTouchObject(e) {
            return e.type.includes('mouse') ? e : e.touches[0];
        }

        var self = this;
        function startHandler(e) {
            if (e.type === 'touchstart') {
                touchStarted = true;
            } else if (e.type === 'mousedown' && touchStarted) {
                return;
            } else if (self.catalogCardHit(e.target) && !e.target.closest('button, input, select, textarea, .r3d-slot')) {
                /* card link: fall through to the drag */
            } else if (
                /* The page-corner click areas are flip affordances, not
                   content links: a press there has to be able to become a page
                   drag. Every other anchor still bails out so links stay
                   clickable and selectable. */
                (e.target.tagName === 'A' && !e.target.classList.contains('pageClickArea')) ||
                e.target.tagName === 'SPAN' ||
                e.target.tagName === 'MARK'
            ) {
                self.trigger('disableIScroll');
                return;
            } else if (e.target.closest('.flipbook-page-html-only') && e.target.closest('p, h1, h2, h3, h4, h5, h6, span, li, td, th, dt, dd, label, blockquote, figcaption, a, button, input, select, textarea, [onclick]')) {
                self.trigger('disableIScroll');
                return;
            } else if (e.target.closest('.flipbook-page-html-only') && e.target.matches('.cat-page div')) {
                // Catalog pages hit-test only content elements (pointer-events
                // rules in the injected catalog CSS), so a div target is a bare
                // text container — run native selection instead of a page drag.
                self.trigger('disableIScroll');
                return;
            }
            self.trigger('enableIScroll');

            let touchObj = getTouchObject(e);
            startX = touchObj.clientX;
            startY = touchObj.clientY;
            startTime = new Date().getTime();
            isSwiping = true;
            dragAxis = null;
            self._swipeMoved = false;
            fingerCount = e.touches ? e.touches.length : 1;
            callback(e, 'start', null, 0, 0, fingerCount);
            element.addEventListener('mousemove', moveHandler);
            element.addEventListener('touchmove', moveHandler, { passive: false });
        }

        function moveHandler(e) {
            let touchObj = getTouchObject(e);
            let { distanceX, distanceY } = calculateDirectionAndDistance(touchObj.clientX, touchObj.clientY);

            lastX = touchObj.clientX;
            lastY = touchObj.clientY;

            /* Past a few pixels this press is a drag, not a click — the page
               click areas use this to stay silent so a dragged flip is not
               committed twice, once by the swipe and once by the anchor. */
            if (Math.abs(distanceX) + Math.abs(distanceY) > 6) self._swipeMoved = true;

            if (isSwiping && e.type === 'mousemove') {
                e.preventDefault();
                callback(e, 'move', distanceX, distanceY, 0, 1);
            } else if (e.touches && e.touches.length === 2) {
                e.preventDefault();
                const midX = (e.touches[0].clientX + e.touches[1].clientX) / 2;
                const midY = (e.touches[0].clientY + e.touches[1].clientY) / 2;
                const currentDistance = calculateDistance(e.touches);
                if (!isPinching) startDistance = currentDistance;
                const scale = startDistance ? currentDistance / startDistance : 1;

                if (isPinching) {
                    // Midpoint travel since the last frame — the consumer pans
                    // the zoomed book by it, so two fingers zoom and pan at
                    // once (previously only the finger spread was read).
                    const dMid = { x: midX - pinchPrevMid.x, y: midY - pinchPrevMid.y };
                    pinchPrevMid = { x: midX, y: midY };
                    callback(e, 'pinch', scale, dMid, 0, 2);
                } else {
                    isPinching = true;
                    pinchPrevMid = { x: midX, y: midY };
                    callback(e, 'pinchstart', scale, { x: 0, y: 0 }, 0, 2);
                }
            } else if (e.touches && e.touches.length === 1) {
                // Don't preventDefault on 1-finger touchmove. Native
                // browser pan is already suppressed by the bookLayer's
                // touch-action: none (set via the .flipbook-zoomed-in
                // class when zoom > 1, or pan-y / pan-x pan-y in other
                // modes). preventDefault here additionally suppresses
                // the corresponding pointermove events on iOS Safari,
                // which breaks PanZoom (book3 / 2d) and any other JS
                // pointer-event-based pan logic.

                // Scroll mode is driven by vertical dragging, and a zoomed-in page
                // pans in both axes — in those two cases every direction belongs to
                // the book, so no lock.
                const axisLockable = self.options.viewMode !== 'scroll' && !(self.zoom > 1);
                const bookAxis = self.options.viewMode === 'calendar' ? 'y' : 'x';
                if (axisLockable) {
                    if (dragAxis === null) {
                        const adx = Math.abs(distanceX);
                        const ady = Math.abs(distanceY);
                        // Too early to tell — stay out of the way rather than guess.
                        if (adx + ady < AXIS_LOCK_PX) return;
                        dragAxis = adx > ady ? 'x' : 'y';
                    }
                    // Committed to scrolling: ignore the rest of this touch so
                    // touch-action: pan-y can do its job.
                    if (dragAxis !== bookAxis) return;
                }

                callback(e, 'move', distanceX, distanceY, 0, 1);
            }
        }

        function endHandler(e) {
            self.trigger('enableIScroll');
            if (e.type === 'touchend' || e.type === 'mouseup') {
                setTimeout(function () {
                    touchStarted = false;
                }, 300);
            }

            let touchObj = e.changedTouches ? e.changedTouches[0] : e;
            let { distanceX, distanceY } = calculateDirectionAndDistance(touchObj.clientX, touchObj.clientY);
            let duration = new Date().getTime() - startTime;

            if (isSwiping) {
                isSwiping = false;
                // A touch that committed to scrolling reports no travel, so its
                // release can't be read as a flip.
                const scrolled = dragAxis !== null && dragAxis !== (self.options.viewMode === 'calendar' ? 'y' : 'x');
                const endX = scrolled ? 0 : distanceX;
                const endY = scrolled ? 0 : distanceY;
                callback(e, 'end', endX, endY, duration, e.changedTouches ? e.changedTouches.length : 1);
            }

            if (isPinching) {
                isPinching = false;
                callback(e, 'pinchend', null, 0, 0, 2);
            }
            removeEventListeners();
        }

        function cancelHandler(e) {
            if (e.type === 'mouseleave' && touchStarted) return;
            setTimeout(function () {
                touchStarted = false;
            }, 300);

            let duration = new Date().getTime() - startTime;
            let { distanceX, distanceY } = calculateDirectionAndDistance(lastX, lastY);

            if (isSwiping) {
                isSwiping = false;
                callback(e, 'cancel', distanceX, distanceY, duration, 1);
            }
            if (isPinching) {
                isPinching = false;
                callback(e, 'pinchcancel', distanceX, distanceY, duration, 2);
            }
            removeEventListeners();
        }

        function removeEventListeners() {
            element.removeEventListener('mousemove', moveHandler);
            element.removeEventListener('touchmove', moveHandler);
        }

        element.addEventListener('mousedown', startHandler);
        element.addEventListener('touchstart', startHandler);
        element.addEventListener('mouseup', endHandler);
        element.addEventListener('touchend', endHandler);
        element.addEventListener('mouseleave', cancelHandler);
        element.addEventListener('touchcancel', cancelHandler);
    }

    initListeners() {
        this.wrapper.addEventListener('pointerdown', (e) => {
            this.deselectText();
        });
    }

    initSwipe() {
        var self = this;

        let zooming = false;
        let pinching = false;
        let textSelect = false;
        this.touchSwipe(this.book, function (e, phase, distanceX, distanceY, duration, fingerCount) {
            textSelect = self.tool == 'toolSelect' || self.options.pageDragDisabled;

            if (phase == 'start' || phase == 'pinchstart') self._pressing = true;
            if (phase == 'end' || phase == 'cancel' || phase == 'pinchend' || phase == 'pinchcancel') {
                self._pressing = false;
                if (self.autoHideActive() && !self._menuIdle) self.wakeMenu();
            }

            if (phase == 'start') {
                self.zoomStart = self.zoom;
                try {
                    self.currentPageInput.blur();
                } catch (e) {}
                const pageHtmlClicked = e.target.closest('.flipbook-page-html');
                if (pageHtmlClicked) {
                    pageHtmlClicked.classList.add('mousedown');
                    self._pressedPageHtml = pageHtmlClicked;
                }
                // Prevent unwanted text selection during a mouse-drag page
                // flip. The browser starts a selection on mousedown and
                // extends it through mousemove; setting user-select:none on
                // body suppresses that without breaking focus or other
                // mousedown side effects. Touch is unaffected — touch
                // selection is long-press, not initial touchstart. Skipped
                // when the user's active tool is text-select.
                if (!textSelect && e.type === 'mousedown') {
                    document.body.style.userSelect = 'none';
                    document.body.style.webkitUserSelect = 'none';
                }
            }

            if (phase == 'pinchstart') {
                self.zoomStart = self.zoom;
                if (self.options.viewMode == 'scroll' && self.Book && self.Book.viewport) self.Book.viewport.style.overflow = 'hidden';
            }

            if (fingerCount > 1 && phase == 'pinch') {
                const scale = distanceX;
                if (self.Book) self.Book._gestureZoom = true;
                let pinchZoom = self.zoomStart * scale;
                if (self.options.viewMode == 'scroll') pinchZoom = Math.max(pinchZoom, Math.min(self.zoomStart, self.options.zoomMin));
                self.zoomTo(pinchZoom, 0, e);
                // Two-finger pan: midpoint travel pans the zoomed book. Only
                // while actually zoomed in — at rest zoom it would drag the
                // book off its centered fit.
                if (
                    distanceY &&
                    typeof distanceY.x === 'number' &&
                    self.Book &&
                    self.Book._panBy &&
                    (!self.Book.isZoomed || self.Book.isZoomed())
                ) {
                    self.Book._panBy(distanceY.x, distanceY.y);
                }
                pinching = true;
            }

            if (phase == 'end' && !pinching) {
                const tap =
                    e.touches &&
                    Math.abs(distanceX) < 10 &&
                    Math.abs(distanceY) < 10 &&
                    duration < 300 &&
                    !e.target.closest(
                    'a, button, input, select, textarea, .flipbook-hotspot, .flipbook-page-item, .flipbook-menuBottom, .flipbook-menuTop, .flipbook-nav'
                );
                if (self.options.doubleClickZoomDisabled && tap) self.onSingleTap();
                if (!self.options.doubleClickZoomDisabled) {
                    if (!self.clickTimer && e.touches) {
                        self.clickTimer = setTimeout(function () {
                            delete self.clickTimer;
                            if (tap) self.onSingleTap();
                        }, 300);
                    } else {
                        clearTimeout(self.clickTimer);
                        delete self.clickTimer;
                        const pageHtmlClicked = e.target.closest('.flipbook-page-html');
                        const isLinkBtn =
                            e.target.closest('.r3d-link-btn') || e.target.closest('.flipbook-has-buttons') || e.target.closest('.flipbook-hotspot');
                        const isInteractive =
                            self.catalogCardHit(e.target) !== 'cold' && e.target.closest('a, button, input, select, textarea, [onclick]');

                        if (pageHtmlClicked && !distanceX && !distanceY && !isLinkBtn && !isInteractive && self.zoomAvailable !== false) {
                            var t = self.options.zoomTime;

                            // zoomMax/2 can fall below the resting (fit) zoom when the zoom
                            // range is narrow, making a page click zoom *out* instead of in.
                            // Clamp so the target is always a real zoom-in (>= 2x zoomMin)
                            // but never above zoomMax.
                            var clickZoomTarget = Math.min(
                                self.options.zoomMax,
                                Math.max(self.options.zoomMax / 2, self.options.zoomMin * 2, self.getSharpZoom())
                            );
                            if (self.zoom > 1) {
                                self.zoomTo(self.options.zoomMin, t, e);
                            } else {
                                self.zoomTo(clickZoomTarget, t, e);
                            }
                        }
                    }
                }
                /* A quick, still press is a click — the double-click zoom's
                   business, not the book's. Unless the hover lift has a page
                   part open, in which case that click is the flip the
                   affordance offered, so let the book have it. */
                const travel = self.options.viewMode === 'calendar' ? distanceY : distanceX;
                if (Math.abs(travel) < 5 && duration < 200 && !(self.Book && self.Book._pressDir)) {
                    zooming = true;
                }
            }

            if (!zooming && !pinching && !textSelect) {
                self.Book.onSwipe(e, phase, distanceX, distanceY, duration, fingerCount);
            } else {
            }
            zooming = false;

            // Restore body user-select on any end-of-gesture phase.
            if (phase == 'end' || phase == 'cancel' || phase == 'pinchend' || phase == 'pinchcancel') {
                if (self._pressedPageHtml) {
                    self._pressedPageHtml.classList.remove('mousedown');
                    self._pressedPageHtml = null;
                }
                document.body.style.userSelect = '';
                document.body.style.webkitUserSelect = '';
            }

            if (phase == 'pinchend' || phase == 'pinchcancel') {
                pinching = false;
                if (self.options.viewMode == 'scroll' && self.Book && self.Book.viewport) self.Book.viewport.style.overflow = '';
                // Deferred while the gesture ran: zoom side effects (UI
                // classes, swipe gating) and the texture tier load.
                if (self.Book && self.Book._gestureZoom) {
                    self.Book._gestureZoom = false;
                    self.zoomLevelHandled = null;
                    self.onZoom(self.zoom);
                    if (self.Book.loadPages) self.Book.loadPages();
                }
            }
        });

        this.swipeEnabled = true;
    }

    createSVGIcon(name, reverse = false) {
        const o = this.options;
        const iconSet = o.iconSet || 'fontawesome';
        const isLucide = iconSet === 'lucide';
        const lucideIcon = isLucide ? FLIPBOOK?.Main?.icons?.lucide?.[name] : null;
        const icon = lucideIcon ?? FLIPBOOK?.Main?.icons?.fontawesome?.[name] ?? FLIPBOOK?.Main?.icons?.[name];
        if (!icon) return null;

        const useLucide = isLucide && !!lucideIcon;
        const [w, h, d] = icon;

        const svgNS = 'http://www.w3.org/2000/svg';
        const svg = document.createElementNS(svgNS, 'svg');
        svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
        svg.setAttribute('height', '1em');
        svg.setAttribute('aria-hidden', 'true');
        svg.setAttribute('focusable', 'false');

        svg.classList.add('flipbook-icon');
        if (reverse) svg.classList.add('flipbook-icon-reverse');

        svg._isLucide = useLucide;

        if (useLucide) {
            svg.style.setProperty('fill', 'none', 'important');
            svg.setAttribute('stroke', 'currentColor');
            svg.setAttribute('stroke-width', o.iconStrokeWidth || 2);
            svg.setAttribute('stroke-linecap', 'round');
            svg.setAttribute('stroke-linejoin', 'round');
            svg.innerHTML = d;
        } else {
            if (o.iconStrokeWidth) {
                svg.setAttribute('fill', 'none');
                svg.setAttribute('stroke', 'currentColor');
                svg.setAttribute('stroke-width', o.iconStrokeWidth);
            } else {
                svg.setAttribute('stroke-width', '1');
            }
            const path = document.createElementNS(svgNS, 'path');
            path.setAttribute('d', d);
            svg.appendChild(path);
        }

        return svg;
    }

    // Floating buttons and the page counter share one pill per menu container.
    // The wrapper is created lazily so the outer menu keeps its L/C/R flex behavior.
    getFloatingPill(menu) {
        if (!menu._floatingPill) {
            var o = this.options;
            var pill = document.createElement('div');
            pill.className = 'flipbook-menu-grouped';
            pill.style.background = o.floatingBtnBackground;
            pill.style.borderRadius = o.floatingBtnRadius + 'px';
            pill.style.boxShadow = o.floatingBtnShadow;
            pill.style.margin = o.floatingBtnMargin + 'px';
            pill.style.padding = '2px';
            pill.style.pointerEvents = 'auto';
            pill.style.display = 'flex';
            pill.style.alignItems = 'center';
            pill.style.gap = '2px';
            menu._floatingPill = pill;
            menu.appendChild(pill);
        }
        return menu._floatingPill;
    }

    createButton(btn) {
        var o = this.options;
        var isLucide = (o.iconSet || 'fontawesome') === 'lucide';
        var inToolsMenu = btn.toolsMenu && o.btnTools.enabled;
        var floating =
            !inToolsMenu &&
            ((btn.vAlign === 'top' && o.menu2Transparent) || (btn.vAlign !== 'top' && o.menuTransparent));
        // When floating, buttons group into a pill on their menu container.
        // Individual button pill styling (bg, radius, shadow, margin) moves to the menu container.
        var bgColor = btn.background || (floating ? 'none' : o.btnBackground);
        var bgColorHover = btn.backgroundHover || (floating ? o.floatingBtnBackgroundHover : o.btnBackgroundHover);
        var color = btn.color || (floating ? o.floatingBtnColor : inToolsMenu ? '' : o.btnColor);
        var colorHover = btn.colorHover || (floating ? o.floatingBtnColorHover : inToolsMenu ? '' : o.btnColorHover);
        var textShadow = floating ? o.floatingBtnTextShadow : o.btnTextShadow;
        var radius = btn.radius || (floating ? 999 : o.btnRadius);
        var border = btn.border || (floating ? o.floatingBtnBorder : o.btnBorder);
        var margin = floating ? 0 : o.btnMargin;
        var shadow = floating ? 'none' : o.btnShadow;
        // Floating buttons use tighter padding so the pill stays compact (44px tall with default icon)
        var paddingV = floating ? o.btnPaddingV + 1 : o.btnPaddingV;
        var paddingH = floating ? o.btnPaddingH + 1 : o.btnPaddingH;
        var $btn = document.createElement('span');
        var btnSize = btn.size || o.btnSize;

        if (inToolsMenu) {
            bgColor = 'none';
            bgColorHover = 'none';
        }

        function addCSS(btn) {
            btn.style.margin = `${margin}px`;
            btn.style.padding = `${paddingV}px ${paddingH}px`;
            btn.style.borderRadius = `${radius}px`;
            btn.style.boxShadow = shadow;
            btn.style.border = border;
            btn.style.color = color;
            if (btn.$icon._isLucide) {
                btn.$icon.style.stroke = color;
            } else {
                btn.$icon.style.fill = color;
            }
            if (btn.$iconAlt) {
                if (btn.$iconAlt._isLucide) {
                    btn.$iconAlt.style.stroke = color;
                } else {
                    btn.$iconAlt.style.fill = color;
                }
            }
            btn.style.background = bgColor;
            btn.style.textShadow = textShadow;
            btn.style.width = `${btnSize}px`;
            btn.style.height = `${btnSize}px`;

            if (color) {
                btn.classList.remove('skin-color');
            }
            if (bgColor) {
                btn.classList.remove('skin-color-bg');
            }
        }

        const iconName = btn.svg || btn.name.replace('btn', '').toLowerCase();

        $btn.$icon = this.createSVGIcon(iconName, btn.iconReverse);
        $btn.appendChild($btn.$icon);

        if (btn.svgAlt) {
            $btn.$iconAlt = this.createSVGIcon(btn.svgAlt, btn.iconReverse);
            $btn.appendChild($btn.$iconAlt);
            $btn.$iconAlt.classList.add('flipbook-hidden');
        }

        addCSS($btn);

        if (btn.onclick) {
            $btn.addEventListener('click', function () {
                btn.onclick();
            });
        }

        // Keyboard accessibility: buttons are <span>s, so they need an
        // explicit role, tab stop and Enter/Space activation.
        $btn.tabIndex = 0;
        $btn.setAttribute('role', 'button');
        if (btn.title) $btn.setAttribute('aria-label', btn.title);
        $btn.addEventListener('keydown', function (e) {
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                $btn.click();
            }
        });

        if (colorHover || bgColorHover) {
            $btn.addEventListener('pointerenter', function (e) {
                if (e.pointerType === 'touch' || this.classList.contains('disabled')) return;
                var prop = $btn.$icon._isLucide ? 'stroke' : 'fill';
                $btn.$icon.style[prop] = colorHover;
                // Floating buttons: bg on wrapper (pill hover); otherwise on icon
                if (floating) {
                    $btn.style.background = bgColorHover;
                } else {
                    $btn.$icon.style.background = bgColorHover;
                }
                if ($btn.$iconAlt) {
                    var propAlt = $btn.$iconAlt._isLucide ? 'stroke' : 'fill';
                    $btn.$iconAlt.style[propAlt] = colorHover;
                    if (!floating) $btn.$iconAlt.style.background = bgColorHover;
                }
            });

            $btn.addEventListener('pointerleave', function () {
                var prop = $btn.$icon._isLucide ? 'stroke' : 'fill';
                $btn.$icon.style[prop] = color;
                if (floating) {
                    $btn.style.background = bgColor;
                } else {
                    $btn.$icon.style.background = bgColor;
                }
                if ($btn.$iconAlt) {
                    var propAlt = $btn.$iconAlt._isLucide ? 'stroke' : 'fill';
                    $btn.$iconAlt.style[propAlt] = color;
                    if (!floating) $btn.$iconAlt.style.background = bgColor;
                }
            });
        }

        var menu;

        if (inToolsMenu) {
            menu = this.toolsMenu;
            var span = document.createElement('span');
            span.textContent = btn.title;
            span.classList.add('skin-color');
            $btn.appendChild(span);
        } else if (btn.vAlign === 'top') {
            if (o.menu2Floating) {
                menu = this.menuTC;
            } else if (btn.hAlign === 'left') {
                menu = this.menuTL;
            } else if (btn.hAlign === 'right') {
                menu = this.menuTR;
            } else {
                menu = this.menuTC;
            }
        } else {
            if (o.menuFloating) {
                menu = this.menuBC;
            } else if (btn.hAlign === 'left') {
                menu = this.menuBL;
            } else if (btn.hAlign === 'right') {
                menu = this.menuBR;
            } else {
                menu = this.menuBC;
            }
        }

        $btn.setAttribute('data-name', btn.name);
        $btn.classList.add('flipbook-menu-btn-wrapper', 'flipbook-menu-btn', 'skin-color');
        if (inToolsMenu || (!floating && !bgColorHover)) $btn.classList.add('flipbook-menu-btn-tint');
        $btn.style.order = btn.order;

        if (floating) {
            this.getFloatingPill(menu).appendChild($btn);
        } else {
            menu.appendChild($btn);
        }

        if (!inToolsMenu) {
            $btn.setAttribute('data-tooltip', btn.title);
            $btn.classList.add('flipbook-has-tooltip');
        }

        // Compact-mode fallback: for non-essential buttons, also add a
        // tools-menu clone so they remain accessible when the toolbar is
        // hidden via `.flipbook-compact`. Styling mirrors a normal
        // tools-menu button (see addCSS branch where inToolsMenu is true).
        if (!inToolsMenu && this.toolsMenu && FLIPBOOK.compactHide.indexOf(btn.name) !== -1) {
            $btn.classList.add('flipbook-compact-hide');
            var toolsColor = btn.color;
            var toolsMargin = o.btnMargin;
            var toolsPadV = o.btnPaddingV + 4;
            var toolsPadH = o.btnPaddingH + 4;
            var toolsRadius = btn.radius || o.btnRadius;
            var toolsSize = btn.size || o.btnSize;

            var $compact = document.createElement('span');
            $compact.className = 'flipbook-menu-btn-wrapper flipbook-menu-btn flipbook-menu-btn-tint skin-color flipbook-compact-only';
            $compact.setAttribute('data-name', btn.name);
            $compact.style.margin = toolsMargin + 'px';
            $compact.style.padding = toolsPadV + 'px ' + toolsPadH + 'px';
            $compact.style.borderRadius = toolsRadius + 'px';
            $compact.style.background = 'none';
            if (toolsColor) {
                $compact.style.color = toolsColor;
                $compact.classList.remove('skin-color');
            }

            var $icon = this.createSVGIcon(btn.svg || btn.name.replace('btn', '').toLowerCase(), btn.iconReverse);
            $icon.style.width = toolsSize + 'px';
            $icon.style.height = toolsSize + 'px';
            if (toolsColor) {
                if ($icon._isLucide) $icon.style.stroke = toolsColor;
                else $icon.style.fill = toolsColor;
            }
            $compact.appendChild($icon);

            var $span = document.createElement('span');
            $span.textContent = btn.title;
            $span.classList.add('skin-color');
            if (toolsColor) {
                $span.style.color = toolsColor;
                $span.classList.remove('skin-color');
            }
            $compact.appendChild($span);

            $compact.addEventListener('click', function (e) {
                e.stopPropagation();
                e.preventDefault();
                $btn.click();
            });
            this.toolsMenu.appendChild($compact);
            $btn.$compact = $compact;
            if (o.btnTools && o.btnTools.enabled === false) this._toolsCompactOnly = true;
        }

        return $btn;
    }

    createAndAppendMenu(className, parentElement) {
        const div = document.createElement('div');
        div.className = className;
        parentElement.appendChild(div);
        return div;
    }

    initArrowButton(button, onclick, label) {
        const o = this.options;
        // Button is the <span> wrapper; the SVG icon lives inside. Color goes
        // on the SVG (fill/stroke); button-shape styling (bg, border-radius,
        // padding) stays on the span. Toolbar buttons use the same pattern
        // and don't show iOS's stuck-square-on-tap rendering — SVG elements
        // don't reliably honor -webkit-tap-highlight-color: transparent.
        const svg = button.querySelector('svg') || button;

        button.addEventListener('click', (e) => {
            if (button.disabled) return false;

            button.disabled = true;
            setTimeout(() => {
                button.disabled = false;
            }, 300);

            e.stopPropagation();
            e.preventDefault();
            onclick();
            // Drop focus so iOS doesn't keep the button in a stuck
            // hover/focus state showing the post-tap background. Keyboard
            // "clicks" have e.detail 0 — keep focus for those.
            if (e.detail && typeof button.blur === 'function') button.blur();
        });

        // Keyboard accessibility: arrows are <span>s, so they need an
        // explicit role, tab stop and Enter/Space activation.
        button.tabIndex = 0;
        button.setAttribute('role', 'button');
        if (label) button.setAttribute('aria-label', label);
        button.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                button.click();
            }
        });

        var isLucide = (o.iconSet || 'fontawesome') === 'lucide';
        // Width stays at arrowSize for all arrows so their horizontal centers
        // align (next/prev row vs first/last row); only height varies — first
        // and last set fontSize to arrowSize * 0.5 so they're shorter.
        const buttonHeight = parseFloat(button.style.fontSize) || o.arrowSize;
        Object.assign(button.style, {
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            lineHeight: '1',
            width: `${o.arrowSize}px`,
            height: `${buttonHeight}px`,
            borderRadius: `${o.arrowRadius}px`,
            padding: `${o.arrowPadding}px`,
            filter: `drop-shadow(${o.arrowTextShadow})`,
            border: o.arrowBorder,
            color: o.arrowColor,
            background: o.arrowBackground,
            boxSizing: 'initial',
        });
        if (isLucide) {
            svg.style.stroke = o.arrowColor;
            // Lucide strokes are in 24-unit viewBox space, so a 40px arrow
            // would draw them at 3.3px. Draw them at iconStrokeWidth in screen
            // pixels instead (2px by default) at every arrow size.
            if (svg._isLucide) {
                const strokeWidth = ((o.iconStrokeWidth || 2) * 24) / buttonHeight;
                svg.setAttribute('stroke-width', strokeWidth.toFixed(3));
            }
        } else {
            svg.style.fill = o.arrowColor;
        }

        if (o.arrowBackgroundHover) {
            button.addEventListener('pointerenter', function (e) {
                if (e.pointerType === 'touch' || this.classList.contains('disabled')) return;
                button.style.background = o.arrowBackgroundHover;
            });
            button.addEventListener('pointerleave', function () {
                button.style.background = o.arrowBackground;
            });
        }

        if (o.arrowColor) {
            button.classList.remove('skin-color');
        }
        if (o.arrowBackground) {
            button.classList.remove('skin-color-bg');
        }
    }

    createMenu() {
        if (this.menuBottom) {
            return;
        }

        var o = this.options;

        var menuBottomClass = o.menuFloating ? 'flipbook-menu-floating' : 'flipbook-menu-fixed';
        var menuTopClass = o.menu2Floating ? 'flipbook-menu-floating' : 'flipbook-menu-fixed';

        var self = this;

        this.menuBottom = document.createElement('div');
        this.menuBottom.classList.add('flipbook-menuBottom', menuBottomClass);
        // The grouped pill draws its own capsule — stop the floating bar drawing a second one.
        if (o.menuFloating && o.menuTransparent) this.menuBottom.classList.add('flipbook-menu-bare');
        if (!o.menuTransparent && o.skin !== 'gradient' && !(o.menuBackground && o.menuBackground.includes('gradient'))) this.menuBottom.classList.add('flipbook-border');
        if (!o.menuTransparent) this.menuBottom.classList.add('flipbook-menu-solid');
        if (o.menuRail) this.menuBottom.classList.add('flipbook-menu-rail', 'flipbook-menu-rail-' + (o.menuRail === 'right' ? 'right' : 'left'));
        this.menuBottom.style.background = o.menuBackground;
        this.menuBottom.style.boxShadow = o.menuShadow;
        this.menuBottom.style.margin = o.menuMargin + 'px';
        this.menuBottom.style.padding = o.menuPadding + 'px';
        this.wrapper.appendChild(this.menuBottom);

        if (!o.menuTransparent && !o.menuBackground) {
            this.menuBottom.classList.add('skin-color-bg');
        }

        if (o.hideMenu) {
            this.menuBottom.classList.add('flipbook-hidden');
        }

        this.menuTop = document.createElement('div');
        this.menuTop.classList.add('flipbook-menuTop', menuTopClass);
        if (o.menu2Floating && o.menu2Transparent) this.menuTop.classList.add('flipbook-menu-bare');
        if (!o.menu2Transparent && o.skin !== 'gradient') this.menuTop.classList.add('flipbook-border');
        if (!o.menu2Transparent) this.menuTop.classList.add('flipbook-menu-solid');
        this.menuTop.style.background = o.menu2Background;
        this.menuTop.style.boxShadow = o.menu2Shadow;
        this.menuTop.style.margin = o.menu2Margin + 'px';
        this.menuTop.style.padding = o.menu2Padding + 'px';
        this.wrapper.appendChild(this.menuTop);

        if (!o.menu2Transparent && !o.menu2Background) {
            this.menuTop.classList.add('skin-color-bg');
        }

        if (o.viewMode === 'swipe') {
            o.btnSound.enabled = false;
        }

        function createAndAppendMenu(className, parentElement) {
            const div = document.createElement('div');
            div.className = className;
            parentElement.appendChild(div);
            return div;
        }

        if (o.progressBar.enabled && o.progressBar.vAlign === 'bottom') {
            // Defer creation until after Book is initialized (numSheets is known)
            this._progressBarPending = true;
        }

        this.menuBL = createAndAppendMenu('flipbook-menu flipbook-menu-left', this.menuBottom);
        this.menuBC = createAndAppendMenu('flipbook-menu flipbook-menu-center', this.menuBottom);
        this.menuBR = createAndAppendMenu('flipbook-menu flipbook-menu-right', this.menuBottom);

        this.menuTL = createAndAppendMenu('flipbook-menu flipbook-menu-left', this.menuTop);
        this.menuTC = createAndAppendMenu('flipbook-menu flipbook-menu-center', this.menuTop);
        this.menuTR = createAndAppendMenu('flipbook-menu flipbook-menu-right', this.menuTop);

        this._toolsCompactOnly =
            !o.btnTools.enabled &&
            FLIPBOOK.compactHide.some(function (name) {
                return o[name] && o[name].enabled;
            });

        if (this.options.btnTools.enabled || this._toolsCompactOnly) {
            this.toolsMenu = document.createElement('div');
            this.toolsMenu.className =
                'flipbook-tools flipbook-submenu skin-color skin-color-bg flipbook-font flipbook-border';
        }

        if (this.options.btnShare.enabled) {
            this.shareMenu = document.createElement('div');
            this.shareMenu.className =
                'flipbook-share flipbook-submenu skin-color skin-color-bg flipbook-font flipbook-border';
        }

        if (o.sideNavigationButtons) {
            this.$arrowWrapper = document.createElement('div');
            this.$arrowWrapper.className = 'flipbook-nav';
            this.bookLayer.appendChild(this.$arrowWrapper);

            const $svgNext = this.createSVGIcon('next');
            this.btnNext = document.createElement('span');
            this.btnNext.appendChild($svgNext);
            this.btnNext.classList.add('flipbook-right-arrow');
            this.$arrowWrapper.appendChild(this.btnNext);
            this.btnNext.style.fontSize = o.arrowSize + 'px';
            this.btnNext.style.marginTop = String(-o.arrowSize / 2) + 'px';
            this.btnNext.style.marginRight = o.arrowMargin + 'px';
            this.initArrowButton(this.btnNext, this.nextPage.bind(this), o.btnNext.title);

            const $svgPrev = this.createSVGIcon('next', true);
            this.btnPrev = document.createElement('span');
            this.btnPrev.appendChild($svgPrev);
            this.btnPrev.classList.add('flipbook-left-arrow');
            this.$arrowWrapper.appendChild(this.btnPrev);
            this.btnPrev.style.fontSize = o.arrowSize + 'px';
            this.btnPrev.style.marginTop = String(-o.arrowSize / 2) + 'px';
            this.btnPrev.style.marginLeft = o.arrowMargin + 'px';
            this.initArrowButton(this.btnPrev, this.prevPage.bind(this), o.btnPrev.title);

            // First/Last that live in the Tools menu (the default) are menu
            // entries only: no side arrow and no toolbar button.
            const inTools = (name) => !!(o[name].enabled && o[name].toolsMenu && o.btnTools.enabled);

            if (o.btnFirst.enabled && !inTools('btnFirst')) {
                const $svgFirst = this.createSVGIcon('last', true);
                this.btnFirst = document.createElement('span');
                this.btnFirst.appendChild($svgFirst);
                this.btnFirst.classList.add('flipbook-first-arrow');
                this.$arrowWrapper.appendChild(this.btnFirst);
                this.btnFirst.style.fontSize = o.arrowSize * 0.5 + 'px';
                this.btnFirst.style.marginTop = String(o.arrowSize / 2 + o.arrowMargin + 2 * o.arrowPadding) + 'px';
                this.btnFirst.style.marginLeft = o.arrowMargin + 'px';
                this.initArrowButton(this.btnFirst, this.firstPage.bind(this), o.btnFirst.title);
            }

            if (o.btnLast.enabled && !inTools('btnLast')) {
                const $svgLast = this.createSVGIcon('last');
                this.btnLast = document.createElement('span');
                this.btnLast.appendChild($svgLast);
                this.btnLast.classList.add('flipbook-last-arrow');
                this.$arrowWrapper.appendChild(this.btnLast);
                this.btnLast.style.fontSize = o.arrowSize * 0.5 + 'px';
                this.btnLast.style.marginTop = String(o.arrowSize / 2 + o.arrowMargin + 2 * o.arrowPadding) + 'px';
                this.btnLast.style.marginRight = o.arrowMargin + 'px';
                this.initArrowButton(this.btnLast, this.lastPage.bind(this), o.btnLast.title);
            }

            if (!o.menuNavigationButtons) {
                if (!inTools('btnFirst') && o.btnOrder.indexOf('btnFirst') >= 0) {
                    o.btnOrder.splice(o.btnOrder.indexOf('btnFirst'), 1);
                }
                if (o.btnOrder.indexOf('btnPrev') >= 0) {
                    o.btnOrder.splice(o.btnOrder.indexOf('btnPrev'), 1);
                }
                if (o.btnOrder.indexOf('btnNext') >= 0) {
                    o.btnOrder.splice(o.btnOrder.indexOf('btnNext'), 1);
                }
                if (!inTools('btnLast') && o.btnOrder.indexOf('btnLast') >= 0) {
                    o.btnOrder.splice(o.btnOrder.indexOf('btnLast'), 1);
                }
            }
        }

        const prevAt = o.btnOrder.indexOf('btnPrev');
        if (
            !o.sideNavigationButtons &&
            prevAt >= 0 &&
            o.btnPrev.enabled &&
            o.btnNext.enabled &&
            o.currentPage.vAlign === (o.btnPrev.vAlign || 'bottom') &&
            o.currentPage.hAlign === (o.btnPrev.hAlign || 'center')
        ) {
            o.btnOrder.splice(o.btnOrder.indexOf('currentPage'), 1);
            o.btnOrder.splice(o.btnOrder.indexOf('btnPrev') + 1, 0, 'currentPage');
        }

        if (o.pdfMode && !o.btnDownloadPdf.url) {
            o.btnDownloadPdf.url = o.pdfUrl;
        }

        if (!o.btnDownloadPdf.url) o.btnDownloadPdf.enabled = false;

        if (!o.pdfTextLayer && o.btnSearch) {
            o.btnSearch.enabled = false;
        }

        const isInIframe = window.self !== window.top;
        if (isInIframe) o.btnDownloadPages.enabled = false;

        
        o.btnOrder = [
                'currentPage',
                'progressBar',
                'btnFirst',
                'btnLast',
                'btnZoomOut',
                'btnZoomIn',
                'btnThumbs',
                'btnToc',
                'btnShare',
                'btnPrint',
                'btnDownloadPdf',
                'btnSound',
                'btnTools',
                'btnExpand',
                'btnClose',
            ];
            

        const zoomOutAt = o.btnOrder.indexOf('btnZoomOut');
        const zoomInAt = o.btnOrder.indexOf('btnZoomIn');
        if (o.menuRail && zoomOutAt >= 0 && zoomInAt > zoomOutAt) {
            o.btnOrder[zoomOutAt] = 'btnZoomIn';
            o.btnOrder[zoomInAt] = 'btnZoomOut';
        }

        var tools = [];
        for (var i = 0; i < o.btnOrder.length; i++) {
            var btnName = o.btnOrder[i];
            var btn = o[btnName];

            if (o.isMobile && btn.hideOnMobile) {
                btn.enabled = false;
            }
            if (btn.toolsMenu && btn.enabled) tools.push(btn);
        }
        if (tools.length <= 1) o.btnTools.enabled = false;

        for (var i = 0; i < o.btnOrder.length; i++) {
            var btnName = o.btnOrder[i];
            var btn = o[btnName];

            if (btn.enabled) {
                btn.name = btnName;
                if (btn.name === 'currentPage') {
                    this.createCurrentPage();
                } else if (btn.name === 'progressBar') {
                    this._progressBarPending = true;
                } else if (btn.name === 'search') {
                    } else {
                    this[btnName] = this.createButton(btn);
                    this[btnName].addEventListener('click', function (e) {
                        var name = this.dataset.name;
                        if (name == 'btnDownloadPdf') {
                            const isInIframe = window.self !== window.top;
                            if (!isInIframe) {
                                var path = o.btnDownloadPdf.url;
                                var save = document.createElement('a');
                                save.href = path;
                                var filename = save.href.split('/').pop().split('#')[0].split('?')[0];
                                save.download = filename;
                                document.body.appendChild(save);
                                save.click();
                                document.body.removeChild(save);
                            } else {
                                parent.postMessage(
                                    {
                                        type: 'download',
                                        url: o.btnDownloadPdf.url,
                                    },
                                    '*'
                                );
                            }
                            self.sendGAEvent({
                                event: 'flipbook_pdf_download',
                                book_name: self.options.name,
                                url: o.btnDownloadPdf.url || o.pdfUrl,
                                nonInteraction: true,
                            });
                        } else {
                            e.stopPropagation();
                            e.preventDefault();
                            self.onButtonClick(this, e);
                        }
                    });
                }
            }
        }

        if (this._toolsCompactOnly && this.toolsMenu.childElementCount) {
            o.btnTools.name = 'btnTools';
            this.btnTools = this.createButton(o.btnTools);
            this.btnTools.classList.add('flipbook-compact-only');
            if (this.btnExpand && this.btnExpand.parentNode === this.btnTools.parentNode) {
                this.btnExpand.parentNode.insertBefore(this.btnTools, this.btnExpand);
            }
            this.btnTools.addEventListener('click', function (e) {
                e.stopPropagation();
                e.preventDefault();
                self.onButtonClick(this, e);
            });
        }

        if (o.buttons) {
            o.buttons.forEach((newButton) => {
                self.createButton(newButton).index(1);
            });
        }

        if (this.btnSingle) this.toggleIcon(this.btnSingle, this.options.singlePageMode);
        this.updateMenuSeparators();
        if (this._menuObserver) this._menuObserver.disconnect();
        this._menuObserver = new ResizeObserver(() => this.fitCompactMenus());
        [this.menuBL, this.menuBC, this.menuBR, this.menuTL, this.menuTC, this.menuTR].forEach((menu) =>
            this._menuObserver.observe(menu)
        );
    }

    updateMenuSeparators() {
        const groups = FLIPBOOK.menuGroups;
        const groupOf = (el) =>
            el.classList.contains('flipbook-currentPageHolder') ? 0 : groups[el.dataset.name] ?? 2;
        [this.menuBL, this.menuBC, this.menuBR, this.menuTL, this.menuTC, this.menuTR].forEach((menu) => {
            if (!menu) return;
            [menu, menu._floatingPill].forEach((box) => {
                if (!box) return;
                box.querySelectorAll(':scope > .flipbook-menu-sep').forEach((sep) => sep.remove());
                let prev = null;
                Array.from(box.children).forEach((el) => {
                    if (!el.matches('.flipbook-menu-btn, .flipbook-currentPageHolder')) return;
                    if (getComputedStyle(el).display === 'none') return;
                    if (prev && groupOf(el) !== groupOf(prev)) {
                        const sep = document.createElement('span');
                        sep.className = 'flipbook-menu-sep';
                        sep.setAttribute('aria-hidden', 'true');
                        const icon = prev.querySelector('svg') || el.querySelector('svg');
                        if (icon) sep.style.color = getComputedStyle(icon)[icon._isLucide ? 'stroke' : 'fill'];
                        box.insertBefore(sep, el);
                    }
                    prev = el;
                });
            });
        });
    }

    autoHideActive() {
        return !!this.options.menuAutoHide && !this.options.menuRail && !!this._presets.isMobile;
    }

    syncMenuAutoHide() {
        const on = this.autoHideActive();
        this.wrapper.classList.toggle('flipbook-menu-autohide', on);
        if (on && !this._menuWatch) {
            this._menuWatch = true;
            const w = this.wrapper;
            w.addEventListener('focusin', () => this.wakeMenu());
            w.addEventListener(
                'pointermove',
                (e) => {
                    if (e.pointerType !== 'touch' && this._menuIdle && this.inMenuZone(e.clientX, e.clientY)) this.wakeMenu();
                },
                { passive: true }
            );
        }
        this.wakeMenu();
    }

    scheduleTurnHint() {
        if (!this.options.turnHint || !this.Book || !this.Book.turnHint || !window.IntersectionObserver) return;
        try {
            if (localStorage.getItem('r3d-turn-hint')) return;
        } catch (e) {}
        if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        if (window.matchMedia && !matchMedia('(any-pointer: coarse)').matches) return;
        const w = this.wrapper;
        const events = ['pointerdown', 'wheel', 'keydown'];
        const stop = () => {
            io.disconnect();
            clearTimeout(timer);
            events.forEach((t) => w.removeEventListener(t, stop, true));
        };
        let timer;
        const io = new IntersectionObserver(
            (entries) => {
                if (!entries[0].isIntersecting) return;
                io.disconnect();
                timer = setTimeout(() => {
                    stop();
                    if (this.disposed || !this.Book || this.zoom > this.options.zoomMin + 0.01) return;
                    try {
                        localStorage.setItem('r3d-turn-hint', '1');
                    } catch (e) {}
                    this.Book.turnHint();
                }, 1200);
            },
            { threshold: 0.5 }
        );
        events.forEach((t) => w.addEventListener(t, stop, true));
        io.observe(w);
    }

    onSingleTap() {
        if (!this.autoHideActive()) return;
        if (this._menuIdle || !this._bookShown || this._menuBusy()) {
            this.wakeMenu();
            return;
        }
        clearTimeout(this._menuIdleTimer);
        this.setMenuIdle(true);
    }

    inMenuZone(x, y) {
        const pad = 40;
        return [this.menuBottom, this.menuTop, ...this.wrapper.querySelectorAll('.flipbook-nav > *')].some((el) => {
            if (!el || !el.offsetHeight) return false;
            const r = el.getBoundingClientRect();
            return x > r.left - pad && x < r.right + pad && y > r.top - pad && y < r.bottom + pad;
        });
    }

    setMenuIdle(idle) {
        if (!!this._menuIdle === idle) return;
        this._menuIdle = idle;
        this.wrapper.classList.toggle('flipbook-menu-idle', idle);
    }

    wakeMenu(delay) {
        clearTimeout(this._menuIdleTimer);
        this.setMenuIdle(false);
        if (!this.autoHideActive() || !this._bookShown) return;
        this._menuIdleTimer = setTimeout(() => {
            if (this._menuBusy()) this.wakeMenu();
            else this.setMenuIdle(true);
        }, delay || this.options.menuAutoHideDelay);
    }

    _menuBusy() {
        return (
            this._pressing ||
            this.thumbStripShowing ||
            (this.Book && this.Book.isFlipping && this.Book.isFlipping()) ||
            this.tocShowing ||
            this.thumbsShowing ||
            this.searchShowing ||
            this.bookmarkShowing ||
            this.toolsMenuShowing ||
            this.shareMenuShowing ||
            this.wrapper.querySelector(
                '.flipbook-menuBottom:hover, .flipbook-menuTop:hover, .flipbook-nav :hover, .flipbook-menuBottom :focus-visible, .flipbook-menuTop :focus-visible'
            )
        );
    }

    applyTheme() {
        const o = this.options;
        const themes = {
            light: {
                color: '#222',
                bg: '#fff',
            },
            dark: {
                color: 'rgba(255, 255, 255, 0.75)',
                bg: 'rgb(49, 53, 56)',
            },
            gradient: {
                color: '#eee',
                bg: 'rgba(30,30,30,.8)',
            },
        };
        const colors = {};
        if (o.skinColor) colors.color = o.skinColor;
        if (o.skinBackground) colors.bg = o.skinBackground;
        const glass = !!o.glass && !!this._presets.skins.glass;
        if (o.skin && !glass) Object.assign(colors, themes[o.skin]);

        this.wrapper.classList.toggle('flipbook-glass', glass);
        this.wrapper.classList.toggle('flipbook-glass-dark', glass && this._glassDark(o));
        this.syncMenuAutoHide();

        const style = this.wrapper.style;
        style.setProperty('--flipbook-bg', colors.bg);
        style.setProperty('--flipbook-color', colors.color);
        style.setProperty('--flipbook-accent-color', o.accentColor || '');

        style.background = '';
        style.backgroundSize = '';
        style.backgroundPosition = '';
        if (o.backgroundColor !== '') {
            style.background = o.backgroundColor;
        }
        const dim = this.darkMode ? 'linear-gradient(rgba(0, 0, 0, 0.55), rgba(0, 0, 0, 0.55)), ' : '';
        if (o.backgroundPattern !== '') {
            style.background = `${dim}url(${o.backgroundPattern}) repeat`;
        }
        if (o.backgroundImage !== '') {
            style.background = `${dim}url(${o.backgroundImage}) no-repeat`;
            style.backgroundSize = 'cover';
            style.backgroundPosition = 'center center';
        }
        if (o.lightBox && !this.darkMode) style.background = 'none';
        else if (o.lightBox && (o.lightboxBackgroundImage || o.lightboxBackgroundPattern)) style.background = 'rgba(0, 0, 0, 0.55)';
    }

    _deriveMenuOptions(o) {
        if (this._presets.isMobile && !o.sideNavigationButtons && !(o.btnPrev.enabled && o.btnNext.enabled)) {
            o.sideNavigationButtons = true;
        }

        if (this._presets.isMobile && o.currentPage.vAlign === 'top' && o.menu2Transparent && !o.menuTransparent) {
            o.currentPage = { ...o.currentPage, vAlign: 'bottom', hAlign: o.sideNavigationButtons ? 'left' : o.btnPrev.hAlign || 'center' };
        }

        if (o.menuFloating) {
            o.sideMenuOverMenu = true;
        }

        if (o.menu2Floating) {
            o.menu2OverBook = true;
            o.sideMenuOverMenu2 = true;
        }

        if (o.menuTransparent) {
            o.sideMenuOverMenu = true;
            o.menuBackground = 'none';
        }

        if (o.menu2Transparent) {
            o.menu2OverBook = true;
            o.sideMenuOverMenu2 = true;
            o.menu2Background = 'none';
        } else {
            o.sideMenuOverMenu2 = false;
        }

        if (o.menuOverBook) {
            o.sideMenuOverMenu = true;
        }

        if (o.menu2OverBook) {
            o.sideMenuOverMenu2 = true;
        }

        if (o.backgroundTransparent) {
            o.backgroundColor = 'none';
        }

        if (o.hideMenu) {
            o.menuOverBook = true;
        }

        
        o.menuRail = false;
            o.menuAutoHide = false;
            

        if (o.menuAutoHide && !o.menuRail && this._presets.isMobile) {
            o.menuOverBook = true;
            o.menu2OverBook = true;
            o.sideMenuOverMenu = true;
            o.sideMenuOverMenu2 = true;
        }

        o.sideMenuPosition = o.rightToLeft || o.menuRail === 'right' ? 'right' : 'left';
    }

    _layoutPreset(key) {
        const { layouts, isMobile } = this._presets;
        const preset = layouts[key];
        return preset && preset.menuRail && (isMobile || this._railTooShort) ? layouts[8] : preset;
    }

    checkRailFit() {
        const o = this.options;
        const h = this.wrapper.clientHeight;
        if (!h) return false;
        if (this._railTooShort) {
            if (h < this._railNeedH) return false;
            return this.setRailFallback(false);
        }
        if (!o.menuRail || !this.menuBottom || !this.menuShowing || this.minimalViewActive) return false;
        if (this._railCompact && h >= this._railFullH) this._railCompact = false;
        this.updateCompactMode();
        let need = this.railNeed();
        if (need <= h) return false;
        if (!this._railCompact) {
            this._railFullH = need;
            this._railCompact = true;
            this.updateCompactMode();
            need = this.railNeed();
            if (need <= h) return false;
        }
        this._railNeedH = need;
        return this.setRailFallback(true);
    }

    railNeed() {
        let need = 0;
        Array.from(this.menuBottom.children).forEach((slot) => {
            const items = Array.from(slot.children).filter((el) => el.offsetHeight);
            const cs = getComputedStyle(slot);
            need += parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom) + 16;
            items.forEach((el) => (need += el.offsetHeight + 2));
        });
        return need;
    }

    setRailFallback(on) {
        this.setOptions({}, () => (this._railTooShort = on));
        this.updateCompactMode();
        return true;
    }

    _skinPreset(o) {
        const { skins } = this._presets;
        if (o.glass && skins.glass) return this._glassDark(o) ? skins.glassDark : skins.glass;
        return skins[o.skin];
    }

    _glassDark(o) {
        return o.skin === 'dark' || String(o.layout) === '7';
    }

    _mergeStyle(user) {
        let opts = user;
        const skinPreset = this._skinPreset(opts);
        if (skinPreset) opts = FLIPBOOK.extend(true, {}, opts, skinPreset);
        const layout = this._layoutPreset(opts.layout);
        if (layout) opts = FLIPBOOK.extend(true, {}, opts, layout);
        const merged = FLIPBOOK.extend(true, {}, FLIPBOOK.Main.defaultOptions, opts);
        if (opts.btnOrder) merged.btnOrder = opts.btnOrder.slice();
        if (this.options.isMobile) FLIPBOOK.extend(true, merged, merged.mobile);
        this._deriveMenuOptions(merged);
        return merged;
    }

    setOptions(changes, beforeMerge) {
        if (!changes || typeof changes !== 'object' || !this.options || !this.wrapper) return this;
        const alias = this._presets.skinAliases[changes.skin];
        if (alias) changes = { ...changes, skin: alias };
        if (changes.skin === 'glass') changes = { ...changes, skin: 'light', glass: true };
        const o = this.options;
        const prev = this._mergeStyle(this._userOptions);
        if (beforeMerge) beforeMerge();
        FLIPBOOK.extend(true, this._userOptions, changes);
        if (changes.btnOrder) this._userOptions.btnOrder = changes.btnOrder.slice();
        const next = this._mergeStyle(this._userOptions);

        const same = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);
        const copy = (v) => (v && typeof v === 'object' ? JSON.parse(JSON.stringify(v)) : v);
        const styleKey =
            /^(layout|skin|glass$|accentColor|background(Color|Pattern|Image)$|icon|btn|menu|floatingBtn|arrow|sideMenu(OverMenu|Position)|sideNavigationButtons|currentPage$|progressBar$)/;
        const keys = new Set(Object.keys(next).filter((key) => styleKey.test(key)));
        [this._presets.layouts, this._presets.skins].forEach((map) =>
            Object.values(map).forEach((preset) => Object.keys(preset).forEach((key) => keys.add(key)))
        );

        const forced = (this._forcedOptions = this._forcedOptions || {});
        keys.forEach((key) => {
            const now = next[key];
            const was = prev[key];
            if (key === 'btnOrder') {
                o.btnOrder = (now || []).slice();
                return;
            }
            if (now && typeof now === 'object' && !Array.isArray(now) && o[key] && typeof o[key] === 'object') {
                const asked = changes[key] && typeof changes[key] === 'object' ? changes[key] : {};
                Object.keys(Object.assign({}, was, now)).forEach((prop) => {
                    const path = key + '.' + prop;
                    const value = typeof now[prop] === 'function' ? now[prop] : copy(now[prop]);
                    if (prop in asked || (key === 'btnTools' && prop === 'enabled')) {
                        delete forced[path];
                        o[key][prop] = value;
                        return;
                    }
                    if (!(path in forced) && was && !same(o[key][prop], was[prop])) forced[path] = copy(o[key][prop]);
                    o[key][prop] = path in forced ? copy(forced[path]) : value;
                });
                return;
            }
            if (key in changes) {
                delete forced[key];
                o[key] = copy(now);
                return;
            }
            if (!(key in forced) && !same(o[key], was)) forced[key] = copy(o[key]);
            o[key] = key in forced ? copy(forced[key]) : copy(now);
        });

        this.applyTheme();
        if (!o.lightBox && this.elem) this.elem.style.background = this.wrapper.style.background;
        this.rebuildToolbar();
        return this;
    }

    placeSidePanels() {
        const side = this.options.sideMenuPosition;
        const other = side === 'right' ? 'left' : 'right';
        this.wrapper.querySelectorAll('.flipbook-side-menu').forEach((el) => {
            el.style[side] = '0';
            el.style[other] = '';
            el.classList.toggle('flipbook-side-menu-right', side === 'right');
        });
        if (this.bookLayer) this.bookLayer.style[other] = '0px';
    }

    rebuildToolbar() {
        if (!this.menuBottom || !this.Book) return;
        const o = this.options;

        this.closeMenus();
        [this.menuBottom, this.menuTop, this.$arrowWrapper, this.toolsMenu, this.shareMenu].forEach((el) => {
            if (el && el.parentNode) el.parentNode.removeChild(el);
        });
        Object.keys(o).forEach((key) => {
            if (/^btn[A-Z]/.test(key)) this[key] = null;
        });
        this.btnTools = this.btnNext = this.btnPrev = this.btnFirst = this.btnLast = null;
        this.menuBottom = this.menuTop = this.$arrowWrapper = this.toolsMenu = this.shareMenu = this.$search = null;
        this.currentPage = this.currentPageHolder = this.currentPageInput = undefined;
        this._progressBarPending = false;

        this.createMenu();
        this.placeSidePanels();

        if (this.progressBar) {
            if (this._progressBarPending) {
                this.progressBar.el.style.setProperty('--flipbook-color', o.btnColor || '');
                this.menuBottom.prepend(this.progressBar.el);
                this.menuBottom.style.paddingTop = (o.progressBar.height || 4) + 8 + 'px';
                this._progressBarPending = false;
            } else if (this.progressBar.el.parentNode) {
                this.progressBar.el.parentNode.removeChild(this.progressBar.el);
            }
        }

        if (this.btnExpand) this.toggleIcon(this.btnExpand, !this.fullscreenActive);
        if (this.btnAutoplay) this.toggleIcon(this.btnAutoplay, !this.autoplay);
        if (this.btnSound) this.toggleIcon(this.btnSound, !!o.sound);
        if (this.btnDarkMode) this.toggleIcon(this.btnDarkMode, !this.darkMode);
        this.syncActiveButtons();
        if (this.minimalViewActive || this.menuShowing === false) this.hideMenu();

        this.currentPageValue = null;
        this.prevEnabled = this.nextEnabled = undefined;
        this._silentPageUpdate = true;
        this.updateCurrentPage();
        this._silentPageUpdate = false;

        this.refitViewport();
        this.adjustZoomLimits();
        if (this.Book && this.Book.zoom != null) this.Book.zoom = o.zoomMin;
        this.onZoom(o.zoomMin);
        this.scheduleRefit();
    }

    onButtonClick(btn, _) {
        var name = btn.dataset.name;
        var o = this.options;
        if (this.autoHideActive()) this.wakeMenu();

        switch (name) {
            case 'btnFirst':
                this.firstPage();
                break;
            case 'btnPrev':
                this.prevPage();
                break;
            case 'btnNext':
                this.nextPage();
                break;
            case 'btnLast':
                this.lastPage();
                break;
            case 'btnZoomIn':
                this.zoomIn();
                break;
            case 'btnZoomOut':
                this.zoomOut();
                break;
            case 'btnAutoplay':
                if (!this.autoplay) {
                    this.nextPage();
                }
                this.toggleAutoplay();
                break;
            case 'btnSearch':
                this.toggleSearch();
                break;
            case 'btnBookmark':
                this.toggleBookmark();
                break;
            case 'btnRotateLeft':
                if (this.Book.rotateLeft) {
                    this.Book.rotateLeft();
                }
                break;
            case 'btnRotateRight':
                if (this.Book.rotateRight) {
                    this.Book.rotateRight();
                }
                break;
            case 'btnToc':
                this.toggleToc();
                break;
            case 'btnThumbs':
                this.toggleThumbs();
                break;
            case 'btnShare':
                this.toggleShareMenu();
                break;
            case 'btnTools':
                this.toggleToolsMenu();
                break;
            case 'btnNotes':
                this.toggleNotesMenu();
                break;
            case 'btnDownloadPages':
                if (o.downloadMenu) {
                    this.toggleDownloadMenu();
                } else {
                    var link = document.createElement('a');
                    link.href = o.pdfUrl || o.btnDownloadPages.url;
                    link.dispatchEvent(new MouseEvent('click'));
                    this.sendGAEvent({
                        event: 'flipbook_pdf_download',
                        book_name: o.name,
                        url: link.href,
                        nonInteraction: true,
                    });
                }

                break;

            case 'btnPrint':
                if (o.printMenu) {
                    this.togglePrintMenu();
                } else {
                    this.sendPrintEvent('all');
                    this.togglePrintWindow();
                }

                break;

            case 'btnSound':
                // The visitor's choice wins over a pending resume after page media.
                this.soundPaused = false;
                this.toggleSound();
                break;
            case 'btnDarkMode':
                this.toggleDarkMode();
                break;
            case 'btnExpand':
                this.toggleExpand();
                break;
            case 'btnSingle':
                this.toggleSinglePage();
                break;
            case 'btnClose':
                this.lightbox.closeLightbox();
                break;
        }
    }

    handleFsChange() {
        if (!this.Book || !this.Book.enabled) {
            return;
        }

        var currentFullscreenElement =
            document.fullscreenElement ||
            document.webkitFullscreenElement ||
            document.mozFullScreenElement ||
            document.msFullscreenElement;
        if (currentFullscreenElement === this.fullscreenElement || this.isFullscreen) {
            this.fullscreenActive = true;

            if (this.options.onfullscreenenter) {
                this.options.onfullscreenenter.call(this);
            }
            document.body.classList.add('flipbook-fullscreen');
            document.documentElement.classList.add('flipbook-fullscreen');
        } else {
            this.fullscreenActive = false;
            if (this.options.onfullscreenexit) {
                this.options.onfullscreenexit.call(this);
            }
            document.body.classList.remove('flipbook-fullscreen');
            document.documentElement.classList.remove('flipbook-fullscreen');
        }

        this.toggleIcon(this.btnExpand, !this.fullscreenActive);

        // bookVerticalPadding and the zoom limits both key off fullscreenActive, and
        // the layer rect often doesn't change on the way out — so resize() skips its
        // recompute and they keep the fullscreen values.
        this.refitViewport();
        this.scheduleRefit();
    }

    createLogo() {
        const { options: o, wrapper } = this;
        const { logoImg, logoCSS, logoAlignH, logoAlignV, logoUrl, logoUrlTarget, isMobile, logoHideOnMobile } = o;

        if (!logoImg || (isMobile && logoHideOnMobile)) return;

        const baseStyle =
            `${logoCSS}` +
            [
                'position:absolute',
                logoAlignH === 'right' ? 'right:0' : logoAlignH === 'left' ? 'left:0' : '',
                logoAlignV === 'bottom' ? 'bottom:0' : logoAlignV === 'top' ? 'top:0' : '',
            ]
                .filter(Boolean)
                .join(';') +
            ';';

        const makeLogo = ({ zIndex = '', opacity = '' } = {}) => {
            const img = document.createElement('img');
            img.src = logoImg;
            img.style.cssText =
                baseStyle + (zIndex ? `z-index:${zIndex};` : '') + (opacity ? `opacity:${opacity};` : '');

            if (logoUrl) {
                img.style.cursor = 'pointer';
                img.addEventListener('click', (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    window.open(logoUrl, logoUrlTarget || '_blank');
                });
            }

            return img;
        };

        const primary = makeLogo();
        wrapper.appendChild(primary);
    }

    setLoadingProgress(percent) {
        if (this.disposed) {
            return;
        }

        if (this.$fillPreloader) {
            this.setFillPreloaderProgress(percent);
        } else {
            if (percent > 0 && percent < 1) {
                this.preloader.classList.remove('flipbook-hidden');
            } else {
                this.preloader.classList.add('flipbook-hidden');
            }
        }
    }

    setFillPreloaderProgress(percent) {
        if (!this.$fillPreloader) {
            return;
        }

        if (percent > 0 && percent < 1) {
            this.fillPreloaderProgress = this.fillPreloaderProgress || 0;

            if (percent < this.fillPreloaderProgress) {
                return;
            } else {
                this.fillPreloaderProgress = percent;
            }
            var img = this.$fillPreloaderImg[0];
            img.style.clip = 'rect(0px,' + img.width * percent + 'px,' + img.height + 'px,0px)';
            this.$fillPreloader.show();
        } else {
            this.$fillPreloader.hide();
        }
    }

    playFlipSound() {
        if (!this.options.sound || !this.Book.enabled) return;
        if (!this._audioCtx || !this._flipBuffer) return;

        const now = performance.now();
        // Throttle: at least 300ms between sound starts so consecutive
        // flips are clearly separated rather than stacking.
        if (this._lastFlipSoundTime && now - this._lastFlipSoundTime < 300) return;

        this._activeFlipSounds = this._activeFlipSounds || 0;
        // Cap at 2 concurrent — paired with the 300ms throttle, the second
        // sound is always at least 300ms after the first so they don't muddy.
        if (this._activeFlipSounds >= 2) return;

        this._lastFlipSoundTime = now;

        // iOS drops the context back to 'suspended' between gestures, so by the time a
        // flip finishes it is usually suspended again. resume() is async: starting the
        // source straight away queues it at time 0, where it stays inaudible until the
        // context next runs — which is why a later tap fired off every pending flip at
        // once. Start it only once the context is actually running.
        if (this._audioCtx.state === 'running') {
            this._startFlipSource();
        } else {
            this._audioCtx
                .resume()
                .then(() => this._startFlipSource(now))
                .catch(() => {});
        }
    }

    _startFlipSource(scheduledAt) {
        if (!this._audioCtx || this._audioCtx.state !== 'running' || !this._flipBuffer) return;

        // A resume() issued outside a gesture stays pending until the next tap, which
        // can be many flips later. Those flips are long over — playing them now fires
        // the whole backlog at once, so drop anything stale.
        if (scheduledAt !== undefined && performance.now() - scheduledAt > 250) return;

        const src = this._audioCtx.createBufferSource();
        src.buffer = this._flipBuffer;
        src.connect(this._audioCtx.destination);
        src.onended = () => { this._activeFlipSounds--; };
        this._activeFlipSounds++;
        try {
            src.start(0);
        } catch (e) {
            this._activeFlipSounds--;
        }
    }

    playBgMusic(retry = true) {
        if (!this.options.sound || !this.backgroundMusic) return;
        if (this.options.backgroundMusicOnAutoplay && this.options.btnAutoplay?.enabled && !this.autoplay) return;

        const attemptPlay = () => {
            const playPromise = this.backgroundMusic.play();
            if (playPromise && typeof playPromise.catch === 'function') {
                playPromise.catch((e) => {
                    if (retry && e && (e.name === 'NotAllowedError' || e.message?.includes('user'))) {
                        setTimeout(attemptPlay, 200); // Retry after 200ms
                    }
                });
            }
        };

        attemptPlay();
    }

    onMouseWheel(e) {
        if ('wheelDeltaX' in e) {
            wheelDeltaX = e.wheelDeltaX / 12;
            wheelDeltaY = e.wheelDeltaY / 12;
        } else if ('wheelDelta' in e) {
            wheelDeltaX = wheelDeltaY = e.wheelDelta / 12;
        } else if ('detail' in e) {
            wheelDeltaX = wheelDeltaY = -e.detail * 3;
        } else {
            return;
        }
        if (wheelDeltaX > 0) {
            this.zoomIn(e);
        } else {
            this.zoomOut(e);
        }
    }

    zoomTo(val, time, e) {
        if (val == this.zoom) return;
        this.zoom = val;

        var x;
        var y;

        if (typeof e == 'undefined') {
            const wr = this.wrapper.getBoundingClientRect();
            const lr = this.bookLayer.getBoundingClientRect();
            x = lr.left - wr.left + lr.width / 2;
            y = lr.top - wr.top + lr.height / 2 + this.bookVerticalPadding;
        } else {
            // For pinch (2-finger), use the midpoint as the focal —
            // touches[0] alone shifts as that finger moves and makes the
            // zoomed-in content slide around.
            if (e.touches && e.touches.length >= 2) {
                x = (e.touches[0].clientX + e.touches[1].clientX) / 2;
                y = (e.touches[0].clientY + e.touches[1].clientY) / 2;
            } else if (e.touches && e.touches[0]) {
                x = e.touches[0].clientX;
                y = e.touches[0].clientY;
            } else if (e.changedTouches && e.changedTouches[0]) {
                x = e.changedTouches[0].clientX;
                y = e.changedTouches[0].clientY;
            } else {
                x = e.clientX;
                y = e.clientY;
            }

            let wrapperRect = this.wrapper.getBoundingClientRect();
            x = x - wrapperRect.left;
            y = y - wrapperRect.top;

            y += this.bookVerticalPadding;
        }

        const zoomMin = this.getZoomMin();

        if (this.zoom < zoomMin) {
            this.zoom = zoomMin;
        }
        if (this.zoom > this.options.zoomMax) {
            this.zoom = this.options.zoomMax;
        }

        if (this.options.zoomMax2 && this.zoom > this.options.zoomMax2) {
            this.zoom = this.options.zoomMax2;
        }

        if (this.autoplay) this.zoom = this.zoom = zoomMin;

        // For modes with a ZoomLayer (book3 3d/2d), the layer is the
        // sharp peak-zoom overlay. While it's not yet visible, book3
        // handles live zoom (smooth gesture / animation) — its
        // transform-stretched raster is acceptable mid-gesture. After
        // the user settles for ~150 ms above zoom=1 AND the layer's
        // images decode, we reveal the layer; subsequent zoom calls
        // route to it for sharp zoom-pan. Drops back to book3 when
        // user goes ≤1.
        if (this.zoomLayer && this.zoomLayer.shown) {
            this.zoomLayer.zoomTo(this.zoom, time, x, y);
            if (this.zoom <= 1) {
                this.zoomLayer.hide();
                this.Book.zoomTo(this.zoom, time, x, y);
            }
        } else {
            this.Book.zoomTo(this.zoom, time, x, y);
            if (this.zoomLayer) {
                clearTimeout(this._zoomLayerSettleTimer);
                if (this.zoom > 1) {
                    this._zoomLayerSettleTimer = setTimeout(() => {
                        this._zoomLayerSettleTimer = null;
                        this.zoomLayer.show(this.zoom);
                    }, 150);
                } else {
                    this.zoomLayer.hide();
                }
            }
        }

        this.onZoom(this.zoom);
    }

    zoomOut(e) {
        if (this.uiLocked) return;
        var newZoom = this.zoom / this.options.zoomStep;
        // Snap to exact fit when crossing 1 from above — the sharp-zoom jump
        // is not a power of zoomStep, so stepped descent would otherwise never
        // land back on the original fit.
        if (newZoom < 1 && this.zoom > 1) {
            newZoom = 1;
        }
        const zoomMin = this.getZoomMin();
        newZoom = newZoom < zoomMin ? zoomMin : newZoom;

        this.zoomTo(newZoom, this.options.zoomTime, e);
    }

    zoomIn(e) {
        if (this.uiLocked) return;
        var newZoom = this.zoom * this.options.zoomStep;

        if (newZoom > this.options.zoomMax) {
            newZoom = this.options.zoomMax;
        }

        this.zoomTo(newZoom, this.options.zoomTime, e);
    }

    getZoomMin() {
        return this.options.viewMode == 'scroll' ? this.options.zoomMin2 : this.options.zoomMin;
    }

    getSharpZoom() {
        // Zoom at which the page displays near the medium texture size so the
        // medium tier renders close to 1:1 (0.88 keeps the tier picker's 0.9
        // headroom rule selecting medium, not large). Image books top out at
        // the source image height — no detail exists above it.
        var o = this.options;
        var target = o.pageTextureMedium * 0.88;
        if (!o.pdfMode && this.imageMaxSize) target = Math.min(target || this.imageMaxSize, this.imageMaxSize);
        if (!target || !this.pageW || !this.pageH || !this.wrapperW || !this.wrapperH) return 0;
        var bookW = (this.Book && this.Book.bookWidth) || (o.singlePageMode ? 1 : 2);
        var dpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
        var fitToHeight = (this.pageW * bookW) / this.pageH < this.wrapperW / this.wrapperH;
        var base = (fitToHeight ? this.wrapperH : (this.wrapperW * this.pageH) / (this.pageW * bookW)) * dpr;
        return base > 0 ? target / base : 0;
    }

    deselectText() {
        const el = document.activeElement;
        if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return;
        window.getSelection().removeAllRanges();
    }

    nextPage() {
        if (!this.Book || this.uiLocked) {
            return;
        }
        this.flippingPage = true;
        if (this.Book.canFlipNext()) {
            this.Book.nextPage();
            this.deselectText();
        }
    }

    prevPage() {
        if (!this.Book || this.uiLocked) {
            return;
        }
        this.flippingPage = true;
        if (this.Book.canFlipPrev()) {
            this.Book.prevPage();
            this.deselectText();
        }
    }

    firstPage() {
        if (this.uiLocked) return;
        const last = this.options.pages.length;
        this.goToPage(this.options.rightToLeft ? last : 1);
    }

    lastPage() {
        if (this.uiLocked) return;
        const last = this.options.pages.length;
        this.goToPage(this.options.rightToLeft ? 1 : last);
    }

    _isSingleView() {
        if (this.options.singlePageMode) return true;
        if (this.Book) return !!(this.Book.singlePage || this.Book.view == 1);
        // Before the engine exists (zoom limits are computed ahead of it, so the
        // engine captures a final zoomMin) mirror BookWebGL.onResize's own test.
        const o = this.options;
        if (!o.responsiveView || !this.pageW || !this.pageH || !this.wrapperH) return false;
        const visibleH = Math.max(0, this.wrapperH - 2 * (this.bookVerticalPadding || 0)) || this.wrapperH;
        const r1 = this.wrapperW / visibleH;
        const r2 = this.pageW / this.pageH;
        return this.wrapperW <= o.responsiveViewTreshold && r1 < 2 * r2 && r1 < o.responsiveViewRatio;
    }

    _getProgressStops() {
        var total = this.options.pages.length;
        if (this._isSingleView()) return total;
        // Spreads: cover(1) + pairs + optional back cover
        // e.g. 16 pages: 1, 2-3, 4-5, 6-7, 8-9, 10-11, 12-13, 14-15, 16 = 9 stops
        return Math.ceil((total + 1) / 2);
    }

    _stopToPage(stop) {
        if (this._isSingleView()) return stop;
        if (stop <= 1) return 1;
        return (stop - 1) * 2;
    }

    _pageToStop(page) {
        if (this._isSingleView()) return page;
        if (page <= 1) return 1;
        return Math.floor(page / 2) + 1;
    }

    goToPage(pageNumber, instant) {
        if (!this.Book) {
            return;
        }
        var o = this.options;
        pageNumber = o.rightToLeft && o.pages && o.pages.length ? o.pages.length - pageNumber + 1 : pageNumber;
        pageNumber = o.rightToLeft && !o.backCover ? pageNumber + 1 : pageNumber;

        if (!instant) {
            this.flippingPage = true;
        }

        if (!this.options.cover) {
            pageNumber++;
        }

        if (pageNumber < 1) {
            pageNumber = 1;
        } else if (pageNumber > this.options.numPages && !this.options.rightToLeft) {
            pageNumber = this.options.numPages;
        }

        this.Book.goToPage(pageNumber, instant);
        this.deselectText();
    }

    moveBook(direction) {
        if (this.Book && this.Book.move) {
            this.Book.move(direction);
        }
    }

    // How far each overlaying menu's centred controls reach in from its edge.
    // Only centred content counts — items parked in the corners leave the middle
    // of the book clear. Measured from the rendered pill rather than the menu
    // strip, so it follows icon size, padding and custom styling, and ignores the
    // margin outside the pill that the book is free to occupy.
    overlayMenuReach(dock) {
        const o = this.options;
        const none = { top: 0, bottom: 0 };
        if (this.minimalViewActive || !this.menuShowing || !this.wrapper) return none;

        const centerItems = (menu) => {
            if (!menu) return null;
            // A progress bar spans the full width, so it counts wherever it sits.
            const bar = menu.querySelector('.flipbook-progress-bar');
            if (bar) return bar;
            const center = menu.querySelector('.flipbook-menu-center');
            if (!center) return null;
            const pill = center.querySelector('.flipbook-menu-grouped');
            if (pill) return pill;
            return center.querySelector('.flipbook-menu-btn, .flipbook-currentPageHolder') ? center : null;
        };

        const wrap = this.wrapper.getBoundingClientRect();
        const reach = (menu, fromBottom) => {
            const items = dock ? menu && menu.querySelector('.flipbook-menu-center .flipbook-menu-grouped') : centerItems(menu);
            if (!items) return 0;
            const rect = items.getBoundingClientRect();
            if (!rect.height) return 0;
            const inner = fromBottom ? wrap.bottom - rect.top : rect.bottom - wrap.top;
            const outer = dock ? Math.max(0, fromBottom ? wrap.bottom - rect.bottom : rect.top - wrap.top) : 0;
            return Math.max(0, inner + outer);
        };

        return {
            top: o.menu2OverBook ? reach(this.menuTop, false) : 0,
            bottom: o.menuOverBook ? reach(this.menuBottom, true) : 0,
        };
    }

    updateBookLayerSize() {
        const o = this.options;
        const scrollMode = o.viewMode == 'scroll';
        const topMenuH =
            !this.minimalViewActive && this.menuShowing && !o.menu2OverBook && !(scrollMode && o.menu2Transparent) && this.menuTop
                ? this.menuTop.offsetHeight
                : 0;
        const railW = this.railWidth();
        const bottomMenuH =
            !o.menuRail && !this.minimalViewActive && this.menuShowing && !o.menuOverBook && !(scrollMode && o.menuTransparent) && this.menuBottom
                ? this.menuBottom.offsetHeight
                : 0;
        const is3dBook = o.viewMode == '3d' || o.viewMode == '2d';
        const isZoomed = this.zoom > 1;
        const is3dBookZoomed = is3dBook && isZoomed;
        // const is3dBookZoomed = false;
        // const hasPadding = o.viewMode != 'swipe' && o.viewMode != 'scroll';
        const hasPadding = o.viewMode == 'webgl';
        const overlay = this.autoHideActive() ? { top: 0, bottom: 0 } : this.overlayMenuReach(scrollMode);
        // In lightbox/fullscreen the flip headroom comes from the menu heights, but
        // topMenuH/bottomMenuH are 0 for a menu that overlays the book — so a layout
        // where both overlay would leave no headroom at all and pages would clip
        // mid-flip. Count the overlaying menus' measured reach as well.
        const bookVerticalPadding = hasPadding
            ? this.options.lightBox || this.fullscreenActive
                ? Math.max(topMenuH, bottomMenuH, overlay.top, overlay.bottom, railW || this.autoHideActive() ? 51 : 0)
                : o.bookVerticalPadding
            : 0;

        this.bookVerticalPadding = bookVerticalPadding;

        const stripH =
            this.thumbStripShowing && this.thumbStrip
                ? this.thumbStrip.el.offsetHeight + (this.autoHideActive() && this.menuBottom ? this.menuBottom.offsetHeight + 8 : 0)
                : 0;

        // A menu that overlays the book doesn't shrink the layer, so the book stays
        // centered in the full height and the menu sits on top of its edge. Shift the
        // layer by half the difference between the two overlaying menus: the height
        // is unchanged, so the book keeps its size, but it re-centers in the space
        // they leave free. With controls on both edges the two cancel out and nothing
        // moves; with everything on one edge the book moves clear of it.
        // Only centred content counts as covering the book. Items parked in the left
        // and right corners leave the middle clear, so shifting the whole book to
        // clear them would give up height across the full width for nothing. An
        // empty menu is skipped too — it still reports a height, which would
        // otherwise cancel the shift. A progress bar spans the full width, so it counts.
        const overlayShift = scrollMode ? 0 : (overlay.bottom - overlay.top) / 2;

        const bookBottom =
            (!o.menuOverBook && !o.menuRail && this.menuBottom ? -bookVerticalPadding + bottomMenuH + stripH : -bookVerticalPadding + stripH) +
            (scrollMode ? overlay.bottom : overlayShift);
        const bookTop =
            (!o.menu2OverBook && this.menuTop ? -bookVerticalPadding + topMenuH : -bookVerticalPadding) +
            (scrollMode ? overlay.top : -overlayShift);

        const bottomValue = bookBottom + 'px';
        const topValue = bookTop + 'px';

        const style = this.bookLayer.style;

        if (style.bottom !== bottomValue) {
            style.bottom = bottomValue;
        }

        if (style.top !== topValue) {
            style.top = topValue;
        }

        const marginLeft = o.menuRail === 'left' ? railW + 'px' : '';
        const marginRight = o.menuRail === 'right' ? railW + 'px' : '';
        if (style.marginLeft !== marginLeft) style.marginLeft = marginLeft;
        if (style.marginRight !== marginRight) style.marginRight = marginRight;

        this.positionFirstPagePreloader();

        // if (is3dBook) {
        //     this.Book.onResize(true);
        // }
    }

    railWidth() {
        const o = this.options;
        return o.menuRail && this.menuBottom && this.menuShowing && !this.minimalViewActive ? this.menuBottom.offsetWidth : 0;
    }

    updateZoomButtons() {
        const zoom = this.zoom == null ? this.getZoomMin() : this.zoom;
        this.enableButton(this.btnZoomIn, this.zoomAvailable !== false && zoom < this.options.zoomMax);
        this.enableButton(this.btnZoomOut, zoom > this.getZoomMin());
    }

    onZoom(newZoom) {
        // prevent multiple handling of same zoom level
        if (this.zoomLevelHandled == newZoom) return;
        this.zoom = newZoom;
        this.zoomLevelHandled = newZoom;
        if (this.bookLayer) {
            this.bookLayer.classList.toggle('flipbook-zoomed-in', newZoom > 1 && this.zoomAvailable !== false);
        }

        // Block iOS pull-to-refresh while zoomed. touch-action: none on
        // descendants doesn't work over user-select: text elements (iOS
        // bypasses). overscroll-behavior on html applies regardless and
        // doesn't interfere with text selection.
        if (newZoom > 1) {
            if (this._savedOverscroll === undefined) {
                this._savedOverscroll = document.documentElement.style.overscrollBehavior || '';
            }
            document.documentElement.style.overscrollBehavior = 'contain';
        } else if (this._savedOverscroll !== undefined) {
            document.documentElement.style.overscrollBehavior = this._savedOverscroll;
            delete this._savedOverscroll;
        }
        this.updateZoomButtons();
        this.enableSwipe(newZoom <= 1);

        if (this.zoom > 1) {
            this.hideWrapperOverflow();
            // if book 3d, remove vertical padding to enable pan
        } else {
            // if book 3d, add vertical padding
        }
        this._scheduleFitPageAudio();

        const zoomedIn = newZoom > 1;
        if (zoomedIn && !this._gaZoomedIn) {
            this.sendGAEvent({
                event: 'flipbook_zoom',
                book_name: this.options.name,
                page_number: this.currentPageValue,
                zoom: newZoom,
                nonInteraction: true,
            });
        }
        this._gaZoomedIn = zoomedIn;
    }

    enableSwipe(val) {
        this.swipeEnabled = val;
    }

    createCurrentPage() {
        var self = this;
        var o = this.options;
        var menu;
        var cssClass = 'flipbook-currentPageHolder ';

        if (o.currentPage.vAlign == 'top') {
            if (o.currentPage.hAlign == 'left') {
                menu = this.menuTL;
            } else if (o.currentPage.hAlign == 'right') {
                menu = this.menuTR;
            } else {
                menu = this.menuTC;
            }
        } else {
            if (o.currentPage.hAlign == 'left') {
                menu = this.menuBL;
            } else if (o.currentPage.hAlign == 'right') {
                menu = this.menuBR;
            } else {
                menu = this.menuBC;
            }
        }

        var floating =
            (o.currentPage.vAlign == 'top' && o.menu2Transparent) ||
            (o.currentPage.vAlign != 'top' && o.menuTransparent);
        // Merge into whichever pill the counter's own menu container holds, so it
        // reads as one capsule with the buttons beside it rather than a second one.
        // Solid-bar layouts (menu not transparent) are unaffected — no pill exists.
        var joinPill = floating;
        var bgColor = joinPill ? 'none' : floating ? o.floatingBtnBackground : '';
        var color = floating ? o.floatingBtnColor : o.btnColor;
        var textShadiw = floating ? o.floatingBtnTextShadow : '';
        var radius = floating ? o.floatingBtnRadius : o.btnRadius;
        var shadow = joinPill ? 'none' : floating ? o.floatingBtnShadow : o.btnShadow;
        // When floating, use floatingBtnMargin so the pill doesn't stick to the edge
        var marginV = o.currentPage.marginV || (joinPill ? 0 : floating ? o.floatingBtnMargin : 0);
        var marginH = o.currentPage.marginH || (joinPill ? 0 : floating ? o.floatingBtnMargin : 0);
        var currentPageHolder = document.createElement('div');
        (joinPill ? this.getFloatingPill(menu) : menu).appendChild(currentPageHolder);

        currentPageHolder.addEventListener('click', function () {
            self.currentPageInput.focus();
        });

        currentPageHolder.style.margin = marginV + 'px ' + marginH + 'px';
        currentPageHolder.style.boxShadow = shadow;
        // When floating, match the compact pill height (40px content + 2px padding = 44px)
        currentPageHolder.style.height = (floating ? 40 : o.btnSize) + 'px';
        currentPageHolder.style.padding = floating ? '2px' : o.btnPaddingV + 'px 6px';
        if (!floating) currentPageHolder.style.minHeight = '0';

        if (!floating) {
            cssClass += ' skin-color';
        }
        currentPageHolder.className = cssClass;
        currentPageHolder.style.color = color;
        currentPageHolder.style.background = bgColor;
        currentPageHolder.style.textShadow = textShadiw;
        currentPageHolder.style.borderRadius = radius + 'px';

        if (o.currentPage.order) {
            currentPageHolder.style.order = o.currentPage.order;
        }

        this.currentPageHolder = currentPageHolder;

        var form = document.createElement('form');
        currentPageHolder.appendChild(form);

        form.addEventListener('submit', function (e) {
            e.preventDefault();
            var value = parseInt(self.currentPageInput.value, 10);

            if (!Number.isFinite(value) || value < 1 || value > o.pages.length) {
                self.currentPageInput.blur();
                return false;
            }

            if (String(value) === self.currentPageString) {
                self.currentPageInput.blur();
                return false;
            }

            self.currentPageString = String(value);
            value += self.options.pageNumberOffset;
            self.goToPage(value);
            self.currentPageInput.blur();
            return false;
        });

        this.currentPageInput = document.createElement('input');
        this.currentPageInput.type = 'text';
        this.currentPageInput.inputMode = 'numeric';
        this.currentPageInput.pattern = '[0-9]*';
        this.currentPageInput.className = 'flipbook-currentPageInput';
        this.currentPageInput.style.margin = marginV + 'px ' + marginH + 'px';
        this.currentPageInput.style.color = color;

        var measureInputWidth = function (text) {
            var span = document.createElement('span');
            span.style.visibility = 'hidden';
            span.style.position = 'absolute';
            span.style.whiteSpace = 'pre';
            span.className = 'flipbook-currentPageInput';
            document.body.appendChild(span);
            span.textContent = text || '0';
            var w = span.offsetWidth + 2;
            document.body.removeChild(span);
            return w;
        };

        this.currentPageInput.addEventListener('focus', function () {
            self.currentPageInput.select();
            self.fitCompactMenus();
        });

        this.currentPageInput.addEventListener('input', function () {
            var cleaned = self.currentPageInput.value.replace(/[^0-9]/g, '');
            if (cleaned !== self.currentPageInput.value) {
                self.currentPageInput.value = cleaned;
            }
            self.currentPageInput.style.width = measureInputWidth(self.currentPageInput.value) + 'px';
        });

        this.currentPageInput.addEventListener('change', function () {
            form.dispatchEvent(new Event('submit', { cancelable: true }));
        });

        this.currentPageInput.addEventListener('blur', function () {
            self.currentPageInput.value = self.currentPageString;
            self.currentPageInput.style.width = measureInputWidth(self.currentPageString) + 'px';
            self.fitCompactMenus();
        });

        form.appendChild(this.currentPageInput);

        var go = document.createElement('button');
        go.type = 'submit';
        go.className = 'flipbook-page-go';
        go.setAttribute('aria-label', 'OK');
        go.addEventListener('mousedown', function (e) {
            e.preventDefault();
        });
        go.appendChild(this.createSVGIcon('check'));
        form.appendChild(go);

        var digits = String(o.numPages).length;
        this.currentPageInput.classList.add('digits-' + digits);
        this.currentPageInput.setAttribute('maxlength', digits);

        this.currentPage = document.createElement('div');
        this.currentPage.className = 'flipbook-currentPageNumber';
        currentPageHolder.appendChild(this.currentPage);

        if (!floating) {
            this.currentPageInput.classList.add('skin-color');
        }
    }

    createMenuHeader(el, title, _) {
        var header = document.createElement('div');
        header.className = 'flipbook-menu-header skin-clor flipbook-font';
        el.appendChild(header);

        var titleSpan = document.createElement('span');
        titleSpan.textContent = title;
        titleSpan.className = 'flipbook-menu-title skin-color';
        header.appendChild(titleSpan);

        var btnClose = document.createElement('span');
        btnClose.className = 'flipbook-btn-close skin-color';
        header.appendChild(btnClose);
        btnClose.addEventListener('click', (e) => {
            e.stopPropagation();
            e.preventDefault();
            this.closeMenus();
        });

        var closeIcon = this.createSVGIcon('close');
        closeIcon.classList.add('skin-color');
        btnClose.appendChild(closeIcon);
    }

    sideMenuLayer() {
        if (!this._sideMenuLayer) {
            this._sideMenuLayer = document.createElement('div');
            this._sideMenuLayer.className = 'flipbook-side-menu-layer';
            this.wrapper.appendChild(this._sideMenuLayer);
        }
        return this._sideMenuLayer;
    }

    createToc() {
        var tocArray = this.options.tableOfContent;

        this.tocHolder = document.createElement('div');
        this.tocHolder.className = 'flipbook-tocHolder flipbook-side-menu skin-color-bg flipbook-border';
        this.sideMenuLayer().appendChild(this.tocHolder);
        this.tocHolder.style[this.options.sideMenuPosition] = '0';
        if (this.options.sideMenuPosition === 'right') this.tocHolder.classList.add('flipbook-side-menu-right');
        this.tocHolder.classList.add('flipbook-hidden');

        this.createMenuHeader(this.tocHolder, this.strings.tableOfContent, this.toggleToc);

        this.toc = document.createElement('div');
        this.toc.className = 'flipbook-toc';
        this.tocHolder.appendChild(this.toc);

        var arr = this.options.pages;

        if (!tocArray || !tocArray.length) {
            tocArray = [];
            for (var i = 0; i < arr.length; i++) {
                if (arr[i].title) {
                    tocArray.push({
                        title: arr[i].title,
                        page: String(i + 1),
                        pageNumberDisplay: arr[i].name,
                    });
                }
            }
        }

        for (var i = 0; i < tocArray.length; i++) {
            var target = tocArray[i].page ? arr[tocArray[i].page - 1] : null;
            if (target && target.name) {
                tocArray[i].pageNumberDisplay = target.name;
            }
        }

        this.tocScroller = this.buildTOC(tocArray);
        this.tocScroller.className = 'flipbook-toc-scroller';
        this.toc.appendChild(this.tocScroller);

        this.tocHolder.addEventListener('click', (e) => {
            if (e.target === this.tocHolder && this._sheetPanels) this.closeMenus();
        });

        this._tocFlat = [];
        this.resolveTocPages(tocArray);
        this.on('pagechange', () => this.updateTocActive());

        this.tocCreated = true;
        this.toggleToc();
    }

    resolveTocPages(items) {
        const pdf = this.pdfService && this.pdfService.pdfDocument;
        items.forEach((item) => {
            this._tocFlat.push(item);
            if (item.page) item._page = Number(item.page);
            else if (item.dest && pdf) {
                Promise.resolve(typeof item.dest === 'string' ? pdf.getDestination(item.dest) : item.dest)
                    .then((dest) => pdf.getPageIndex(dest[0]))
                    .then((index) => {
                        item._page = this.options.doublePage ? 2 * index + 1 : index + 1;
                        if (!item._pageEl.textContent) item._pageEl.textContent = item._page;
                        this.updateTocActive();
                    })
                    .catch(() => {});
            }
            if (item.items) this.resolveTocPages(item.items);
        });
    }

    updateTocActive(scroll) {
        if (!this.tocShowing || !this._tocFlat || !this.cPage) return;
        const current = Math.max.apply(null, this.cPage) + 1;
        let best = null;
        this._tocFlat.forEach((item) => {
            if (item._page && item._page <= current && (!best || item._page >= best._page)) best = item;
        });

        let el = best && best._el;
        while (el && !el.offsetParent) {
            const parent = el.closest('ul').parentElement;
            el = parent && parent.querySelector(':scope > .toc-item');
        }

        if (this._tocActiveEl && this._tocActiveEl !== el) this._tocActiveEl.classList.remove('is-active');
        if (el) el.classList.add('is-active');
        this._tocActiveEl = el;

        if (scroll && el) {
            const top = el.getBoundingClientRect().top - this.toc.getBoundingClientRect().top + this.toc.scrollTop;
            this.toc.scrollTop = top - this.toc.clientHeight / 2;
        }
    }

    buildTOC(items) {
        const self = this;
        const ul = document.createElement('ul');
        const expandSvg = this.createSVGIcon('next');

        items.forEach((item) => {
            const li = document.createElement('li');

            const itemDiv = document.createElement('div');
            itemDiv.classList.add('toc-item', 'skin-color');

            const titleContainer = document.createElement('div');
            titleContainer.classList.add('title-container');

            if (item.items && item.items.length > 0) {
                const expandIcon = document.createElement('span');
                expandIcon.classList.add('expand-icon');

                expandIcon.innerHTML = expandSvg.outerHTML;

                expandIcon.addEventListener('click', function (event) {
                    event.stopPropagation();
                    const subUl = li.querySelector('ul');
                    if (subUl.style.display === 'none') {
                        subUl.style.display = 'block';
                        subUl.dataset.expanded = 'true';
                        expandIcon.classList.add('expanded');
                    } else {
                        subUl.style.display = 'none';
                        subUl.dataset.expanded = 'false';
                        expandIcon.classList.remove('expanded');
                    }
                    self.updateTocActive();
                });

                titleContainer.appendChild(expandIcon);
            } else {
                const spacer = document.createElement('span');
                spacer.classList.add('spacer');
                spacer.innerHTML = '&nbsp;';
                titleContainer.appendChild(spacer);
            }

            const titleSpan = document.createElement('span');
            titleSpan.textContent = item.title;
            titleSpan.classList.add('title');
            titleContainer.appendChild(titleSpan);

            itemDiv.appendChild(titleContainer);

            const pageSpan = document.createElement('span');
            pageSpan.textContent = item.pageNumberDisplay || item.page || '';
            pageSpan.classList.add('page-number');
            itemDiv.appendChild(pageSpan);
            item._el = itemDiv;
            item._pageEl = pageSpan;

            itemDiv.addEventListener('click', function (e) {
                e.stopPropagation();
                e.preventDefault();

                if (self.options.tableOfContentCloseOnClick) {
                    self.toggleToc(false);
                }

                if (!item.page && item.dest) {
                    if (typeof item.dest === 'string') {
                        self.pdfService.pdfDocument.getDestination(item.dest).then(function (destArray) {
                            self.goToDest(destArray);
                        });
                    } else {
                        self.goToDest(item.dest);
                    }
                } else {
                    var targetPage = Number(item.page);

                    setTimeout(function () {
                        self.goToPage(targetPage);
                    }, 200);
                }
            });

            li.appendChild(itemDiv);

            if (item.items && item.items.length > 0) {
                const subUl = this.buildTOC(item.items);
                subUl.style.display = 'none';
                li.appendChild(subUl);
            }

            ul.appendChild(li);
        });

        return ul;
    }

    goToDest(destArray) {
        }

    enablePrev(val) {
        if (this.prevEnabled == val || !this.btnPrev) return;
        this.enableButton(this.btnPrev, val);
        this.enableButton(this.btnFirst, val);
        this.prevEnabled = val;
        this.Book.enablePrev(val);
    }

    enableNext(val) {
        if (this.nextEnabled == val || !this.btnNext) return;
        this.enableButton(this.btnNext, val);
        this.enableButton(this.btnLast, val);
        this.nextEnabled = val;
        this.Book.enableNext(val);
    }

    enableButton(button, enabled) {
        if (!button) {
            return;
        }

        button.classList.toggle('disabled', !enabled);
        if (button.$compact) button.$compact.classList.toggle('disabled', !enabled);

        button.enabled = enabled;
    }

    resize(force) {
        this.syncActiveButtons();
        if (!this.Book || !this.Book.enabled) {
            return;
        }

        const sidebarVisible = this.tocShowing || this.thumbsShowing || this.searchShowing || this.bookmarkShowing;
        if (!sidebarVisible) this.bookLayer.style[this.options.sideMenuPosition] = '0px';
        this.updateBookLayerSize();
        let rect = this.bookLayer.getBoundingClientRect();
        if (!rect.width || !rect.height) {
            return;
        }
        if (!force && this.wrapperW === rect.width && this.wrapperH === rect.height && this.sidebarVisible === sidebarVisible) {
            return;
        }

        this.wrapperW = rect.width;
        this.wrapperH = rect.height;
        this.sidebarVisible = sidebarVisible;

        if (this.checkRailFit()) return;

        if (sidebarVisible) {
            var sidebarWdith = this.tocShowing
                ? this.tocHolder.getBoundingClientRect().width
                : this.thumbsShowing && this.options.thumbsStyle === 'overlay'
                  ? 0
                  : this.thumbs.thumbHolder.getBoundingClientRect().width;

            if (this._sheetPanels) sidebarWdith = 0;
            this.bookLayer.style[this.options.sideMenuPosition] = `${sidebarWdith}px`;
            const railW = this.railWidth();
            let sideMenuCss = {
                bottom: '0px',
                top: '0px',
                marginLeft: this.options.menuRail === 'left' ? railW + 'px' : '',
                marginRight: this.options.menuRail === 'right' ? railW + 'px' : '',
            };
            if (!this.options.sideMenuOverMenu && !this.options.menuRail) {
                sideMenuCss.bottom = this.menuBottom.offsetHeight + 'px';
            }
            if (!this.options.sideMenuOverMenu2) {
                sideMenuCss.top = this.menuTop.offsetHeight + 'px';
            }

            var sideMenus = this.wrapper.querySelectorAll('.flipbook-side-menu');

            sideMenus.forEach(function (element) {
                for (var property in sideMenuCss) {
                    if (sideMenuCss.hasOwnProperty(property)) {
                        element.style[property] = sideMenuCss[property];
                    }
                }
            });
        } else {
            this.bookLayer.style[this.options.sideMenuPosition] = '0px';
        }

        this.adjustZoomLimits();

        this.Book.onResize(force);
        this.Book.zoomTo(this.options.zoomMin);
        this._scheduleFitPageAudio();
    }

    // Re-measure and re-fit after something changed the space available to the book.
    // resize() on its own is not enough: it early-returns on an unchanged layer rect,
    // and bookVerticalPadding, the zoom limits and the single/double view test all key
    // off state rather than off that rect — so a pass computed a moment too early (iOS
    // reports pre-rotation metrics; the view flips as the width crosses
    // responsiveViewTreshold) sticks, with nothing able to correct it afterwards.
    //
    // Resets zoom to the new fit, like every other resize path does. Carrying the old
    // zoom across would be worse than useless: a reader at the default sits at the old
    // zoomMin, so preserving it keeps the book at the previous fit size.
    refitViewport() {
        if (!this.Book) return;
        this.resizeContainer();
        this.resize(true);
    }

    // The pass we do now can be computed against a state that is about to change, and
    // resize()'s unchanged-rect guard blocks any later correction — so re-fit once more
    // after things settle. Debounced, so dragging a window edge only re-fits at the end.
    scheduleRefit() {
        clearTimeout(this._refitTimer);
        this._refitTimer = setTimeout(() => this.refitViewport(), 250);
    }

    adjustZoomLimits() {
        var o = this.options;
        var wrapperRatio = this.wrapperW / this.wrapperH;
        var pageRatio = this.pageW / this.pageH;
        var bookRatio = 2 * pageRatio;

        // zoomMin is the share of the space left free by overlaying menus that the
        // book fills — 1 means right up against them. Clamped to 0.95–1: anything
        // lower only wastes room, which is what the old estimate here did (it
        // subtracted twice the taller menu plus a margin, so a single 60px pill
        // shrank the book by 140px).
        //
        // The configured value is captured once. This runs on every resize and
        // writes back to the same option, so reading it each time would compound.
        if (this._zoomMinOption === undefined) {
            const configured = Number(o.zoomMin);
            this._zoomMinOption = isFinite(configured) ? configured : 1;
        }
        const fill = Math.min(1, Math.max(0.95, isFinite(this._zoomMinOption) ? this._zoomMinOption : 1));
        const overlay = this.autoHideActive() ? { top: 0, bottom: 0 } : this.overlayMenuReach();
        // Measure against the visible container, not the padded layer. wrapperH
        // includes bookVerticalPadding on both sides, which is headroom for pages to
        // lift mid-flip — not space the book may fill. Using it as the base made the
        // book grow whenever the padding grew, which is backwards, and made the size
        // change whenever the padding did (normal vs fullscreen).
        const visibleH = Math.max(0, this.wrapperH - 2 * (this.bookVerticalPadding || 0)) || this.wrapperH;
        const visibleW = this.wrapperW;

        // Work from the height the book actually takes at zoom 1, which is the
        // smaller of the two fits. A book constrained by width is already shorter
        // than the space available, so an overlaying menu costs it nothing — the
        // earlier height-only formula shrank it anyway and it never filled the width.
        // bookRatio above is always the two-page spread; in single/cover view the
        // book is one page wide, which is what makes a narrow container width-bound.
        const viewRatio = this._isSingleView() ? pageRatio : bookRatio;
        const fitH = viewRatio > 0 ? Math.min(visibleH, visibleW / viewRatio) : visibleH;

        // Only give up height where the menus would actually cover the book.
        const target = Math.max(0, Math.min(fitH, visibleH - overlay.top - overlay.bottom));
        o.zoomMin = fitH > 0 ? (target / fitH) * fill : fill;

        // For html-only flipbooks the zoomed-in view is live DOM (the
        // html2canvas bitmap is only shown briefly during page flips), so the
        // texture-resolution cap doesn't apply. Use htmlZoomMax instead.
        const htmlOnly =
            !o.pdfMode && o.pages && o.pages.length && o.pages.every((p) => !p.src && p.htmlContent);

        if (htmlOnly) {
            o.zoomMax = Math.max(o.htmlZoomMax || 4, o.zoomMin);
            return;
        }

        // Cap zoom based on the page's CSS-pixel size, not physical pixels.
        // Reasoning: users perceive zoom in CSS units, but if we cap at
        // physical pixels (visualH × dpr) a retina device with dpr=3 zooms
        // ~3× less than a non-retina display with the same source texture,
        // even though the visible CSS extent is the same. Capping by CSS
        // px gives consistent zoom range across devices; mild upsampling
        // on retina at peak zoom is barely visible (3× more raster
        // bandwidth absorbs it).
        //
        // Use the VISIBLE area, not bookLayer dimensions: webgl extends the
        // bookLayer with bookVerticalPadding so panning at zoom > 1 has room
        // to move; that extension shouldn't inflate the at-zoom-1 page-size
        // estimate. visualH/W is the cell area the page actually occupies
        // when fit at zoom=1.
        const padY = (this.bookVerticalPadding || 0) * 2;
        const visualH = Math.max(1, this.wrapperH - padY);
        const visualW = this.wrapperW;
        const visualRatio = visualW / visualH;

        // Landscape pages render width-capped at the GPU texture limit, so
        // their sharp ceiling is maxTexture / aspect — zooming past it only
        // upscales. Clamp the zoom target accordingly.
        let zoomSize = o.zoomSize;
        if (pageRatio > 1) {
            zoomSize = Math.min(zoomSize, (o.maxTextureSize || 4096) / pageRatio);
        }

        if (FLIPBOOK.flatModes[o.viewMode]) {
            const pageH = (this.Book && this.Book.fitPageH) || (o.viewMode == 'calendar' && !o.singlePageMode ? visualH / 2 : visualH);
            o.zoomMax = zoomSize / pageH;
        } else if (o.viewMode == 'scroll') {
            // Scroll is single-page: cap zoom so the visual page height in
            // CSS pixels stays close to the source texture size. Use
            // pageRatio (not bookRatio) since there's no spread.
            o.zoomMax = (zoomSize / visualH) * (visualRatio > pageRatio ? 1 : pageRatio / visualRatio);
        } else if (
            o.responsiveView &&
            visualW <= o.responsiveViewTreshold &&
            visualRatio < bookRatio &&
            visualRatio < o.responsiveViewRatio
        ) {
            o.zoomMax = (zoomSize / visualH) * (visualRatio > pageRatio ? 1 : pageRatio / visualRatio);
        } else {
            o.zoomMax = (zoomSize / visualH) * (visualRatio > bookRatio ? 1 : bookRatio / visualRatio);
        }

        o.zoomMax = Math.max(o.zoomMax, o.zoomMin);

        // zoomMax is viewport-derived, so the range can collapse to nothing (small
        // page texture against a large viewport). Below ~20% headroom the zoom is
        // invisible, and advertising it lies: click-to-zoom marks the page "zoomed"
        // for no visible change, leaving a zoom-out cursor on a book that never
        // zoomed.
        this.zoomAvailable = o.zoomMax > this.getZoomMin() * 1.2;
        if (this.bookLayer) {
            this.bookLayer.classList.toggle('flipbook-no-zoom', !this.zoomAvailable);
            this.bookLayer.classList.toggle('flipbook-zoomed-in', this.zoom > 1 && this.zoomAvailable);
        }
        // onZoom() memoizes on the zoom *level*, so a resize that only changes
        // zoomMax (fullscreen toggle) would leave the zoom buttons stale.
        this.updateZoomButtons();
    }

    pdfResize() {
        var self = this;
        self.Book.onZoom();
    }

    createThumbs() {
        this.thumbs = new FLIPBOOK.Thumbnails(this);
    }

    toggleThumbs(value) {
        if (!this.thumbs) {
            this.createThumbs();
        }

        if (typeof value != 'undefined') {
            this.thumbsShowing = !value;
        }

        // If closing, just close whatever is showing
        if (this.thumbsShowing || this.thumbStripShowing) {
            if (this.thumbsShowing) {
                this.thumbs.hide();
                this.thumbsShowing = false;
            }
            if (this.thumbStripShowing) {
                this.hideThumbStrip();
            }
            this.resize();
            return;
        }

        // Opening: restore last active view, or use configured default
        this.closeMenus();
        const view = this._sheetPanels ? 'grid' : this.lastThumbView || this.options.thumbsDefaultView;
        if (view === 'strip') {
            this.showThumbStrip();
        } else {
            this.thumbs.show(true);
            this.thumbsShowing = true;
        }

        this.resize();
    }

    minimizeThumbs() {
        if (this.thumbsShowing) {
            this.thumbs.hide();
            this.thumbsShowing = false;
        }
        this.lastThumbView = 'strip';
        this.showThumbStrip();
        this.resize();
    }

    maximizeThumbs() {
        this.hideThumbStrip();
        this.lastThumbView = 'grid';
        if (!this.thumbs) {
            this.createThumbs();
        }
        this.thumbs.show(true);
        this.thumbsShowing = true;
        this.resize();
    }

    showThumbStrip() {
        if (!this.thumbStrip) {
            this.thumbStrip = new FLIPBOOK.ThumbStrip(this);
        }
        this.thumbStrip.show();
        this.thumbStripShowing = true;
        this.updateBookLayerSize();
        this.resize();
    }

    hideThumbStrip() {
        if (this.thumbStrip) {
            this.thumbStrip.hide();
        }
        this.thumbStripShowing = false;
        this.updateBookLayerSize();
        this.resize();
    }

    toggleToc(value) {
        if (!this.tocCreated) {
            this.createToc();
            return;
        }

        if (!this.tocShowing || value) {
            this.closeMenus();
            this.tocShowing = true;
            this.tocHolder.classList.remove('flipbook-hidden');
            this.tocHolder.classList.remove('flipbook-side-menu-visible');
            setTimeout(() => {
                this.tocHolder.classList.add('flipbook-side-menu-visible');
            }, 20);
            this.updateTocActive(true);
        } else {
            this.tocHolder.classList.remove('flipbook-side-menu-visible');
            this.tocShowing = false;

            this.tocHolder.querySelectorAll('.expanded').forEach((el) => {
                el.classList.remove('expanded');
            });

            this.tocHolder.querySelectorAll('[data-expanded="true"]').forEach((el) => {
                el.dataset.expanded = 'false';
                el.style.display = 'none';
            });
        }

        this.resize();
    }

    toggleSearch(value, keepMarks) {
        }

    toggleBookmark(value) {
        }

    syncActiveButtons() {
        [
            [this.btnThumbs, this.thumbsShowing || this.thumbStripShowing],
            [this.btnToc, this.tocShowing],
            [this.btnSearch, this.searchShowing],
            [this.btnBookmark, this.bookmarkShowing],
            [this.btnAutoplay, this.autoplay],
        ].forEach(([btn, on]) => btn && btn.classList.toggle('flipbook-btn-active', !!on));
    }

    closeMenus() {
        if (this.thumbsShowing) {
            this.toggleThumbs();
        }
        if (this.thumbStripShowing) {
            this.hideThumbStrip();
        }
        if (this.tocShowing) {
            this.toggleToc();
        }
        if (this.searchShowing) {
            this.toggleSearch();
        }
        if (this.bookmarkShowing) {
            this.toggleBookmark();
        }

        if (this.printMenuShowing) {
            this.togglePrintMenu();
        }
        if (this.dlMenuShowing) {
            this.toggleDownloadMenu();
        }
        if (this.shareMenuShowing) {
            this.toggleShareMenu();
        }
        if (this.toolsMenuShowing) {
            this.toggleToolsMenu();
        }
        if (this.notesMenuShowing) {
            this.toggleNotesMenu();
        }
        if (this.passwordMenuShowing) {
            this.togglePasswordMenu();
        }
        this.tooltip2.hideTooltip();
    }

    toggleToolsMenu() {
        var self = this;

        if (!this.toolsMenu.parentNode) {
            this.btnTools.appendChild(this.toolsMenu);

            this.toolsMenu.addEventListener('click', function (event) {
                event.stopPropagation();
            });

            document.addEventListener('click', function (event) {
                if (self.toolsMenuShowing) {
                    self.toggleToolsMenu();
                }
                if (self.shareMenuShowing) {
                    self.toggleShareMenu();
                }
            });
        }

        if (!this.toolsMenuShowing) {
            this.closeMenus();
            this.toolsMenu.classList.remove('flipbook-hidden');
            this.toolsMenuShowing = true;
            this.btnTools.classList.add('flipbook-btn-active');
            this.btnTools.classList.remove('flipbook-has-tooltip');
            this.clampSubmenuToViewport(this.toolsMenu);
        } else {
            this.toolsMenu.classList.add('flipbook-hidden');
            this.toolsMenuShowing = false;
            this.btnTools.classList.remove('flipbook-btn-active');
            this.btnTools.classList.add('flipbook-has-tooltip');
        }
    }

    // Keep a submenu (tools/share) fully inside the viewport.
    // Uses translate so we don't have to know its original offset — simply
    // measures after display and shifts horizontally/vertically if clipped.
    clampSubmenuToViewport(menu) {
        if (!menu) return;
        menu.style.transform = '';
        menu.style.maxHeight = '';
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const pad = 4;
        const wrap = this.wrapper.getBoundingClientRect();
        const top = (menu.offsetParent ? menu.offsetParent.getBoundingClientRect().top : 0) + menu.offsetTop;
        const room = menu.closest('.flipbook-menuTop')
            ? Math.min(wrap.bottom, vh) - pad - top
            : top + menu.offsetHeight - Math.max(wrap.top, 0) - pad;
        if (menu.offsetHeight > room) {
            const chrome = menu.offsetHeight - parseFloat(getComputedStyle(menu).height);
            menu.style.maxHeight = Math.max(room - chrome, 0) + 'px';
        }
        const rect = menu.getBoundingClientRect();
        let shiftX = 0;
        let shiftY = 0;
        if (rect.right > vw - pad) shiftX = vw - pad - rect.right;
        if (rect.left + shiftX < pad) shiftX = pad - rect.left;
        if (rect.bottom > vh - pad) shiftY = vh - pad - rect.bottom;
        if (rect.top + shiftY < pad) shiftY = pad - rect.top;
        if (shiftX || shiftY) {
            menu.style.transform = `translate(${shiftX}px, ${shiftY}px)`;
        }
    }

    togglePrintMenu() {
        var self = this;

        if (!this.printMenu) {
            this.printMenu = document.createElement('div');
            this.printMenu.className = 'flipbook-sub-menu flipbook-font flipbook-border';
            this.wrapper.appendChild(this.printMenu);

            var center = document.createElement('div');
            center.className = 'flipbook-sub-menu-center';
            this.printMenu.appendChild(center);

            var content = document.createElement('div');
            content.className = 'flipbook-sub-menu-content skin-color-bg';
            center.appendChild(content);

            this.createMenuHeader(content, this.strings.print, this.togglePrintMenu.bind(this));

            var currentPageButton = document.createElement('a');
            currentPageButton.innerHTML =
                '<div class="c-p skin-color flipbook-btn">' + this.strings.printCurrentPage + '</div>';
            content.appendChild(currentPageButton);
            currentPageButton.addEventListener('click', function () {
                self.sendPrintEvent('current', self.cPage[0]);
                self.printPage(self.cPage[0], this);
            });

            var leftPageButton = document.createElement('a');
            leftPageButton.innerHTML =
                '<div class="c-l-p skin-color flipbook-btn">' + this.strings.printLeftPage + '</div>';
            content.appendChild(leftPageButton);
            leftPageButton.addEventListener('click', function () {
                self.sendPrintEvent('left', self.cPage[0]);
                self.printPage(self.cPage[0], this);
            });

            var rightPageButton = document.createElement('a');
            rightPageButton.innerHTML =
                '<div class="c-r-p skin-color flipbook-btn">' + this.strings.printRightPage + '</div>';
            content.appendChild(rightPageButton);
            rightPageButton.addEventListener('click', function () {
                self.sendPrintEvent('right', self.cPage[1]);
                self.printPage(self.cPage[1], this);
            });

            var allPagesButton = document.createElement('a');
            allPagesButton.innerHTML = '<div class="skin-color flipbook-btn">' + this.strings.printAllPages + '</div>';
            content.appendChild(allPagesButton);
            allPagesButton.addEventListener('click', function () {
                self.sendPrintEvent('all');
                self.togglePrintWindow();
            });

            this.closeMenus();
            this.printMenuShowing = true;
            this.updateCurrentPage();
        } else if (!this.printMenuShowing) {
            this.closeMenus();
            this.printMenu.style.display = 'block';
            this.printMenuShowing = true;
            this.updateCurrentPage();
        } else {
            this.printMenu.style.display = 'none';
            this.printMenuShowing = false;
        }
    }

    toggleDownloadMenu() {
        }

    toggleShareMenu() {
        var self = this;
        if (!this.shareMenu.parentNode) {
            this.btnShare.appendChild(this.shareMenu);

            this.shareMenu.addEventListener('click', function (event) {
                event.stopPropagation();
            });

            document.addEventListener('click', function (event) {
                if (self.toolsMenuShowing) {
                    self.toggleToolsMenu();
                }
                if (self.shareMenuShowing) {
                    self.toggleShareMenu();
                }
            });

            var o = this.options;
            var networks = [
                'facebook',
                'twitter',
                ];

            var left = window.screen.width / 2 - 300;
            var top = window.screen.height / 2 - 300;

            networks.forEach(function (network) {
                if (o[network].enabled) {
                    var btn = document.createElement('span');
                    btn.className = 'flipbook-menu-btn-wrapper flipbook-menu-btn-tint flipbook-has-tooltip skin-color';
                    btn.setAttribute('data-network', network);
                    btn.setAttribute('data-tooltip', o[network].title || o.strings[network]);

                    btn.style.width = `${o.btnSize}px`;
                    btn.style.height = `${o.btnSize}px`;

                    let svg = self.createSVGIcon(network);
                    svg.classList.add('skin-color');
                    btn.appendChild(svg);

                    self.shareMenu.appendChild(btn);

                    btn.addEventListener('click', function (e) {
                        e.preventDefault();
                        e.stopPropagation();

                        var network = this.dataset.network;

                        if (network == 'copyLink') {
                            var currentUrl = o.shareUrl || window.location.href;
                            try {
                                currentUrl = decodeURIComponent(currentUrl);
                            } catch (e) {}

                            function fallbackCopyTextToClipboard(text) {
                                const textArea = document.createElement('textarea');
                                textArea.value = text;
                                textArea.style.position = 'fixed'; // Avoid scrolling to bottom of page
                                document.body.appendChild(textArea);
                                textArea.focus({ preventScroll: true });
                                textArea.select();
                                try {
                                    document.execCommand('copy');
                                    showCopiedFeedback();
                                } catch (err) {
                                    console.error('Fallback: Unable to copy text', err);
                                }
                                document.body.removeChild(textArea);
                            }

                            function showCopiedFeedback() {
                                btn.setAttribute('data-tooltip', o.strings.copied);
                                if (self.tooltip2) {
                                    self.tooltip2.showTooltip(btn);
                                }
                                setTimeout(() => {
                                    btn.setAttribute('data-tooltip', o.strings.copyLink);
                                    if (self.tooltip2) {
                                        self.tooltip2.hideTooltip();
                                    }
                                }, 2000);
                            }

                            if (navigator.clipboard && navigator.clipboard.writeText) {
                                navigator.clipboard
                                    .writeText(currentUrl)
                                    .then(() => {
                                        showCopiedFeedback();
                                    })
                                    .catch((err) => {
                                        console.error('Failed to copy the link: ', err);
                                        fallbackCopyTextToClipboard(currentUrl);
                                    });
                            } else {
                                fallbackCopyTextToClipboard(currentUrl);
                            }

                            self.sendGAEvent({
                                event: 'flipbook_share',
                                book_name: self.options.name,
                                url: currentUrl,
                                nonInteraction: true,
                            });
                        } else {
                            var text = encodeURIComponent(
                                o.shareTitle || o[network].description || 'Check out this flipbook'
                            );
                            var url = encodeURIComponent(o.shareUrl || window.location.href);
                            var image = encodeURIComponent(o.shareImage || '');
                            var shareUrl;

                            switch (network) {
                                case 'facebook':
                                    shareUrl = 'https://www.facebook.com/sharer.php?u=' + url + '&t=' + text;
                                    break;
                                case 'twitter':
                                    shareUrl = 'https://twitter.com/intent/tweet?text=' + text + '&url=' + url;
                                    break;
                                }

                            window.open(
                                shareUrl,
                                'Share',
                                'toolbar=no, location=no, directories=no, status=no, ' +
                                    'menubar=no, scrollbars=no, resizable=no, copyhistory=no, ' +
                                    'width=600, height=600, top=' +
                                    top +
                                    ', left=' +
                                    left
                            );

                            self.sendGAEvent({
                                event: 'flipbook_share',
                                book_name: self.options.name,
                                url: shareUrl,
                                nonInteraction: true,
                            });
                        }
                    });
                }
            });
        }

        if (!this.shareMenuShowing) {
            const inBar = this.btnShare.offsetParent && !(this.toolsMenu && this.toolsMenu.contains(this.btnShare));
            this._shareAnchor = inBar || !this.btnTools ? this.btnShare : this.btnTools;
            if (this.shareMenu.parentNode !== this._shareAnchor) this._shareAnchor.appendChild(this.shareMenu);
            this.closeMenus();
            this.shareMenu.classList.remove('flipbook-hidden');
            this.shareMenuShowing = true;
            this._shareAnchor.classList.add('flipbook-btn-active');
            this._shareAnchor.classList.remove('flipbook-has-tooltip');

            setTimeout(function () {
                self.shareMenu.style.right = '0';
                const wrapperRect = self.wrapper.getBoundingClientRect();
                const menuRect = self.shareMenu.getBoundingClientRect();

                if (menuRect.left < wrapperRect.left) {
                    self.shareMenu.style.right =
                        menuRect.left - wrapperRect.left - (wrapperRect.width - menuRect.width) / 2 + 'px';
                }
            }, 0);
        } else {
            this.shareMenu.classList.add('flipbook-hidden');
            this.shareMenuShowing = false;
            this._shareAnchor.classList.remove('flipbook-btn-active');
            this._shareAnchor.classList.add('flipbook-has-tooltip');
        }
    }

    toggleNotesMenu() {
        }

    updateNoteSettings(noteType) {
        this.options.noteTypes.forEach(function (type) {
            if (type.id == noteType.id) {
                type.enabled = noteType.enabled;
            }
        });
        this.noteService.updateNoteVisibility();
    }

    bookmarkPage(index) {
        }

    removeBookmark(index) {
        }

    isBookmarked(index) {
        var arr = this.getBookmarkedPages();
        return arr.indexOf(String(index)) > 0;
    }

    getBookmarkedPages() {
        var str = localStorage.getItem(this.options.name + '_flipbook_bookmarks');
        if (str) {
            return str.split(';');
        } else {
            return [];
        }
    }

    setBookmarkedPages(arr) {
        localStorage.setItem(this.options.name + '_flipbook_bookmarks', arr.join(';'));
    }
    async bitmapToBlob(bmp) {
        // The bitmap belongs to the page cache and can be shared by two book
        // pages (doublePage spreads) — never close() it here; that detaches
        // the cached copy and the next print/render throws "image source is
        // detached".
        // OffscreenCanvas when available (fast path)
        if (typeof OffscreenCanvas !== 'undefined') {
            const oc = new OffscreenCanvas(bmp.width, bmp.height);
            const ctx = oc.getContext('2d');
            ctx.drawImage(bmp, 0, 0);
            return oc.convertToBlob({ type: 'image/png' });
        }
        // Fallback to regular canvas
        const c = document.createElement('canvas');
        c.width = bmp.width;
        c.height = bmp.height;
        const ctx = c.getContext('2d');
        ctx.drawImage(bmp, 0, 0);
        const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
        // help GC
        c.width = c.height = 1;
        return blob;
    }

    async bitmapToBlobUrl(bmp) {
        return URL.createObjectURL(await this.bitmapToBlob(bmp));
    }

    // One printable item per page — {url} for direct sources, {blob} for
    // rendered bitmaps and html captures. Sequential on purpose: one capture
    // canvas alive at a time.
    async collectPrintItems() {
        const items = [];
        for (let i = 0; i < this.options.pages.length; i++) {
            const page = this.options.pages[i];
            if (!page || page.locked) continue;
            try {
                if (page.print || page.src) {
                    items.push({ url: page.print || page.src });
                } else if (page.images && Object.keys(page.images).length) {
                    const tiers = Object.keys(page.images)
                        .map(Number)
                        .sort((a, b) => b - a);
                    const img = page.images[tiers[0]];
                    const s = img && (img.currentSrc || img.src);
                    if (s && s.indexOf('blob:') === 0) {
                        const blob = await fetch(s)
                            .then((r) => r.blob())
                            .catch(() => null);
                        if (blob) items.push({ blob });
                    } else if (s) {
                        items.push({ url: s });
                    }
                } else if (page.imageBitmap && Object.keys(page.imageBitmap).length) {
                    const tiers = Object.keys(page.imageBitmap)
                        .map(Number)
                        .filter((s) => page.imageBitmap[s] && page.imageBitmap[s].width)
                        .sort((a, b) => b - a);
                    if (tiers.length) {
                        items.push({ blob: await this.bitmapToBlob(page.imageBitmap[tiers[0]]) });
                    }
                } else if (page.htmlContent && !this.options.pdfMode) {
                    if (page._htmlBitmap && page._htmlBitmap.width) {
                        items.push({ blob: await this.bitmapToBlob(page._htmlBitmap) });
                    } else if (FLIPBOOK.captureHtmlPage) {
                        const canvas = await FLIPBOOK.captureHtmlPage(
                            page,
                            this.options.htmlPageWidth || 1000,
                            this.options.htmlPageHeight || 1414,
                            this,
                            2
                        ).catch(() => null);
                        if (canvas) {
                            const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
                            canvas.width = canvas.height = 1;
                            if (blob) items.push({ blob });
                        }
                    }
                }
            } catch (e) {
                // skip pages that fail to serialize
            }
        }
        return items;
    }

    async urlToBlobUrl(u) {
        const res = await fetch(u, { mode: 'cors' });
        const blob = await res.blob();
        return URL.createObjectURL(blob);
    }

    sendPrintEvent(pages, index) {
        this.sendGAEvent({
            event: 'flipbook_print',
            book_name: this.options.name,
            page_number: this.currentPageValue,
            pages: pages,
            print_page: typeof index === 'number' ? index + 1 : undefined,
            nonInteraction: true,
        });
    }

    async printPage(index, _, retried) {
        const page = this.options.pages[index];
        const size = this.options.pageTextureLarge;

        if (!page) return;
        if (page.locked) return;

        let url = null;
        const tempBlobUrls = []; // so we can revoke later (optional)

        // try {
        // 1) Explicit print URL (could be image or PDF) — just use it.
        if (page.print) {
            url = page.print;

            // 2) Prefer direct page.src if present (already a usable URL or data: / blob:)
        } else if (page.src) {
            url = page.src;

            // 3) HTMLImageElement path — avoid canvas; use its currentSrc/src
        } else if (page.images && page.images[size]) {
            const img = page.images[size];
            const src = img.currentSrc || img.src;

            if (src) {
                // Usually you can pass this straight through:
                url = src;

                // If you *need* a blob URL (e.g., for cross-window lifetime), do:
                // const blobUrl = await urlToBlobUrl(src);
                // tempBlobUrls.push(blobUrl);
                // url = blobUrl;
            }

            // 4) ImageBitmap path — must serialize once, use blob URL
            // (a detached bitmap has width 0 — skip it so the reload below
            // re-renders instead of drawImage throwing)
        } else if (page.imageBitmap && page.imageBitmap[size] && page.imageBitmap[size].width) {
            const bmp = page.imageBitmap[size];
            const blobUrl = await this.bitmapToBlobUrl(bmp);
            tempBlobUrls.push(blobUrl);
            url = blobUrl;

            // Retry pass: the render may have landed under a different key
            // (license caps rescale the render) — print the largest tier.
        } else if (retried && page.imageBitmap) {
            const tiers = Object.keys(page.imageBitmap)
                .map(Number)
                .filter((s) => page.imageBitmap[s] && page.imageBitmap[s].width)
                .sort((a, b) => b - a);
            if (tiers.length) {
                const blobUrl = await this.bitmapToBlobUrl(page.imageBitmap[tiers[0]]);
                tempBlobUrls.push(blobUrl);
                url = blobUrl;
            }

            // 5) HTML pages (catalogs) — no src/images; print the cached
            // webgl capture, or capture the page now (works in any view mode).
            // pdfMode pages can carry htmlContent as an overlay (page-editor
            // elements) — those must print the rendered PDF page instead.
        } else if (page.htmlContent && !this.options.pdfMode) {
            if (page._htmlBitmap && page._htmlBitmap.width) {
                const blobUrl = await this.bitmapToBlobUrl(page._htmlBitmap);
                tempBlobUrls.push(blobUrl);
                url = blobUrl;
            } else if (FLIPBOOK.captureHtmlPage) {
                const canvas = await FLIPBOOK.captureHtmlPage(
                    page,
                    this.options.htmlPageWidth || 1000,
                    this.options.htmlPageHeight || 1414,
                    this,
                    2
                ).catch(() => null);
                if (canvas) {
                    const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
                    canvas.width = canvas.height = 1;
                    if (blob) {
                        const blobUrl = URL.createObjectURL(blob);
                        tempBlobUrls.push(blobUrl);
                        url = blobUrl;
                    }
                }
            }
        }
        // } catch (e) {
        //     console.warn('printPage: building URL failed, will try to loadPage()', e);
        // }

        if (url) {
            // If your togglePrintWindow revokes only the blob URLs it creates,
            // you can optionally revoke ours after a short delay:
            // this.togglePrintWindow(url);
            // setTimeout(() => tempBlobUrls.forEach(URL.revokeObjectURL), 5000);

            // Better: let togglePrintWindow clean up — pass an array it can revoke:
            if (!this._printTempUrls) this._printTempUrls = [];
            this._printTempUrls.push(...tempBlobUrls);
            this.togglePrintWindow(url);
            return;
        }

        // Nothing usable yet — load the page, then retry once (html pages
        // used to re-enter forever and overflow the stack)
        if (retried) return;
        const pageToLoad = this.options.cover ? index : index + 1;
        this.loadPage(pageToLoad, size, () => {
            // re-enter; now one of the fast paths should trigger
            this.printPage(index, undefined, true);
        });
    }

    async downloadPage(index, retried) {
        }

    printFile(url) {
        const isIframe = window.self !== window.top;
        if (isIframe) {
            parent.postMessage(
                {
                    type: 'print',
                    url: url,
                },
                '*'
            );
            return;
        }

        try {
            var printIframe = document.createElement('iframe');
            printIframe.classList.add('flipbook-hidden');
            printIframe.src = url;
            document.body.appendChild(printIframe);
            printIframe.contentWindow.onload = function () {
                var self = this;
                setTimeout(function () {
                    self.print();
                }, 100);
            };
        } catch (e) {}
    }

    togglePrintWindow(url) {
        const isIframe = window.self !== window.top;
        if (isIframe && url) {
            // blob: URLs are origin-bound — the parent page can't load them.
            // Send the Blob itself (structured clone); the parent mints its
            // own object URL and prints it.
            if (url.indexOf('blob:') === 0) {
                fetch(url)
                    .then((r) => r.blob())
                    .then((blob) => {
                        parent.postMessage({ type: 'print', blob: blob }, '*');
                    })
                    .catch(() => {
                        parent.postMessage({ type: 'print', url: url }, '*');
                    });
                return;
            }
            parent.postMessage(
                {
                    type: 'print',
                    url: url,
                },
                '*'
            );
            return;
        }

        var self = this;
        var printContent = '';

        if (url) {
            printContent = '<img src="' + url + '"/>\n';
        } else if (self.options.printPdfUrl) {
            self.printFile(self.options.printPdfUrl);
            return;
        } else if (self.options.pdfUrl) {
            self.printFile(self.options.pdfUrl);
            return;
        }

        function printme() {
            var pw = window.open('about:blank', '_new');
            if (!pw) return;
            pw.document.open();
            pw.document.write(printWindowHtml(printContent));
            pw.document.close();
        }

        function printWindowHtml(printContent) {
            return (
                '<html>\n' +
                '<head>\n' +
                '<script>\n' +
                'function step1() {\n' +
                "  setTimeout('step2()', 10);\n" +
                '}\n' +
                'function step2() {\n' +
                "  window.addEventListener('afterprint', function(){\n" +
                '       debugger;\n' +
                '       window.close();\n' +
                '  });\n' +
                '  window.print();\n' +
                '}\n' +
                '</scr' +
                'ipt>\n' +
                '<style>img {' +
                'display:block;' +
                'width:100%;' +
                'page-break-after: always;' +
                '}' +
                '@media print header{' +
                'display: none;' +
                '}</style>\n' +
                '</head>\n' +
                "<body onLoad='step1()'>\n" +
                printContent +
                '</body>\n' +
                '</html>\n'
            );
        }

        if (printContent) {
            printme();
            return;
        }

        // Print-all with no source PDF (catalogs, image books): collect
        // per-page images; embedded viewers hand them to the parent page.
        // Top-level: open the window before the async collection so the
        // user gesture still allows it (popup blockers).
        var isTop = window.self === window.top;
        var pw = isTop ? window.open('about:blank', '_new') : null;
        this.collectPrintItems().then((items) => {
            if (!items.length) {
                if (pw) pw.close();
                return;
            }
            if (!isTop) {
                parent.postMessage({ type: 'print', items: items }, '*');
                return;
            }
            printContent = items
                .map((it) => '<img src="' + (it.blob ? URL.createObjectURL(it.blob) : it.url) + '"/>\n')
                .join('');
            if (pw) {
                pw.document.open();
                pw.document.write(printWindowHtml(printContent));
                pw.document.close();
            }
        });
    }

    thumbsVertical() {
        if (!this.thumbsCreated) {
            return;
        }
    }

    isIOS() {
        return /iP(ad|hone|od)/.test(navigator.userAgent);
    }

    fakeScrollToHideToolbar() {
        if (!this.isIOS()) return;
        // Scroll down a bit, then immediately scroll back up
        const x = window.scrollX || window.pageXOffset;
        const y = window.scrollY || window.pageYOffset;
        window.scrollTo(x, y + 1);
        setTimeout(() => {
            window.scrollTo(x, y);
        }, 10);
    }

    fakeScrollToShowToolbar() {
        if (!this.isIOS()) return;
        // Scroll up a bit, then immediately scroll back down
        const x = window.scrollX || window.pageXOffset;
        const y = window.scrollY || window.pageYOffset;
        window.scrollTo(x, y - 1);
        setTimeout(() => {
            window.scrollTo(x, y);
        }, 10);
    }

    canFullscreen() {
        return !!(
            document.fullscreenEnabled ||
            document.webkitFullscreenEnabled ||
            document.mozFullScreenEnabled ||
            document.msFullscreenEnabled
        );
    }

    requestFullscreen(element) {
        const methods = ['requestFullscreen', 'mozRequestFullScreen', 'webkitRequestFullscreen', 'msRequestFullscreen'];
        for (const method of methods) {
            if (element[method]) {
                try {
                    const result = element[method]();
                    if (result && typeof result.then === 'function') {
                        result.catch((error) => this.handleFullscreenError(error));
                    }
                    return;
                } catch (error) {
                    this.handleFullscreenError(error);
                    return;
                }
            }
        }
        this.handleFullscreenError(new Error('Fullscreen API is not supported on this element.'));
    }

    exitFullscreen() {
        const methods = ['exitFullscreen', 'mozCancelFullScreen', 'webkitExitFullscreen', 'msExitFullscreen'];
        for (const method of methods) {
            if (document[method]) {
                try {
                    const result = document[method]();
                    if (result && typeof result.then === 'function') {
                        result.catch((error) => this.handleFullscreenError(error));
                    }
                    return;
                } catch (error) {
                    this.handleFullscreenError(error);
                    return;
                }
            }
        }
        this.handleFullscreenError(new Error('Exiting fullscreen API is not supported in this document.'));
    }

    toggleExpand() {
        if (this.options.hostFullscreen && window.self !== window.top) {
            this.handleFullscreenError();
            if (this.toolsMenuShowing) this.toggleToolsMenu();
            return;
        }
        const elem = this.fullscreenElement;
        const isFullscreen = () => {
            return !!(
                document.fullscreenElement ||
                document.mozFullScreenElement ||
                document.webkitFullscreenElement ||
                document.msFullscreenElement
            );
        };

        try {
            if (isFullscreen()) {
                this.exitFullscreen();
            } else {
                this.requestFullscreen(elem);
            }
        } catch (error) {
            this.handleFullscreenError(error);
        }

        if (this.toolsMenuShowing) {
            this.toggleToolsMenu();
        }
    }

    handleFullscreenError(error) {
        const elem = this.fullscreenElement;
        this.fullscreenActive = !this.fullscreenActive;
        const isIframe = window.self !== window.top;
        if (isIframe) {
            parent.postMessage(
                {
                    type: 'toggleExpand',
                    fullscreenActive: this.fullscreenActive,
                },
                '*'
            );
        } else {
            if (this.fullscreenActive) {
                if (elem !== document.body) {
                    this.saveScrollPosition();
                    document.body.classList.add('flipbook-overflow-hidden');
                    elem.classList.add('flipbook-browser-fullscreen');
                    this.elemParent = elem.parentNode;
                    document.body.appendChild(elem);
                    // this.fakeScrollToHideToolbar();
                }
            } else if (this.elemParent) {
                this.elemParent.appendChild(elem);
                this.elemParent = null;
                // this.fakeScrollToShowToolbar();
                document.body.classList.remove('flipbook-overflow-hidden');
                elem.classList.remove('flipbook-browser-fullscreen');
                this.restoreScrollPosition();
            }
        }

        this.toggleIcon(this.btnExpand, !this.fullscreenActive);

        // This is the faked fullscreen (iOS, where the Fullscreen API is missing): no
        // fullscreenchange event fires, so handleFsChange() never runs and nothing else
        // re-measures. Deferred — the element was just moved and reclassed, and has to
        // be laid out before it can be measured.
        requestAnimationFrame(() => this.refitViewport());
        this.scheduleRefit();
    }

    saveScrollPosition() {
        document.body.dataset.flipbookScrollX = window.scrollX || window.pageXOffset;
        document.body.dataset.flipbookScrollY = window.scrollY || window.pageYOffset;
    }

    restoreScrollPosition() {
        const scrollX = parseInt(document.body.dataset.flipbookScrollX || 0, 10);
        const scrollY = parseInt(document.body.dataset.flipbookScrollY || 0, 10);

        if (!isNaN(scrollX) && !isNaN(scrollY)) {
            window.scrollTo(scrollX, scrollY);
            delete document.body.dataset.flipbookScrollX;
            delete document.body.dataset.flipbookScrollY;
        }
    }

    expand() {}

    toggleSinglePage() {
        }

    toggleAutoplay(value) {
        }
};

// ZoomLayer — high-resolution overlay for zoomed-in viewing of book3 modes.
// When zoom > 1, book3's transform-stretched cached raster looks blurry
// (compositor caches at low CSS layout box and GPU-stretches). We hide
// book3 and show this layer, which puts the current spread's page images
// in a native overflow:auto container CSS-sized at scale × fit. Browser
// rasterizes images at display size — sharp.
FLIPBOOK.ZoomLayer = class {
    constructor(main) {
        this.main = main;
        this.options = main.options;
        this.shown = false;
        this.scale = 1;

        const el = document.createElement('div');
        el.className = 'flipbook-zoom-layer';
        el.style.cssText = [
            'position:absolute',
            'inset:0',
            'display:none',
            'overflow:auto',
            'z-index:5',
            'background:transparent',
            '-webkit-overflow-scrolling:touch',
            'touch-action:pan-x pan-y',
            'cursor:zoom-out',
        ].join(';');
        main.bookLayer.appendChild(el);
        this.el = el;

        const content = document.createElement('div');
        content.className = 'flipbook-zoom-layer-content';
        content.style.cssText = [
            'position:relative',
            'display:flex',
            'align-items:center',
            'justify-content:center',
            'min-width:100%',
            'min-height:100%',
            'width:max-content',
            'margin:0 auto',
            'gap:0',
        ].join(';');
        el.appendChild(content);
        this.content = content;

        // Block iOS native pinch on the layer; pinch flows through main's
        // touchSwipe → main.zoomTo → ZoomLayer.zoomTo same as scroll mode.
        ['gesturestart', 'gesturechange', 'gestureend'].forEach((name) => {
            el.addEventListener(name, (e) => e.preventDefault());
        });

        this._setupDragScroll();
    }

    // Mouse drag-to-scroll. overflow:auto doesn't drag-scroll on desktop;
    // wire up a mouse handler so click-and-drag pans the zoomed spread
    // (touch users get native panning via touch-action: pan-x pan-y).
    _setupDragScroll() {
        const el = this.el;
        let down = false;
        let startX = 0,
            startY = 0,
            startSL = 0,
            startST = 0;
        let moved = false;

        el.addEventListener('mousedown', (e) => {
            if (e.button !== 0) return;
            if (e.target.closest && e.target.closest('a, button, input, select, textarea')) return;
            down = true;
            moved = false;
            startX = e.clientX;
            startY = e.clientY;
            startSL = el.scrollLeft;
            startST = el.scrollTop;
            el.style.cursor = 'grabbing';
        });

        window.addEventListener(
            'mousemove',
            (e) => {
                if (!down) return;
                const dx = e.clientX - startX;
                const dy = e.clientY - startY;
                if (!moved && Math.abs(dx) + Math.abs(dy) > 3) moved = true;
                if (moved) {
                    e.preventDefault();
                    el.scrollLeft = startSL - dx;
                    el.scrollTop = startST - dy;
                }
            },
            { passive: false }
        );

        const stop = (e) => {
            if (!down) return;
            const wasMoved = moved;
            down = false;
            el.style.cursor = 'zoom-out';
            // Click without drag → zoom out (works on touch via the
            // synthetic click event browsers emit after a tap).
            if (!wasMoved && e && e.target && (!e.target.closest || !e.target.closest('a, button, input, select, textarea'))) {
                this._zoomOut();
            }
        };
        window.addEventListener('mouseup', stop);
        window.addEventListener('mouseleave', stop);
    }

    _zoomOut() {
        const main = this.main;
        if (!main || typeof main.zoomTo !== 'function') return;
        const zoomMin = main.getZoomMin ? main.getZoomMin() : 1;
        main.zoomTo(zoomMin, main.options.zoomTime || 300);
    }

    // Asynchronous: populate images, await decode, only THEN reveal the
    // layer. Otherwise users see an empty white panel during the ~50-200ms
    // it takes to fetch / decode high-tier renders.
    async show(scale) {
        if (this.shown) return;
        if (typeof scale === 'number') this.scale = scale;
        const myToken = ++this._loadToken;

        this._populate();
        this._layout();

        const imgs = Array.from(this.content.children).filter((c) => c.tagName === 'IMG');
        const decodes = imgs.map((img) => {
            // decode() requires src to be set first; loadPage may set it
            // async — wait for src to populate then decode.
            const waitSrc = new Promise((resolve) => {
                if (img.src) return resolve();
                const id = setInterval(() => {
                    if (img.src) {
                        clearInterval(id);
                        resolve();
                    }
                }, 30);
                setTimeout(() => {
                    clearInterval(id);
                    resolve();
                }, 5000);
            });
            return waitSrc.then(() => (img.decode ? img.decode().catch(() => {}) : Promise.resolve()));
        });
        await Promise.all(decodes);

        // hide() invalidates the token so a stale show() can't reveal the
        // layer after the user has zoomed back out.
        if (this._loadToken !== myToken) return;

        this.shown = true;
        this.el.style.display = 'block';
        const Book = this.main.Book;
        if (Book && Book.wrapper && Book.wrapper.style) {
            this._prevBookVisibility = Book.wrapper.style.visibility;
            Book.wrapper.style.visibility = 'hidden';
        }
        // Override the .flipbook-zoomed-in CSS rule on bookLayer that sets
        // touch-action: none. The layer needs pan-x pan-y; touch-action
        // chain uses the most restrictive ancestor, so relax bookLayer
        // while the layer is active.
        this._prevBookLayerTouchAction = this.main.bookLayer.style.touchAction;
        this.main.bookLayer.style.touchAction = 'pan-x pan-y';
    }

    hide() {
        // Invalidate any in-flight show (token mismatch makes it bail).
        this._loadToken = (this._loadToken || 0) + 1;
        if (!this.shown) {
            // Tear down the half-prepared content even if we never reached
            // the visible state.
            this.content.replaceChildren();
            return;
        }
        this.shown = false;
        this.el.style.display = 'none';
        this.content.replaceChildren();
        const Book = this.main.Book;
        if (Book && Book.wrapper && Book.wrapper.style) {
            Book.wrapper.style.visibility = this._prevBookVisibility || '';
        }
        this.main.bookLayer.style.touchAction = this._prevBookLayerTouchAction || '';
        this.scale = 1;
    }

    // Pull current visible spread's page indices from the underlying book
    // and render a wrapper per page containing both a high-tier <img>
    // and a scaled HTML overlay (text layer / links / captions).
    _populate() {
        const Book = this.main.Book;
        const o = this.options;
        const size = o.pageTextureLarge;

        const indices = [];
        const left = Book.getLeftPage && Book.getLeftPage();
        const right = Book.getRightPage && Book.getRightPage();
        if (left && !Book.singlePage && typeof left.indexBack === 'number') {
            indices.push(left.indexBack);
        }
        if (right && typeof right.indexFront === 'number') {
            indices.push(right.indexFront);
        }
        if (indices.length === 0) {
            const p = this.main.currentPageValue;
            if (typeof p === 'number') indices.push(Math.max(0, p - 1));
        }

        this.content.replaceChildren();
        indices.forEach((index) => {
            const pageEl = document.createElement('div');
            pageEl.className = 'flipbook-zoom-layer-page';
            pageEl.style.cssText = 'position:relative;flex-shrink:0;background:#fff;';

            const img = document.createElement('img');
            img.className = 'flipbook-zoom-layer-img';
            img.draggable = false;
            img.style.cssText = 'display:block;width:100%;height:100%;user-select:none;pointer-events:none;';
            pageEl.appendChild(img);

            // HTML overlay container — sized in _layout to a 1000-tall
            // coordinate space then scaled to scaledFitH (matches how
            // book3 / scroll size their per-page html overlays).
            const htmlEl = document.createElement('div');
            htmlEl.className = 'flipbook-zoom-layer-html';
            htmlEl.style.cssText = 'position:absolute;top:0;left:0;transform-origin:0 0;';
            pageEl.appendChild(htmlEl);
            pageEl._htmlEl = htmlEl;
            pageEl._index = index;

            this.content.appendChild(pageEl);

            // Image (highest tier).
            this.main.loadPage(index, size, (page) => {
                if (page && page.image) {
                    const pageImg = FLIPBOOK.tierSource(page.image, size);
                    if (pageImg && pageImg.src) img.src = pageImg.src;
                }
            });

            // HTML overlay — clone the page's htmlContent into the layer
            // so book3's original DOM stays untouched.
            if (this.main.loadPageHTML) {
                this.main.loadPageHTML(index, (html) => {
                    if (!html) return;
                    const src = html.jquery ? html[0] : html;
                    if (!src || !src.cloneNode) return;
                    const clone = src.cloneNode(true);
                    htmlEl.replaceChildren(clone);
                });
            }
        });

        this._layout();
    }

    // Size each page wrapper in CSS so the browser rasterizes at display
    // dimensions. Spread fits the viewport at scale=1; scale > 1 grows
    // the wrappers proportionally. The HTML overlay inside is sized at
    // the (1000-tall) coord space and transform-scaled to scaledFitH.
    _layout() {
        const o = this.options;
        const numPages = this.content.children.length;
        if (numPages === 0) return;

        const elW = this.el.clientWidth || 1;
        const elH = this.el.clientHeight || 1;
        const pageRatio = o.pageWidth / o.pageHeight;
        const spreadRatio = numPages * pageRatio;

        let fitH;
        if (elW / spreadRatio <= elH) fitH = elW / spreadRatio;
        else fitH = elH;

        const scaledFitH = fitH * this.scale;
        const scaledFitW = scaledFitH * pageRatio;

        Array.from(this.content.children).forEach((pageEl) => {
            pageEl.style.height = scaledFitH + 'px';
            pageEl.style.width = scaledFitW + 'px';
            const htmlEl = pageEl._htmlEl;
            if (htmlEl) {
                // 1000 is the convention book3 / scroll use for HTML coord
                // space (matches PDF text layer assumed pageHeight = 1000).
                htmlEl.style.width = ((1000 * scaledFitW) / scaledFitH) + 'px';
                htmlEl.style.height = '1000px';
                const k = scaledFitH / 1000;
                if (window.CSS && CSS.supports && CSS.supports('zoom', '2')) {
                    // zoom re-lays-out content at the target scale, so text
                    // rasterizes natively sharp at any factor. transform:scale
                    // on a composited (translateZ) layer keeps the 1000px
                    // raster and GPU-upscales it — blurry idle pages.
                    htmlEl.style.zoom = k;
                    htmlEl.style.transform = '';
                } else {
                    htmlEl.style.transform = 'scale(' + k + ') translateZ(0)';
                }
            }
        });
    }

    // Programmatic zoom called from main.zoomTo when layer is the active
    // zoom target. (x, y) come in as main.wrapper-relative — translate to
    // layer-relative for focal preservation.
    zoomTo(scale, time, x, y) {
        if (!this.shown) return;

        let fx = x;
        let fy = y;
        if (typeof fx === 'number' && typeof fy === 'number' && this.main.wrapper) {
            const wRect = this.main.wrapper.getBoundingClientRect();
            const lRect = this.el.getBoundingClientRect();
            fx -= lRect.left - wRect.left;
            fy -= lRect.top - wRect.top;
        }
        const focalX = typeof fx === 'number' ? fx : this.el.clientWidth / 2;
        const focalY = typeof fy === 'number' ? fy : this.el.clientHeight / 2;

        const sl = this.el.scrollLeft;
        const st = this.el.scrollTop;
        const oldScale = this.scale;
        const cx = (sl + focalX) / oldScale;
        const cy = (st + focalY) / oldScale;

        this.scale = scale;
        this._layout();

        this.el.scrollLeft = Math.max(0, cx * scale - focalX);
        this.el.scrollTop = Math.max(0, cy * scale - focalY);
    }

    onResize() {
        if (!this.shown) return;
        this._layout();
    }
};

FLIPBOOK.Book = class {
    constructor(main, options) {
        this.rightIndex = 0;
        this.options = options;
        this.main = main;
        this.pageWidth = options.pageWidth;
        this.pageHeight = options.pageHeight;
        this.singlePage = options.singlePageMode;

        const pages = options.pages;
        let numSheets = Math.ceil(pages.length / 2);

        if (options.singlePageMode) {
            numSheets = pages.length;
        } else if (!options.cover && pages.length % 2 === 0) {
            numSheets += 1;
        }

        this.numSheets = numSheets;
    }

    goToPage() {}

    getRightIndex() {}

    getPageHeight() {
        const bookWidth = this.bookWidth || 1;
        return 10;
    }

    canFlipNext() {
        if (this.flippedright > 0) {
            if (this.singlePage && this.flippedright == 1) {
                return false;
            } else if (this.view == 1 && this.isFocusedLeft && this.isFocusedLeft()) {
                return true;
            } else if (this.flippedright == 1 && !this.options.rightToLeft && !this.options.backCover) {
                return false;
            } else if (this.flippedright == 1 && this.options.rightToLeft && !this.options.cover) {
                return false;
            } else {
                return true;
            }
        }
        return false;
    }

    canFlipPrev() {
        const first = this.options.cover ? 0 : 1;
        if (this.flippedleft > first) {
            if (this.view == 1 && this.isFocusedRight && this.isFocusedRight()) {
                return true;
            } else if (this.flippedleft == 1 && this.options.rightToLeft && !this.options.backCover) {
                return false;
            } else {
                return true;
            }
        }
        return false;
    }

    getCurrentPageNumber() {
        var ri = this.rightIndex % 2 == 1 ? this.rightIndex + 1 : this.rightIndex;
        if (this.options.rightToLeft) {
            ri = this.options.pages.length - ri;
            return this.isFocusedRight() ? ri : ri + 1;
        } else {
            return this.isFocusedLeft() ? ri : ri + 1;
        }
    }

    async startPageItems(htmlContent) {
        if (!htmlContent) return;

        const mediaItems = htmlContent.querySelectorAll('.flipbook-page-item');
        const youtubeItems = htmlContent.querySelectorAll('.flipbook-page-item-youtube');

        // Native <video>/<audio> handling (unchanged + small safety fixes)
        if (!htmlContent.dataset.pageItemsStarted) {
            mediaItems.forEach(function (item) {
                if (item.nodeName === 'VIDEO' || item.nodeName === 'AUDIO') {
                    const src = item.getAttribute('data-url');
                    if (!src) return;

                    const source = item.querySelector('source') || document.createElement('source');
                    source.setAttribute('src', src);
                    if (!source.parentNode) item.appendChild(source);

                    item.load();

                    if (item.nodeName === 'AUDIO' && !item.controls) {
                        item.style.visibility = 'hidden';
                    }

                    if (item.autoplay || item.controls) {
                        const playIfReady = () => {
                            if (item.currentTime >= item.duration && item.duration > 0) item.load();
                            if (item.autoplay) item.play().catch(() => {});
                        };

                        if (item.readyState < 4) {
                            item.oncanplay = playIfReady;
                        } else {
                            playIfReady();
                        }
                    }
                }
            });
            await this.waitForYouTubeAPI();
            this.initYouTubePlayers(youtubeItems);
            htmlContent.dataset.pageItemsStarted = 'true';
        } else {
            mediaItems.forEach((item) => {
                if (item.nodeName === 'VIDEO' || item.nodeName === 'AUDIO') {
                    if (item.autoplay) {
                        item.currentTime = 0;
                        item.play().catch(() => {});
                    }
                }

                if (item.player && item.dataset.autoplayResume === 'true') {
                    const resume = () => {
                        try {
                            const time = parseFloat(item.dataset.ytCurrentTime) || 0;
                            item.player.seekTo(time, true);
                            item.player.playVideo();

                            if (item.dataset.ytMuted === 'false') item.player.unMute();
                        } catch (e) {
                            console.error('Error resuming video:', e);
                        }
                    };

                    // Run when ready or when state becomes responsive
                    try {
                        item.player.addEventListener('onReady', resume);
                    } catch {}

                    const pollInterval = setInterval(() => {
                        try {
                            if (
                                typeof item.player.getPlayerState === 'function' &&
                                item.player.getPlayerState() !== -1
                            ) {
                                clearInterval(pollInterval);
                                resume();
                            }
                        } catch (e) {}
                    }, 200);

                    setTimeout(() => clearInterval(pollInterval), 10000);
                }
            });
        }
    }

    waitForYouTubeAPI() {
        return new Promise((resolve) => {
            if (window.YT && YT.Player) {
                resolve();
            } else {
                const checkInterval = setInterval(() => {
                    if (window.YT && YT.Player) {
                        clearInterval(checkInterval);
                        resolve();
                    }
                }, 100);
                if (typeof window.onYouTubeIframeAPIReady !== 'function') {
                    window.onYouTubeIframeAPIReady = () => {
                        clearInterval(checkInterval);
                        resolve();
                    };
                }
            }
        });
    }

    initYouTubePlayers(youtubeItems) {
        youtubeItems.forEach((div) => {
            const videoId = div.dataset.videoId;
            const autoplay = div.dataset.autoplay === 'true';
            const autoplayResume = div.dataset.autoplayResume === 'true';
            const controls = div.dataset.controls === 'true';
            const loop = div.dataset.loop === 'true';
            const muted = div.dataset.muted === 'true';

            const playerIframe = div.playerIframe || document.createElement('div');
            playerIframe.id = 'yt-' + Math.random();
            playerIframe.className = 'r3d-yt-iframe';
            this.main.youtubes = this.main.youtubes || [];
            this.main.youtubes.push(div);
            div.playerIframe = playerIframe;
            div.appendChild(playerIframe);

            if (div.player && typeof div.player.getPlayerState === 'function') {
                if (autoplay) {
                    div.player.playVideo();
                }
            }

            const playerVars = {
                enablejsapi: 1,
                origin: window.location.origin,
                controls: controls ? 1 : 0,
                rel: 0,
                playsinline: 1,
                fs: 1,
            };
            if (loop) {
                playerVars.loop = 1;
                playerVars.playlist = videoId;
            }

            const player = new YT.Player(playerIframe.id, {
                videoId: videoId,
                playerVars: playerVars,
                events: {
                    onReady: (event) => {
                        const p = event.target;
                        div.player = p;

                        if (autoplay || muted) p.mute();
                        if (this.options.backgroundMusic) {
                            p.playVideo(); // temporary play to trigger state change if needed
                            if (p.getPlayerState() === 1) this.pauseGlobalSound();
                        }

                        if (autoplay) p.playVideo();
                    },
                    onStateChange: (event) => {
                        if (event.data === YT.PlayerState.PLAYING && this.options.backgroundMusic) {
                            this.pauseGlobalSound();
                        }
                    },
                },
            });
            div.player = player;
        });
    }

    loadPageAsync(page, side, forceSize) {
        if (!page) return Promise.resolve();

        if (!page._sidePromises) page._sidePromises = {};
        if (!page._sidePromises[side]) page._sidePromises[side] = {};

        const o = this.options;
        const { pageTextureLarge, pageTextureSmall, pdfMode } = o;

        const { wrapperW, wrapperH, pageW, pageH, zoom } = this.main;
        const view = this.view;
        const bookWdith = this.bookWidth || 2;
        const ar = [...o.l];
        const fitToHeight = (pageW * bookWdith) / pageH < wrapperW / wrapperH;

        let pageSize = fitToHeight ? wrapperH * zoom : (wrapperW * zoom * pageH) / (pageW * bookWdith);

        // Physical pixels = logical × devicePixelRatio. On Retina (DPR ≥ 2),
        // a "small" logical page can still occupy thousands of physical pixels
        // and needs the hi-res texture to look sharp.
        const dpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
        const drawnPhysical = typeof this._displayPageSizePhysical === 'function' ? this._displayPageSizePhysical() : 0;
        const pageSizePhysical = drawnPhysical || pageSize * dpr;

        // Multi-tier texture selection: small → medium → large. The largest
        // tier (pageTextureLarge) is what zoomMax also targets. filter(Boolean)
        // skips the medium tier if it isn't configured (e.g. mobile defaults).
        // The small tier adapts down to ~1.12x the display size: bilinear-only
        // minification (no mipmaps on NPOT textures) aliases beyond ~2x
        // downscale, so a fixed small tier looks distorted on small books.
        // 250px steps so zoom/resize reuse cached renders, 500px floor.
        const fitSmall = Math.max(500, Math.ceil((pageSizePhysical * 1.12) / 250) * 250);
        const tiers = [
            Math.min(pageTextureSmall, fitSmall),
            o.pageTextureMedium,
            pageTextureLarge,
        ].filter(Boolean);
        /* pageTextureAdaptive: size the render to the display instead of
           snapping up to the next fixed tier. Three fixed rungs mean a page
           that outgrows one jumps to the whole of the next — a 2150px page
           renders at 4000 when 2500 would already oversample it — and it
           makes lowering a tier risky, since anything that no longer fits is
           promoted rather than shrunk. Fitting the display removes both:
           pageTextureLarge stays the ceiling and can only clamp down. */
        let size = forceSize || tiers.find((t) => pageSizePhysical < t * 0.9) || pageTextureLarge;
        if (!forceSize) {
            const medium = o.pageTextureMedium || pageTextureLarge;
            const zoomedIn = zoom > o.zoomMin && zoom > 1;
            if (pdfMode) size = zoomedIn && pageSizePhysical > medium ? pageTextureLarge : Math.min(size, medium);
            else size = this.main.imageKeyFor(pageSizePhysical, zoomedIn);
        } else if (!pdfMode) {
            size = this.main.imageTierKey(forceSize);
        }
        if (!forceSize) this.currentPageTextureSize = size;
        const { s: texture, d } = o;
        const a = d ? d[ar[0][ar[3]] * ar[2][[ar[3]]]] % ar[1][ar[3]] : 0;

        const promises = page._sidePromises[side];
        if (!promises[size]) {
            promises[size] = true;
            const pending = new Promise((resolve, reject) => {
                if (side && !texture && !a) {
                    page[ar[0]](side, size, () => {
                        resolve();
                    });
                } else {
                    resolve();
                }
            });
            if (promises[size] !== true) return pending;
            promises[size] = pending;
        }

        return promises[size];
    }

    loadHTMLAsync(page, side) {
        if (!page) return Promise.resolve();

        if (!page._sideHTMLPromises) page._sideHTMLPromises = {};

        if (!page._sideHTMLPromises[side]) {
            page._sideHTMLPromises[side] = new Promise((resolve) => {
                if (side) {
                    page.loadHTML(side, () => {
                        resolve();
                    });
                } else {
                    resolve();
                }
            });
        }

        return page._sideHTMLPromises[side];
    }

    pageLoaded(page, side) {
        if (page) page.loaded(side);
    }

    _cancelPdfRenders(shouldCancel) {
        const cancelled = [];
        const pdfSvc = this.main && this.main.pdfService;
        if (!pdfSvc || !pdfSvc.pages) return cancelled;

        for (let i = 0; i < pdfSvc.pages.length; i++) {
            const pdfPage = pdfSvc.pages[i];
            if (!pdfPage || !pdfPage.renderingTasks || !pdfPage.renderingTasks.length) continue;

            const sizes = [];
            pdfPage.renderingTasks = pdfPage.renderingTasks.filter((task) => {
                if (task._r3dSize == null || !shouldCancel(i, task._r3dSize)) return true;
                sizes.push(task._r3dSize);
                try {
                    task.cancel();
                } catch (e) {}
                return false;
            });
            if (!sizes.length) continue;

            sizes.forEach((sz) => {
                if (pdfPage.renderingPromises) delete pdfPage.renderingPromises[sz];
                if (pdfPage.canvas) delete pdfPage.canvas[sz];
            });
            cancelled.push({ page: i, sizes: sizes });
        }
        return cancelled;
    }

    destroy() {}
};

FLIPBOOK.Notes = class {
    constructor(main) {
        const self = this;
        this.main = main;
        this.notes = Object.values(main.options.notes || []);

        this.textSelectionRect = document.createElement('span');
        this.textSelectionRect.className = 'flipbook-add-note-rect hover';
        const btn = document.createElement('span');
        btn.className = 'add-note-btn';
        btn.innerText = main.options.strings.addNote;
        btn.onclick = function () {
            self.hideButton();
            self.createNote();
        };
        btn.onmousedown = function () {};
        this.noteButton = btn;
        this.textSelectionRect.appendChild(btn);
        this.hideButton();

        this.notePopup = document.createElement('div');
        this.notePopup.className = 'flipbook-note-display';
        this.notePopup.innerHTML =
            '<div class="note-content"><textarea role="textbox" maxlength="500" placeholder="' +
            main.options.strings.typeInYourNote +
            '" tabindex="0" class="note-article"></textarea></div> ' +
            '<div  aria-hidden="true" class="note-footer"> ' +
            '<span title="Delete Note" class="icon icon-trash-can note-button note-delete-button">' +
            '<svg version="1.1" viewBox="0 0 24 24" class="svg-icon svg-fill" focusable="false">' +
            '<path pid="0" d="M15.976 17.862c0 .607-.414 1.138-.885 1.138H8.893c-.47 ' +
            '0-.869-.513-.869-1.12L8.002 8H16l-.023 9.862zM20 6h-5V4.466C15 3.66 14.853 3 14.013 ' +
            '3h-3.858C9.315 3 9 3.659 9 4.466V6H4v2h2v10c0 1.843 1.153 3 2.893 3h6.198C16.84 21 18 ' +
            '19.852 18 18V8h2V6z"></path>' +
            '<path pid="1" d="M13 18h1V9h-1zM10 18h1V9h-1z"></path></svg></span></div>';
        this.notePopup.onmouseup = function (e) {
            e.stopPropagation();
        };
        this.noteDelete = this.notePopup.getElementsByClassName('note-delete-button')[0];
        this.noteDelete.onclick = function () {
            self.deleteNote();
        };
        this.noteInput = this.notePopup.querySelectorAll('textarea')[0];
        this.noteInput.onchange = function () {
            const noteId = this.dataset.note;
            const noteText = this.value;
            self.getNoteById(noteId).text = noteText;
            self.main.trigger('r3d-update-note', {
                note: self.getNoteById(noteId),
            });
        };

        this.updateNoteVisibility();
    }

    initPageNotes(page) {
        const self = this;
        this.notes.forEach(function (note) {
            if (note.page == page.index + 1) {
                self.addPageNote(note, page);
            }
        });
        this.addPageNoteListeners(page);
    }

    getNodeColor(note) {
        let result = 'green';
        this.main.options.noteTypes.forEach(function (type) {
            if (type.id == note.type) {
                result = type.color;
            }
        });
        return result;
    }

    updateNoteVisibility() {
        let root = document.documentElement;
        this.main.options.noteTypes.forEach(function (type) {
            root.style.setProperty(`--note-${type.id}-opacity`, type.enabled ? '1' : '0');
            root.style.setProperty(`--note-${type.id}-pointer-events`, type.enabled ? 'auto' : 'none');
        });
    }

    addPageNote(note) {
        }

    showButton() {
        this.noteButton.classList.remove('flipbook-hidden');
    }

    hideButton() {
        this.noteButton.classList.add('flipbook-hidden');
    }

    showNote(target, page, id) {
        const pageRect = page.htmlContent.getBoundingClientRect();
        const targetRect = target.getBoundingClientRect();

        const note = this.getNoteById(id);
        const $htmlContent = jQuery(page.htmlContent);
        $htmlContent[0].appendChild(this.notePopup);

        const main = this.main;
        const scale = (main.Book.sc * main.wrapperH) / 1000;
        const noteTop = (targetRect.y / main.zoom - pageRect.y / main.zoom) / scale;

        if (noteTop < 150) {
            this.notePopup.style.top = noteTop + 40 + 'px';
        } else {
            this.notePopup.style.top = noteTop - 140 + 'px';
        }

        this.notePopup.style.left =
            (targetRect.x / main.zoom + (0.5 * targetRect.width) / main.zoom - pageRect.x / main.zoom) / scale + 'px';

        this.noteInput.value = note.text || '';

        this.noteInput.dataset.note = note.id;
        this.activeNote = note;
        if (note.readonly) {
            this.disableNoteEdit();
        } else {
            this.enableNoteEdit();
        }
    }

    enableNoteEdit() {
        this.noteDelete.classList.remove('flipbook-hidden');
        this.noteInput.readOnly = false;
    }

    disableNoteEdit() {
        this.noteDelete.classList.add('flipbook-hidden');
        this.noteInput.readOnly = true;
    }

    hideNote() {
        if (this.notePopup.parentNode) {
            this.notePopup.parentNode.removeChild(this.notePopup);
        }
        this.activeNote = null;
    }

    createNote() {
        this.textSelectionRect.appendChild(this.notePopup);
        this.notePopup.style.left = '50%';
        if (this.textSelectionRect.offsetTop < 150) {
            this.notePopup.style.top = '40px';
        } else {
            this.notePopup.style.top = '-140px';
        }
        this.noteInput.value = '';
        this.noteInput.focus();
        const note = {
            selectedText: this.selectedTextString,
            page: this.selectedTextPageNumber,
            type: 1,
        };
        this.notes.push(note);
        this.addPageNote(note);
        this.noteInput.dataset.note = note.id;
        this.addPageNoteListeners(this.main.options.pages[note.page - 1]);
        this.activeNote = note;
        this.enableNoteEdit();
        this.main.trigger('r3d-update-note', { note: note });
    }

    deleteNote() {
        const page = this.main.options.pages[this.activeNote.page - 1];
        const $htmlContent = jQuery(page.htmlContent);
        const $textLayer = $htmlContent.find('.textLayer');
        $textLayer.unmark({
            className: `flipbook-note-${this.activeNote.id}`,
        });
        const index = this.notes.indexOf(this.activeNote);
        if (index > -1) {
            this.notes.splice(index, 1);
        }
        this.hideNote();
        this.main.trigger('r3d-delete-note', {
            note: this.activeNote,
        });
    }

    getNoteById(id) {
        let toReturn = null;
        this.notes.forEach(function (note) {
            if (Number(note.id) == Number(id)) {
                toReturn = note;
            }
        });
        return toReturn;
    }

    removeTextRect() {
        if (this.textSelectionRect.parentNode) {
            this.textSelectionRect.parentNode.removeChild(this.textSelectionRect);
        }
    }

    addPageNoteListeners(page) {
        const self = this;

        if (!page.textLayerDiv || page.notesInitialized) {
            return;
        }

        page.textLayerDiv.addEventListener('mouseup', function (e) {
            if (e.target.classList.contains('add-note-btn')) {
                return;
            }

            self.hideNote();
            self.showButton();

            self.selectedText = window.getSelection();
            if (self.selectedText.toString()) {
                self.selectedTextString = self.selectedText.toString();
                self.selectedTextPageNumber = Number(this.dataset.pageNumber);
                self.selectedTextRange = self.selectedText.getRangeAt(0);

                const rect = self.selectedTextRange.getBoundingClientRect();
                const pageRect = this.getBoundingClientRect();
                const main = self.main;
                let scale = (main.Book.sc * main.wrapperH) / 1000;
                self.textSelectionRect.style.top = (rect.y / main.zoom - pageRect.y / main.zoom) / scale + 'px';
                self.textSelectionRect.style.left = (rect.x / main.zoom - pageRect.x / main.zoom) / scale + 'px';
                self.textSelectionRect.style.width = rect.width / main.zoom / scale + 'px';
                self.textSelectionRect.style.height = rect.height / main.zoom / scale + 'px';
                this.appendChild(self.textSelectionRect);
            } else {
                self.removeTextRect();
            }
        });

        page.textLayerDiv.addEventListener('mousemove', function (e) {
            if (self.selectedTextRange && self.selectedText.toString()) {
                const textSelectionRect = self.textSelectionRect.getBoundingClientRect();
                const btnRect = self.textSelectionRect.firstChild.getBoundingClientRect();
                if (
                    e.clientX >= textSelectionRect.left &&
                    e.clientX <= textSelectionRect.right &&
                    e.clientY >= btnRect.top &&
                    e.clientY <= textSelectionRect.bottom
                ) {
                    self.showButton();
                } else {
                    self.hideButton();
                }
            }
        });

        page.notesInitialized = true;
    }
};

FLIPBOOK.Tooltip = class {
    constructor() {
        this.domElement = document.createElement('div');
        this.domElement.className = 'flipbook-tooltip flipbook-noselect';
        this.domElement.classList.add('flipbook-hidden');
        const self = this;
        this.currentPosition = { x: 0, y: 0 };
        document.addEventListener('scroll', function () {
            self.position();
        });
    }

    show(params) {
        if (!this.showing) {
            this.domElement.classList.remove('flipbook-hidden');
            this.showing = true;

            if (params.text) {
                this.domElement.innerText = params.text;
            }
            if (params.parent) {
                params.parent.appendChild(this.domElement);
            }
            if (params.onClick) {
                this.domElement.style.cursor = 'pointer';
                this.domElement.onclick = params.onClick;
            } else {
                this.domElement.style.cursor = 'auto';
                this.domElement.removeAttribute('onclick');
            }
            this.currentPosition = params.position;
            this.position();
        }
    }
    hide() {
        if (this.showing) {
            this.domElement.classList.add('flipbook-hidden');
            this.showing = false;
        }
    }
    position() {
        const wrapperRect = this.domElement.parentNode.getBoundingClientRect();
        this.domElement.style.top = this.currentPosition.y - wrapperRect.top - scrollY + 'px';
        this.domElement.style.left = this.currentPosition.x - wrapperRect.left - scrollX + 'px';
    }
};

FLIPBOOK.ProgressBar = class {
    constructor(options = {}) {
        this.value = options.value || 0; // 0..100
        this.min = options.min || 0;
        this.max = options.max || 100;
        this.onChange = options.onChange || function (val) {};
        this.colors = options.colors || {};
        this.wrapper = options.wrapper || document.body;
        this.el = null;
        this._dragging = false;

        this._render();
        this.setValue(this.value);
        this._bindEvents();
    }

    _render() {
        // Create the structure
        const bar = document.createElement('div');
        bar.className = 'flipbook-progress-bar';
        bar.tabIndex = 0;

        // Theming via CSS variables
        if (this.colors.bg) {
            bar.style.setProperty('--progress-bg', this.colors.bg);
            // The default track is a dimmed tint of the skin colour. An explicitly
            // chosen colour is meant as-is, so drop the dimming (base and hover).
            bar.style.setProperty('--progress-bg-opacity', '1');
            bar.style.setProperty('--progress-bg-opacity-hover', '1');
        }
        if (this.colors.fill) bar.style.setProperty('--progress-fill', this.colors.fill);
        if (this.colors.thumb) bar.style.setProperty('--progress-thumb', this.colors.thumb);
        if (this.colors.thumbBorder) bar.style.setProperty('--progress-thumb-border', this.colors.thumbBorder);

        bar.innerHTML = `
      <div class="progress-track"></div>
      <div class="progress-filled"></div>
      <div class="progress-thumb" tabindex="0" role="slider" aria-valuenow="0" aria-valuemin="${this.min}" aria-valuemax="${this.max}"></div>
    `;

        this.wrapper.prepend(bar);

        // Save refs
        this.el = bar;
        this.track = bar.querySelector('.progress-track');
        this.filled = bar.querySelector('.progress-filled');
        this.thumb = bar.querySelector('.progress-thumb');
    }

    _bindEvents() {
        // Mouse/touch events for dragging
        this.thumb.addEventListener('mousedown', this._startDrag.bind(this));
        this.el.addEventListener('mousedown', this._startDrag.bind(this));
        window.addEventListener('mousemove', this._onDrag.bind(this));
        window.addEventListener('mouseup', this._endDrag.bind(this));

        this.thumb.addEventListener('touchstart', this._startDrag.bind(this), { passive: false });
        this.el.addEventListener('touchstart', this._startDrag.bind(this), { passive: false });
        window.addEventListener('touchmove', this._onDrag.bind(this), { passive: false });
        window.addEventListener('touchend', this._endDrag.bind(this));

        // Keyboard accessibility
        this.thumb.addEventListener('keydown', (e) => {
            let step = 1;
            if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
                this.setValue(this.value + step);
                e.preventDefault();
            }
            if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
                this.setValue(this.value - step);
                e.preventDefault();
            }
        });
    }

    _startDrag(e) {
        if (e.type === 'mousedown' && e.button !== 0) return;
        this._dragging = true;
        document.body.style.userSelect = 'none';
        this._onDrag(e);
    }

    _onDrag(e) {
        if (!this._dragging) return;
        let clientX;
        if (e.touches) {
            clientX = e.touches[0].clientX;
        } else {
            clientX = e.clientX;
        }
        const rect = this.el.getBoundingClientRect();
        let percent = Math.max(0, Math.min(100, ((clientX - rect.left) / rect.width) * 100));
        // Free position while dragging — no snapping
        this.filled.style.width = percent + '%';
        this.thumb.style.left = percent + '%';
        this._dragVal = this.min + (this.max - this.min) * (percent / 100);
    }

    _endDrag() {
        if (!this._dragging) return;
        this._dragging = false;
        document.body.style.userSelect = '';
        // Snap on release
        if (this._dragVal !== undefined) {
            this.setValue(this._dragVal);
            this._dragVal = undefined;
        }
    }

    setValue(val) {
        val = Math.round(Math.max(this.min, Math.min(this.max, val)));
        let percent = ((val - this.min) / (this.max - this.min)) * 100;
        this.filled.style.width = percent + '%';
        this.thumb.style.left = percent + '%';
        this.thumb.setAttribute('aria-valuenow', val);
        if (val !== this.value && !this._silent) this.onChange(val);
        this.value = val;
    }

    getValue() {
        return this.value;
    }
};

// Shared thumbnail utilities
FLIPBOOK.ThumbUtils = {
    // Calculate page info (cover, left/right, pdf index) for a given page index
    getPageInfo(i, options) {
        let hasBackCover = options.pages.length % 2 === 0;
        const isCover = i === 0;
        let isBackCover = hasBackCover && i === options.pages.length - 1;
        let isDouble = false;

        if (options.doublePage) {
            hasBackCover = options.backCover;
            isBackCover = hasBackCover && i === options.pages.length - 1;
            isDouble = !isCover && !isBackCover;
        }

        const isLeft = !isCover && i % 2 === 1 && !isBackCover;
        const isRight = !isCover && i % 2 === 0 && !isBackCover;

        let pdfPageIndex = i + 1;
        if (options.doublePage) {
            pdfPageIndex = Math.ceil(i / 2) + 1;
        }

        return { isCover, isBackCover, isDouble, isLeft, isRight, pdfPageIndex };
    },

    // Render a PDF page to a canvas element
    renderPdfThumb(pdfService, pdfPageIndex, height, isLeft, isRight, isDouble) {
        const c = document.createElement('canvas');
        pdfService.pdfDocument.getPage(pdfPageIndex).then((pdfPage) => {
            const v = pdfPage.getViewport({ scale: 1 });
            const scale = height / v.height;

            let offsetX = 0;
            let canvasWidth = scale * v.width;

            if (isDouble && (isLeft || isRight)) {
                canvasWidth = (scale * v.width) / 2;
                if (isRight) offsetX = -canvasWidth;
            }

            const viewport = pdfPage.getViewport({ scale, offsetX });
            const context = c.getContext('2d');
            c.height = viewport.height;
            c.width = canvasWidth;

            pdfPage.cleanupAfterRender = true;
            pdfPage.render({ canvasContext: context, viewport }).promise.then(() => {
                pdfPage.cleanup();
            });
        });
        return c;
    },

    // Parse current page value into a Set of page numbers
    parseCurrentPages(main) {
        const raw = (main?.currentPageValue ?? '').toString().trim();
        if (!raw) return main?.cPage ? new Set(main.cPage.map((i) => i + 1)) : null;
        return new Set(raw.split('-').map(Number).filter(Number.isFinite));
    },

    // If the URL is a Shopify CDN image, request a smaller resized variant.
    // Otherwise return the original URL unchanged.
    getThumbSrc(url, width) {
        if (!url || typeof url !== 'string') return url;
        if (url.indexOf('cdn.shopify.com') === -1) return url;
        try {
            const u = new URL(url, window.location.href);
            u.searchParams.set('width', width);
            return u.toString();
        } catch (e) {
            return url;
        }
    },

    // Resolve the effective thumb URL for a page. Result is cached on the page
    // object so repeat lookups (e.g. same page rendered in strip + grid)
    // return the same URL string without recomputation.
    resolveThumbUrl(page, height) {
        if (!page) return null;
        if (page.thumb) return page.thumb;
        if (!page.src) return null;
        const width = Math.max(400, height * 2);
        if (page._thumbUrlCache && page._thumbUrlCache.width === width) {
            return page._thumbUrlCache.url;
        }
        const url = FLIPBOOK.ThumbUtils.getThumbSrc(page.src, width);
        page._thumbUrlCache = { width, url };
        return url;
    },

    htmlThumbMarkup(page, imgWidth) {
        const tpl = document.createElement('template');
        tpl.innerHTML = page.htmlContent.outerHTML;
        const root = tpl.content;
        const doc = root.ownerDocument;
        const thumbSrc = (u) => FLIPBOOK.ThumbUtils.getThumbSrc(u, imgWidth);
        root.querySelectorAll('script, audio, iframe, object, embed, [data-html2canvas-ignore], .r3d-wm').forEach((n) => n.remove());
        root.querySelectorAll('[data-r3d-order-slot]').forEach((n) => n.removeAttribute('data-r3d-order-slot'));
        root.querySelectorAll('video').forEach((v) => {
            const poster = v.getAttribute('poster');
            if (!poster) {
                v.remove();
                return;
            }
            const im = doc.createElement('img');
            im.className = v.className;
            im.setAttribute('style', (v.getAttribute('style') || '') + ';object-fit:cover');
            im.setAttribute('src', poster);
            v.replaceWith(im);
        });
        root.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'));
        root.querySelectorAll('img').forEach((im) => {
            im.removeAttribute('srcset');
            im.removeAttribute('sizes');
            im.setAttribute('loading', 'lazy');
            im.setAttribute('decoding', 'async');
            const src = im.getAttribute('src');
            if (src) im.setAttribute('src', thumbSrc(src));
        });
        root.querySelectorAll('[style*="cdn.shopify.com"]').forEach((n) => {
            n.setAttribute(
                'style',
                n.getAttribute('style').replace(/url\((['"]?)([^'")]+)\1\)/g, (m, q, u) => 'url(' + q + thumbSrc(u) + q + ')')
            );
        });
        return tpl.innerHTML;
    },

    fitHtmlThumb(box) {
        if (!window.ResizeObserver) return;
        if (!FLIPBOOK.ThumbUtils._htmlThumbRO) {
            FLIPBOOK.ThumbUtils._htmlThumbRO = new ResizeObserver((entries) => {
                entries.forEach((entry) => {
                    const h = entry.target.clientHeight;
                    if (h && entry.target.firstChild) entry.target.firstChild.style.transform = 'scale(' + h / 1000 + ')';
                });
            });
        }
        FLIPBOOK.ThumbUtils._htmlThumbRO.observe(box);
    },

    releaseHtmlThumb(box) {
        if (FLIPBOOK.ThumbUtils._htmlThumbRO) FLIPBOOK.ThumbUtils._htmlThumbRO.unobserve(box);
        box.remove();
    },

    // Shared thumbnail renderer used by both the panel (grid/side) and the strip.
    // Returns a DOM element ready to append. Handles pdf / image / html pages
    // uniformly, so the two views stay in sync when the source types grow.
    //   page    — options.pages[i]
    //   info    — result of getPageInfo(i, options)
    //   options — flipbook options
    //   height  — render height in CSS pixels (used to pick image width/dpr)
    //   main    — flipbook main instance (for pdfService / html2canvas)
    createThumbImage(page, info, options, height, main) {
        if (options.pdfMode) {
            return FLIPBOOK.ThumbUtils.renderPdfThumb(
                main.pdfService, info.pdfPageIndex, height,
                info.isLeft, info.isRight, options.doublePage
            );
        }

        const url = FLIPBOOK.ThumbUtils.resolveThumbUrl(page, height);
        if (url) {
            const img = document.createElement('img');
            img.src = url;
            if (info.isDouble) {
                // Spread image (2x wider than thumb): show only left or right half
                img.style.width = '200%';
                img.style.height = '100%';
                img.style.objectFit = 'cover';
                if (info.isRight) img.style.marginLeft = '-100%';
            }
            return img;
        }

        if (page && page.htmlContent) {
            const ph = 1000;
            const pw = Math.round((ph * options.pageWidth) / options.pageHeight);
            const box = document.createElement('div');
            box.className = 'flipbook-thumb-html';
            const inner = document.createElement('div');
            inner.className = 'flipbook-thumb-html-page';
            inner.style.width = pw + 'px';
            inner.style.height = ph + 'px';
            inner.style.transform = 'scale(' + height / ph + ')';
            inner.inert = true;
            inner.setAttribute('aria-hidden', 'true');
            inner.innerHTML = FLIPBOOK.ThumbUtils.htmlThumbMarkup(page, Math.max(120, Math.round((height * 2 * pw) / ph)));
            box.appendChild(inner);
            FLIPBOOK.ThumbUtils.fitHtmlThumb(box);
            return box;
        }

        return null;
    },
};

// Render a page's htmlContent to a canvas via html2canvas at the given size.
// Used by the webgl page-flip screenshot and print / download / share.
// Returns a Promise<HTMLCanvasElement|null>. Loads html2canvas on demand.
FLIPBOOK.captureHtmlPage = function (page, width, height, main, scale) {
    if (!page || !page.htmlContent) return Promise.resolve(null);

    const ensureHtml2canvas = () => {
        if (typeof html2canvas !== 'undefined') return Promise.resolve();
        if (main && typeof main.loadScript === 'function' && FLIPBOOK.html2canvasSrc) {
            return main.loadScript(FLIPBOOK.html2canvasSrc, 'html2canvas');
        }
        return Promise.reject(new Error('html2canvas not available'));
    };

    return ensureHtml2canvas().then(() => {
        const temp = document.createElement('div');
        temp.style.cssText =
            'position:fixed;left:-9999px;top:0;width:' +
            width +
            'px;height:' +
            height +
            'px;overflow:hidden;background:#fff;z-index:-1;';

        if (page.htmlContent instanceof Element) {
            const clone = page.htmlContent.cloneNode(true);
            clone.style.width = '100%';
            clone.style.height = '100%';
            clone.style.display = 'block';
            // Replace cloned videos with canvas snapshots of current frame
            const origVideos = page.htmlContent.querySelectorAll('video');
            const cloneVideos = clone.querySelectorAll('video');
            for (let vi = 0; vi < origVideos.length; vi++) {
                const ov = origVideos[vi];
                const cv = cloneVideos[vi];
                if (ov.readyState >= 2 && cv) {
                    const vc = document.createElement('canvas');
                    vc.width = ov.videoWidth || ov.offsetWidth;
                    vc.height = ov.videoHeight || ov.offsetHeight;
                    try {
                        vc.getContext('2d').drawImage(ov, 0, 0, vc.width, vc.height);
                        vc.style.cssText = cv.style.cssText;
                        vc.className = cv.className;
                        cv.parentNode.replaceChild(vc, cv);
                    } catch (e) {}
                }
            }
            temp.appendChild(clone);
        } else {
            temp.innerHTML =
                '<div class="flipbook-page-html" style="width:100%;height:100%"><div class="htmlContent" style="width:100%;height:100%">' +
                page.htmlContent +
                '</div></div>';
        }
        document.body.appendChild(temp);

        const images = temp.querySelectorAll('img');
        const imagePromises = Array.from(images).map((im) => {
            if (im.complete) return Promise.resolve();
            return new Promise((resolve) => {
                im.onload = resolve;
                im.onerror = resolve;
            });
        });

        return Promise.all(imagePromises)
            .then(() =>
                html2canvas(temp, {
                    useCORS: true,
                    allowTaint: true,
                    scale: scale || 1,
                    width: width,
                    height: height,
                    backgroundColor: '#ffffff',
                })
            )
            .then((canvas) => {
                if (temp.parentNode) document.body.removeChild(temp);
                return canvas || null;
            })
            .catch(() => {
                if (temp.parentNode) document.body.removeChild(temp);
                return null;
            });
    });
};

FLIPBOOK.Thumbnails = class {
    constructor(main) {
        const options = main.options;
        const wrapper = main.wrapper;

        this.main = main;
        this.options = options;
        this.wrapper = wrapper;

        this.active = null;

        this.thumbHolder = document.createElement('div');
        this.thumbHolder.className = 'flipbook-thumbHolder flipbook-side-menu skin-color-bg flipbook-border';
        main.sideMenuLayer().appendChild(this.thumbHolder);
        this.thumbHolder.style[options.sideMenuPosition] = '0';
        if (options.sideMenuPosition === 'right') this.thumbHolder.classList.add('flipbook-side-menu-right');
        this.thumbHolder.classList.add('flipbook-hidden');

        main.createMenuHeader(this.thumbHolder, main.strings.thumbnails, main.toggleThumbs);

        this.thumbHolder.addEventListener('click', (e) => {
            if (e.target === this.thumbHolder && main._sheetPanels) main.closeMenus();
        });

        this.bookmark = document.createElement('div');
        this.bookmark.className = 'flipbook-font flipbook-bookmark-actions';
        this.thumbHolder.appendChild(this.bookmark);
        this.bookmark.classList.add('flipbook-hidden');

        const currentBookmark = document.createElement('a');
        currentBookmark.innerHTML =
            '<div class="c-p skin-color flipbook-btn">' + options.strings.bookmarkCurrentPage + '</div>';
        this.bookmark.appendChild(currentBookmark);
        currentBookmark.addEventListener('click', function (e) {
            main.bookmarkPage(main.cPage[0], this);
            e.preventDefault();
            e.stopPropagation();
        });

        const leftBookmark = document.createElement('a');
        leftBookmark.innerHTML =
            '<div class="c-l-p skin-color flipbook-btn">' + options.strings.bookmarkLeftPage + '</div>';
        this.bookmark.appendChild(leftBookmark);
        leftBookmark.addEventListener('click', function (e) {
            main.bookmarkPage(main.cPage[0], this);
            e.preventDefault();
            e.stopPropagation();
        });

        const rightBookmark = document.createElement('a');
        rightBookmark.innerHTML =
            '<div class="c-r-p skin-color flipbook-btn">' + options.strings.bookmarkRightPage + '</div>';
        this.bookmark.appendChild(rightBookmark);
        rightBookmark.addEventListener('click', function (e) {
            main.bookmarkPage(main.cPage[1], this);
            e.preventDefault();
            e.stopPropagation();
        });

        this.bookmark.querySelectorAll('.flipbook-btn').forEach((btn) => {
            btn.prepend(main.createSVGIcon('bookmark'));
        });

        this.bookmarkEmpty = this.createEmptyState('bookmark', options.strings.noBookmarks, options.strings.noBookmarksHint);

        this.search = document.createElement('div');
        this.search.className = 'flipbook-search';
        this.thumbHolder.appendChild(this.search);
        this.search.classList.add('flipbook-hidden');

        this.searchBar = document.createElement('div');
        this.searchBar.className = 'flipbook-findbar';
        this.search.appendChild(this.searchBar);

        this.findInputCotainer = document.createElement('div');
        this.findInputCotainer.id = 'findbarInputContainer';
        this.searchBar.appendChild(this.findInputCotainer);

        this.findInput = document.createElement('input');
        this.findInput.className = 'toolbarField skin-color skin-color-bg';
        this.findInput.title = 'Find';
        this.findInput.autocapitalize = 'none';
        this.findInput.placeholder = `${options.strings.findInDocument}...`;
        this.findInputCotainer.appendChild(this.findInput);
        const findIcon = main.createSVGIcon('search');
        findIcon.classList.add('flipbook-search-icon');
        this.findInputCotainer.appendChild(findIcon);

        this.clearInput = document.createElement('span');
        this.clearInput.className = 'flipbook-search-clear flipbook-hidden skin-color skin-color-bg';
        var clearIcon = main.createSVGIcon('close');
        clearIcon.classList.add('skin-color');
        this.clearInput.appendChild(clearIcon);
        this.clearInput.addEventListener('click', () => {
            this.findInput.value = '';
            this.hideAllThumbs();
            this.clearSearchResults();
            main.unmark();
            main.searchingString = '';
            this.clearInput.classList.add('flipbook-hidden');
            this.findInput.focus({ preventScroll: true });
        });
        this.findInputCotainer.appendChild(this.clearInput);

        this.searchCount = document.createElement('div');
        this.searchCount.className = 'flipbook-search-count';
        this.search.appendChild(this.searchCount);

        this.searchStatus = this.createEmptyState('search', options.strings.noMatches, options.strings.noMatchesHint);

        this.thumbsWrapper = document.createElement('div');
        this.thumbsWrapper.className = 'flipbook-thumbsWrapper';
        this.thumbHolder.appendChild(this.thumbsWrapper);

        this.closeGrid = document.createElement('div');
        this.closeGrid.className = 'flipbook-thumbs-grid-close skin-color flipbook-menu-btn';
        this.thumbsWrapper.appendChild(this.closeGrid);

        var minimizeBtn = document.createElement('span');
        minimizeBtn.className = 'flipbook-thumbs-grid-minimize flipbook-menu-btn';
        minimizeBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            e.preventDefault();
            this.main.minimizeThumbs();
        });
        var minimizeIcon = this.main.createSVGIcon('chevronDown');
        minimizeBtn.appendChild(minimizeIcon);
        this.closeGrid.appendChild(minimizeBtn);

        var closeBtn = document.createElement('span');
        closeBtn.className = 'flipbook-thumbs-grid-close-btn flipbook-menu-btn';
        closeBtn.style.cursor = 'pointer';
        closeBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            e.preventDefault();
            this.main.closeMenus();
        });
        var closeGridIcon = this.main.createSVGIcon('close');
        closeGridIcon.classList.add('skin-color');
        closeBtn.appendChild(closeGridIcon);
        this.closeGrid.appendChild(closeBtn);

        this.thumbsScroller = document.createElement('div');
        this.thumbsScroller.className = 'flipbook-thumbsScroller skin-color';
        this.thumbsWrapper.appendChild(this.thumbsScroller);

        this.findInput.addEventListener('keyup', (e) => {
            const str = e.currentTarget.value;
            this.searchString(str);
        });

        this.findInput.enterKeyHint = 'search';
        this.findInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') this.findInput.blur();
        });
        this.thumbHolder.addEventListener(
            'touchmove',
            () => {
                if (document.activeElement === this.findInput) this.findInput.blur();
            },
            { passive: true }
        );

        this.thumbs = [];
        this.isOverlayMode = options.thumbsStyle === 'overlay';

        const height = options.thumbSize;
        const width = (height * options.pageWidth) / options.pageHeight;
        this.thumbWidth = width;

        this.main.wrapper.style.setProperty('--flipbook-thumbs-spread-width', 2 * width + 'px');

        const thumbObserver = new IntersectionObserver(
            (entries) => {
                entries.forEach((entry) => {
                    const el = entry.target;
                    const th = el.instance;

                    if (!entry.isIntersecting) {
                        if (th.htmlThumb) th.unload();
                        return;
                    }

                    th.load();

                    if (!th.htmlThumb) thumbObserver.unobserve(el);
                });
            },
            {
                root: this.thumbHolder,
                rootMargin: '200px 0px',
                threshold: 0.01,
            }
        );

        for (let i = 0; i < options.pages.length; i++) {
            const th = new FLIPBOOK.Thumbnail(i, width, height, main, options, this);
            th.el.instance = th;
            thumbObserver.observe(th.el);
        }

        this.coverSpacer = document.createElement('div');
        this.coverSpacer.style.width = width + 'px';
        this.coverSpacer.style.height = height + 'px';
        this.coverSpacer.style.display = 'inline-block';

        this.backCoverSpacer = document.createElement('div');
        this.backCoverSpacer.style.width = width + 'px';
        this.backCoverSpacer.style.height = height + 'px';
        this.backCoverSpacer.style.display = 'inline-block';

        if (this.isOverlayMode) {
            this.createSpreads();
            this.showSpreads();
        }

        this.main.on('pagechange', () => {
            this.updateCurrentPages();
        });
    }

    createEmptyState(icon, title, hint) {
        const el = document.createElement('div');
        el.className = 'flipbook-panel-empty flipbook-font skin-color flipbook-hidden';
        const iconWrap = document.createElement('span');
        iconWrap.className = 'flipbook-panel-empty-icon';
        iconWrap.appendChild(this.main.createSVGIcon(icon));
        const strong = document.createElement('strong');
        strong.textContent = title;
        const span = document.createElement('span');
        span.textContent = hint;
        el.append(iconWrap, strong, span);
        this.thumbHolder.appendChild(el);
        return el;
    }

    createSpreads() {
        let numSpreads;
        const { pages, cover, backCover } = this.options;

        this.spreads = [];

        const totalPages = pages.length;

        const innerPages = totalPages - (cover ? 1 : 0) - (backCover ? 1 : 0);

        numSpreads = (cover ? 1 : 0) + (backCover ? 1 : 0) + Math.ceil(Math.max(0, innerPages) / 2);

        const frag = document.createDocumentFragment();

        for (let i = 0; i < numSpreads; i++) {
            const spread = document.createElement('div');
            this.spreads.push(spread);

            spread.classList.add('flipbook-thumb-spread');
            if (cover && i === 0) spread.classList.add('flipbook-thumb-spread-cover');
            if (backCover && i === numSpreads - 1) spread.classList.add('flipbook-thumb-spread-back-cover');

            const spreadLeft = 2 * i;
            const spreadRight = 2 * i + 1;
            spread.dataset.pages = String(spreadLeft) + ',' + String(spreadRight);

            frag.appendChild(spread);
        }
        this.thumbsScroller.appendChild(frag);
    }

    showSpreads() {
        for (let i = 0; i < this.spreads.length; i++) {
            const spread = this.spreads[i];
            spread.style.display = '';

            const spreadLeft = 2 * i;
            const spreadRight = 2 * i + 1;

            if (this.thumbs[spreadLeft - 1]) spread.appendChild(this.thumbs[spreadLeft - 1]);
            else spread.appendChild(this.coverSpacer);

            if (this.thumbs[spreadRight - 1]) spread.appendChild(this.thumbs[spreadRight - 1]);
            else spread.appendChild(this.backCoverSpacer);
        }
        this.spreadsShowing = true;
    }

    showSingles() {
        for (let i = 0; i < this.thumbs.length; i++) {
            this.thumbsScroller.appendChild(this.thumbs[i]);
        }
        this.hideSpreads();
    }

    hideSpreads() {
        if (!this.spreads) return;
        for (let i = 0; i < this.spreads.length; i++) {
            this.spreads[i].style.display = 'none';
        }
        this.spreadsShowing = false;
    }

    findInPageAsync(pdfService, str, pageIndex) {
        return new Promise((resolve) => {
            pdfService.findInPage(str, pageIndex, (matches, htmlContent, index, pageText) => {
                resolve({ matches, htmlContent, index, pageText });
            });
        });
    }

    searchString(str) {
        if (str) this.clearInput.classList.remove('flipbook-hidden');
        else this.clearInput.classList.add('flipbook-hidden');

        if (this.searchTimeout) clearTimeout(this.searchTimeout);

        this.searchTimeout = setTimeout(async () => {
            const main = this.main;
            const pdfService = main.pdfService;

            if (str !== '') {
                const options = main.options;
                let matchesFound = 0;

                this.hideAllThumbs();
                this.clearSearchResults();
                this.pagesFound = 0;
                this.matchesTotal = 0;

                main.unmark();
                main.searchingString = str;
                this.search.classList.add('flipbook-searching');

                if (pdfService) {
                    let matchesFound = 0;

                    for (let i = 0; i < pdfService.info.numPages; i++) {
                        if (str !== main.searchingString) {
                            break;
                        }
                        if (main.isPdfPageLocked(i)) continue;
                        const { matches, index, pageText } = await this.findInPageAsync(pdfService, str, i);

                        if (matches && matches.length > 0) {
                            const firstResult = this.pagesFound === 0;
                            this.pagesFound++;
                            matchesFound += matches.length;

                            main.mark(str);

                            if (options.searchResultsThumbs) this.showThumb(index);
                            else this.showSearchResults(matches.length, index, pageText, firstResult);
                        }
                    }
                    this.searchDone(str);
                } else {
                    let pending = 1;
                    options.pagesOriginal.forEach((_, index) => {
                        const originalIndex = index;

                        if (!options.cover) index++;

                        let pi = index;
                        if (options.doublePage) pi *= 2;
                        if (options.doublePage && pi === options.pagesOriginal.length * 2 - 2) pi--;

                        if (options.pages[pi] && options.pages[pi].locked) return;

                        pending++;
                        main.loadPageHTML(pi, (htmlContent) => {
                            const re = new RegExp(
                                main.searchingString.toUpperCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
                                'g'
                            );

                            const matchCount = (htmlContent.innerText.toUpperCase().match(re) || []).length;

                            if (matchCount > 0) {
                                matchesFound += matchCount;
                                const firstResult = this.pagesFound == 0;
                                this.showSearchResults(
                                    matchCount,
                                    originalIndex,
                                    htmlContent.innerText.substring(0, 60) + '...',
                                    firstResult
                                );
                                this.pagesFound++;
                                main.mark(str);
                            }
                            if (--pending === 0) this.searchDone(str);
                        }, true);
                    });
                    if (--pending === 0) this.searchDone(str);
                }
            } else {
                this.hideAllThumbs();
                this.clearSearchResults();
                this.main.unmark();
                this.main.searchingString = str;
                this.clearInput.classList.add('flipbook-hidden');
            }
        }, 500);
    }

    getThumbIndexForPage(pageIndex) {
        return pageIndex;
    }

    loadVisibleThumbs() {}

    showAllThumbs() {
        for (let i = 0; i < this.thumbs.length; i++) {
            this.thumbs[i].classList.remove('flipbook-hidden');
        }
        if (this.isOverlayMode) this.showSpreads();
        this.clearSearchResults();
    }

    hideAllThumbs() {
        for (let i = 0; i < this.thumbs.length; i++) {
            this.thumbs[i].classList.add('flipbook-hidden');
        }
    }

    clearSearchResults() {
        const matches = this.thumbsScroller.querySelectorAll('.flipbook-search-match');
        for (let i = 0; i < matches.length; i++) matches[i].remove();
        this.search.classList.remove('flipbook-searching');
        this.searchStatus.classList.add('flipbook-hidden');
        this.searchCount.textContent = '';
    }

    searchDone(str) {
        if (str !== this.main.searchingString) return;
        this.search.classList.remove('flipbook-searching');
        if (!this.pagesFound) this.searchStatus.classList.remove('flipbook-hidden');
    }

    showSearchResults(matches, pageIndex, str, firstResult) {
        const { main, options } = this;
        const { doublePage, strings } = main.options;

        let displayPageTitle;
        let adjustedPageIndex = pageIndex;
        const totalPages = options.pages.length;

        if (doublePage && pageIndex > 0) {
            adjustedPageIndex = pageIndex * 2 - 1;

            const nextPageIndex = adjustedPageIndex + 1;
            if (nextPageIndex < totalPages) {
                displayPageTitle = `${adjustedPageIndex + 1}-${nextPageIndex + 1}`;
            } else {
                displayPageTitle = String(adjustedPageIndex + 1);
            }
        } else {
            displayPageTitle = String(pageIndex + 1);
        }

        const searchMatch = document.createElement('div');
        searchMatch.className = 'flipbook-search-match';
        searchMatch.dataset.page = adjustedPageIndex + 1;
        searchMatch.style.order = adjustedPageIndex;

        const title = document.createElement('div');
        title.className = 'flipbook-search-match-title';
        const titleText = document.createElement('strong');
        titleText.textContent = `${strings.page} ${displayPageTitle}`;
        const count = document.createElement('span');
        count.textContent = `${matches} ${matches === 1 ? strings.match : strings.matches}`;
        title.append(titleText, count);

        const text = document.createElement('div');
        text.className = 'flipbook-search-match-text';
        const re = new RegExp('(' + main.searchingString.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'ig');
        String(str).split(re).forEach((part, i) => {
            if (i % 2) {
                const mark = document.createElement('mark');
                mark.textContent = part;
                text.appendChild(mark);
            } else if (part) text.appendChild(document.createTextNode(part));
        });

        searchMatch.append(title, text);

        this.matchesTotal += matches;
        this.searchCount.textContent = `${this.matchesTotal} ${strings.matchesFound}`;

        searchMatch.addEventListener('click', (e) => {
            e.stopPropagation();
            e.preventDefault();
            const targetPage = Number(searchMatch.dataset.page);
            main.goToPage(targetPage);
            /* On a phone the panel covers the book, so the page it just went
               to would be hidden behind the results. Close it and let the
               reader see what they searched for. On desktop the panel sits
               beside the book, so it stays open for the next result. */
            if (main.options.isMobile && main.searchShowing) {
                main.toggleSearch(undefined, true);
                /* Armed AFTER navigating, so this turn does not clear them:
                   the highlights live until the reader turns the page, which
                   is the moment they are done with this result. */
                main.resultMarksLive = true;
            }
        });

        if (firstResult) {
            main.goToPage(adjustedPageIndex + 1, true);
        }

        this.thumbsScroller.appendChild(searchMatch);
        this.hideSpreads();
    }

    showThumb(index) {
        const el = this.thumbs[index];
        if (el) el.classList.remove('flipbook-hidden');
    }

    hideThumb(index) {
        const el = this.thumbs[index];
        if (el) el.classList.add('flipbook-hidden');
    }

    showeCloseButtons(visible = true) {
        const action = visible ? 'remove' : 'add';
        for (let i = 0; i < this.thumbs.length; i++) {
            const btnClose = this.thumbs[i].querySelector('.thumb-btn-close');
            if (btnClose) btnClose.classList[action]('flipbook-hidden');
        }
    }

    showBookmarks() {
        this.showeCloseButtons(true);
        this.showBookmarkedThumbs();
        this.clearSearchResults();
        this.thumbHolder.classList.add('flipbook-side-menu-list', 'flipbook-bookmarks-list');
        this.bookmark.classList.remove('flipbook-hidden');
        this.setTitle(this.options.strings.bookmarks);
        const zoom = (this.thumbHolder.getBoundingClientRect().width - 56) / (3 * this.thumbWidth + 24);
        this.thumbsScroller.style.zoom = zoom;
        this.thumbsScroller.style.setProperty('--flipbook-thumb-zoom', zoom);
        this.main.updateCurrentPage();
        this.active = 'bookmarks';
    }

    showSearch() {
        /* A new search session starts clean. Picking a result closes the
           panel with its highlights left on the page (that is what the
           reader was sent there to see), so those marks outlive the panel —
           they belong to the session, and this is where the old session
           ends. */
        this.main.unmark();
        this.clearSearchResults();
        this.hideAllThumbs();
        this.thumbHolder.classList.add('flipbook-side-menu-list');
        this.search.classList.remove('flipbook-hidden');
        this.showeCloseButtons(false);
        this.setTitle(this.options.strings.search);
        this.findInput.value = '';
        this.clearInput.classList.add('flipbook-hidden');
        const active = document.activeElement;
        if (!active || active.tagName !== 'INPUT') this.findInput.focus({ preventScroll: true });
        this.active = 'search';
    }

    showBookmarkedThumbs() {
        const arr = this.main.getBookmarkedPages();
        this.hideAllThumbs();
        this.showSingles();

        for (let i = 0; i < arr.length; i++) {
            const page = arr[i];
            if (page) {
                const thumbIndex = this.getThumbIndexForPage(page);
                this.showThumb(thumbIndex);
            }
        }
        this.bookmarkEmpty.classList.toggle('flipbook-hidden', arr.some(Boolean));
    }

    /* Drop a pending hide-completion (listener + fallback timer). */
    _cancelHideEnd() {
        if (this._hideEnd) {
            this.thumbHolder.removeEventListener('transitionend', this._hideEnd);
            this._hideEnd = null;
        }
        if (this._hideTimer) {
            clearTimeout(this._hideTimer);
            this._hideTimer = null;
        }
    }

    show(isGrid) {
        this._cancelHideEnd();
        this.setTitle(this.options.strings.thumbnails);
        this.bookmark.classList.add('flipbook-hidden');
        this.search.classList.add('flipbook-hidden');
        this.thumbHolder.classList.remove('flipbook-hidden');
        this.thumbHolder.classList.remove('flipbook-side-menu-list', 'flipbook-bookmarks-list');
        this.bookmarkEmpty.classList.add('flipbook-hidden');
        this.thumbHolder.classList.remove('flipbook-side-menu-visible');
        this.thumbHolder.classList.remove('flipbook-thumbs-grid');

        this.main.thumbsVertical();
        this.showAllThumbs();
        this.showeCloseButtons(false);
        this.loadVisibleThumbs();
        this.main.resize();
        this.active = 'thumbs';

        const grid = isGrid && this.main.options.thumbsStyle === 'overlay';
        const sheet = grid && this.main._sheetPanels;
        if (grid) {
            this.thumbHolder.classList.add('flipbook-thumbs-grid');
            if (this.options.rightToLeft) {
                this.thumbsScroller.style.direction = 'rtl';
            }
        }

        if (sheet) {
            const o = this.main.options;
            const wide = o.pageWidth > o.pageHeight;
            const width = this.main.wrapper.clientWidth;
            const flat = this.main._isSingleView();
            const cols = flat
                ? Math.max(wide ? 2 : 3, Math.floor(width / (wide ? 190 : 125)))
                : 2 * Math.max(1, Math.floor(width / (wide ? 300 : 200)));

            this.setTitle(o.btnThumbs.title || o.strings.thumbnails);
            this.thumbsScroller.style.setProperty('--flipbook-sheet-cols', cols);
            this.thumbHolder.classList.toggle('flipbook-thumbs-flat', flat);
            this.thumbsScroller.style.zoom = (width - 24) / (cols * this.thumbWidth + (cols - 1) * 12);
        } else {
            this.thumbsScroller.style.zoom = '';
        }

        this.thumbsScroller.scrollTop = 0;

        this.thumbHolder.offsetHeight;
        this.thumbHolder.classList.add('flipbook-side-menu-visible');

        this.updateCurrentPages();
    }

    hide() {
        const isGrid = this.thumbHolder.classList.contains('flipbook-thumbs-grid');
        this.thumbHolder.classList.remove('flipbook-side-menu-visible');

        /* Finish the hide when the slide-out ends — but a hide that never
           transitions (the panel was already off-screen, which happens on
           every closeMenus() before opening another panel) used to leave its
           one-shot listener armed forever. The next open then ran a real
           transition, that stale listener fired, and the panel vanished right
           after sliding in — the Android symptom, where a non-rendered panel
           reliably fires no transitionend. So: drop any previous listener,
           back it with a timer for the no-transition case, and bail if the
           panel has been reopened in the meantime. */
        this._cancelHideEnd();
        this._hideEnd = () => {
            this._cancelHideEnd();
            if (this.thumbHolder.classList.contains('flipbook-side-menu-visible')) return;
            this.thumbHolder.classList.remove('flipbook-thumbs-grid');
            this.thumbHolder.classList.add('flipbook-hidden');
        };
        this.thumbHolder.addEventListener('transitionend', this._hideEnd);
        this._hideTimer = setTimeout(this._hideEnd, 400);
        if (!isGrid) {
            // For sidebar mode, transition may not fire if already off-screen; ensure grid class is cleared
            this.thumbHolder.classList.remove('flipbook-thumbs-grid');
        }
        this.main.resize();
        this.active = null;
    }

    setTitle(str) {
        const titleEl = this.thumbHolder.querySelector('.flipbook-menu-title');
        if (titleEl) titleEl.textContent = str;
    }

    updateCurrentPages() {
        if (!this.active) return;

        if (!this.thumbsByPage) {
            this.thumbsByPage = new Map();
            for (let i = 0; i < this.thumbs.length; i++) {
                const el = this.thumbs[i];
                const pagesStr = el.getAttribute('data-pages');
                if (!pagesStr) continue;

                const parts = pagesStr.split(',');
                for (let j = 0; j < parts.length; j++) {
                    const p = Number(parts[j]);
                    if (Number.isFinite(p)) this.thumbsByPage.set(p, el);
                }
            }
        }

        const prev = this.prevActive || new Set();
        const next = FLIPBOOK.ThumbUtils.parseCurrentPages(this.main);
        if (!next) return;

        const union = new Set([...prev, ...next]);
        for (const page of union) {
            const el = this.thumbsByPage.get(page);
            if (!el) continue;
            const isActive = next.has(page);
            el.classList.toggle('flipbook-thumb-active', isActive);

            // Also highlight sibling thumb in the same spread
            if (isActive && !(this.main._sheetPanels && next.size === 1)) {
                const spread = el.closest('.flipbook-thumb-spread');
                if (spread) {
                    const siblings = spread.querySelectorAll('.flipbook-thumb');
                    siblings.forEach(s => s.classList.add('flipbook-thumb-active'));
                }
            }
        }

        this.thumbsScroller.querySelectorAll('.flipbook-search-match').forEach((row) => {
            row.classList.toggle('is-active', next.has(Number(row.dataset.page)));
        });

        const activeEl = this.thumbsScroller.querySelector('.flipbook-thumb-active');
        if (activeEl && this.thumbsScroller.style.zoom) {
            const container = this.thumbsWrapper;
            const sRect = this.thumbsScroller.getBoundingClientRect();
            const aRect = activeEl.getBoundingClientRect();
            const ratio = (aRect.top + aRect.height / 2 - sRect.top) / sRect.height;
            container.scrollTop = ratio * container.scrollHeight - container.clientHeight / 2;
        } else if (activeEl) {
            const container = this.thumbsWrapper;
            const cRect = container.getBoundingClientRect();
            const aRect = activeEl.getBoundingClientRect();
            const margin = 100;

            const dy = aRect.top - cRect.top - margin;
            const dx = aRect.left - cRect.left - margin;

            container.scrollTo({
                top: container.scrollTop + dy,
                left: container.scrollLeft + dx,
                behavior: 'smooth',
            });
        }

        this.prevActive = next;
    }
};

FLIPBOOK.Thumbnail = class {
    constructor(i, width, height, main, options, thumbs) {
        this.thumbs = thumbs;
        const thumb = document.createElement('div');
        this.el = thumb;
        const side = i % 2 === 1 ? 'left' : 'right';
        thumb.className = 'flipbook-thumb flipbook-thumb-' + side;
        const page = options.pages[i];

        thumb.setAttribute('data-thumb-index', i);
        thumb.style.height = height + 'px';
        thumb.style.width = width + 'px';

        const btnClose = document.createElement('span');
        btnClose.className = 'thumb-btn-close skin-color skin-color-bg';
        thumb.appendChild(btnClose);
        btnClose.addEventListener('click', function (e) {
            e.stopPropagation();
            e.preventDefault();
            main.removeBookmark(thumb.getAttribute('data-thumb-index'));
        });
        var bmCloseIcon = main.createSVGIcon('close');
        bmCloseIcon.classList.add('skin-color');
        btnClose.appendChild(bmCloseIcon);

        thumbs.thumbs.push(thumb);

        this.height = height;
        this.pageIndex = i;

        const pageNumber = i + 1;
        thumb.setAttribute('data-page', pageNumber);

        let title = pageNumber.toString();
        if (options.pages[i] && options.pages[i].name) {
            title = options.pages[i].name;
        }

        const pagesStr = title;

        const span = document.createElement('span');
        span.textContent = title;
        span.className = 'skin-color flipbook-thumb-num';
        thumb.appendChild(span);

        thumb.setAttribute('data-pages', pagesStr);

        if (options.thumbsStyle === 'overlay') {
            options.thumbsCloseOnClick = true;
        }

        thumb.addEventListener('click', (e) => {
            e.stopPropagation();
            e.preventDefault();

            let targetPage;

            const ds = e.currentTarget.getAttribute('data-pages');
            if (ds && ds.indexOf(',') !== -1) {
                const parts = ds.split(',');
                const low = Number(parts[0]);
                const high = Number(parts[1]);
                targetPage = options.rightToLeft ? high : low;
            } else {
                targetPage = Number(ds || e.currentTarget.getAttribute('data-page'));
            }

            if (!Number.isFinite(targetPage) || targetPage < 1) targetPage = 1;

            main.goToPage(targetPage);

            /* On a phone the panel covers the book, so it has to get out of
               the way once it has done its job — whichever panel is open.
               Desktop keeps the configured behaviour, since there the panel
               sits beside the book and staying open is useful. */
            const coversBook = options.isMobile;
            if (thumbs.active === 'bookmarks') {
                if (coversBook && main.bookmarkShowing) main.toggleBookmark();
            } else if (thumbs.active !== 'search' && (options.thumbsCloseOnClick || coversBook)) {
                main.toggleThumbs(false);
            }
        });
    }

    load() {
        if (this.loaded) return;
        this.loaded = true;

        const options = this.thumbs.options;
        const page = options.pages[this.pageIndex];
        const info = FLIPBOOK.ThumbUtils.getPageInfo(this.pageIndex, options);
        const thumbImg = FLIPBOOK.ThumbUtils.createThumbImage(
            page, info, options, this.height, this.thumbs.main
        );
        if (!thumbImg) return;

        this.el.appendChild(thumbImg);
        thumbImg.style.height = this.height + 'px';
        if (thumbImg.classList.contains('flipbook-thumb-html')) this.htmlThumb = thumbImg;
    }

    unload() {
        FLIPBOOK.ThumbUtils.releaseHtmlThumb(this.htmlThumb);
        this.htmlThumb = null;
        this.loaded = false;
    }
};

FLIPBOOK.ThumbStrip = class {
    constructor(main) {
        this.main = main;
        const options = main.options;
        this.options = options;

        this.el = document.createElement('div');
        this.el.className = 'flipbook-thumb-strip';
        if (options.rightToLeft) this.el.classList.add('flipbook-thumb-strip-rtl');
        main.wrapper.appendChild(this.el);

        // Scroller
        this.scroller = document.createElement('div');
        this.scroller.className = 'flipbook-thumb-strip-scroller';
        this.el.appendChild(this.scroller);

        const btns = document.createElement('div');
        btns.className = 'flipbook-thumb-strip-buttons';
        this.el.appendChild(btns);

        const maxBtn = document.createElement('div');
        maxBtn.className = 'flipbook-thumb-strip-maximize';
        maxBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            main.maximizeThumbs();
        });
        const maxIcon = main.createSVGIcon('chevronUp');
        maxBtn.appendChild(maxIcon);
        btns.appendChild(maxBtn);

        const closeBtn = document.createElement('div');
        closeBtn.className = 'flipbook-thumb-strip-close';
        closeBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            main.hideThumbStrip();
        });
        const closeIcon = main.createSVGIcon('close');
        closeBtn.appendChild(closeIcon);
        btns.appendChild(closeBtn);

        // Create thumb elements grouped as spreads
        this.thumbEls = [];
        this.spreadEls = [];
        const pageAspect = options.pageWidth / options.pageHeight;
        // Estimate for lazy-loader observer; CSS aspect-ratio below drives actual sizing
        const thumbHeight = 88;
        const thumbWidth = thumbHeight * pageAspect;

        const observer = new IntersectionObserver(
            (entries) => {
                entries.forEach((entry) => {
                    const el = entry.target;
                    if (!entry.isIntersecting) {
                        if (el._stripHtml) {
                            FLIPBOOK.ThumbUtils.releaseHtmlThumb(el._stripHtml);
                            el._stripHtml = null;
                            el._stripLoaded = false;
                        }
                        return;
                    }
                    if (el._stripLoaded) return;
                    el._stripLoaded = true;
                    const thumbImg = this.loadThumb(el._stripIndex, el, thumbWidth, thumbHeight);
                    if (thumbImg && thumbImg.classList.contains('flipbook-thumb-html')) el._stripHtml = thumbImg;
                    else observer.unobserve(el);
                });
            },
            {
                root: this.scroller,
                rootMargin: '0px 300px',
                threshold: 0.01,
            }
        );

        const totalPages = options.pages.length;
        const hasCover = options.cover !== false;
        const hasBackCover = options.backCover !== false && totalPages % 2 === 0;

        let i = 0;
        while (i < totalPages) {
            const isCover = hasCover && i === 0;
            const isBackCover = hasBackCover && i === totalPages - 1;
            const isSingle = isCover || isBackCover;

            const spread = document.createElement('div');
            spread.className = 'flipbook-thumb-strip-spread';
            if (isCover) spread.classList.add('flipbook-thumb-strip-spread-cover');
            if (isBackCover) spread.classList.add('flipbook-thumb-strip-spread-back-cover');
            this.spreadEls.push(spread);

            const createThumb = (pageIndex) => {
                const thumb = document.createElement('div');
                thumb.className = 'flipbook-thumb-strip-thumb';
                // Use aspect-ratio so thumb width adapts to actual rendered strip height
                thumb.style.aspectRatio = pageAspect;
                thumb._stripIndex = pageIndex;
                thumb.addEventListener('click', () => {
                    main.goToPage(pageIndex + 1);
                });
                spread.appendChild(thumb);
                this.thumbEls.push(thumb);
                observer.observe(thumb);
            };

            if (isSingle) {
                createThumb(i);
                i++;
            } else {
                createThumb(i);
                if (i + 1 < totalPages) {
                    createThumb(i + 1);
                    i += 2;
                } else {
                    i++;
                }
            }

            this.scroller.appendChild(spread);
        }

        main.on('pagechange', () => {
            if (this.el.classList.contains('flipbook-thumb-strip-visible')) {
                this.updateActive();
                this.scrollToActive();
            }
        });
    }

    loadThumb(i, el, width, height) {
        const options = this.options;
        const page = options.pages[i];
        const info = FLIPBOOK.ThumbUtils.getPageInfo(i, options);
        const thumbImg = FLIPBOOK.ThumbUtils.createThumbImage(page, info, options, height, this.main);
        if (thumbImg) el.appendChild(thumbImg);
        return thumbImg;
    }

    show() {
        const menuH = this.main.menuBottom && !this.options.menuRail ? this.main.menuBottom.offsetHeight : 0;
        const railW = this.main.railWidth();
        this.el.style.bottom = menuH + 8 + 'px';
        this.el.style.marginLeft = railW ? (this.options.menuRail === 'right' ? -railW : railW) / 2 + 'px' : '';
        this.el.style.maxWidth = railW ? `calc(100% - ${railW + 16}px)` : '';
        this.el.offsetHeight;
        this.el.classList.add('flipbook-thumb-strip-visible');
        this.updateActive();
        this.scrollToActive();
        this.el.style.background = this.options.floatingBtnBackground;
        this.el.style.color = this.options.floatingBtnColor;
        this.el.style.boxShadow = this.options.floatingBtnShadow;
    }

    hide() {
        this.el.classList.remove('flipbook-thumb-strip-visible');
    }

    updateActive() {
        const pages = FLIPBOOK.ThumbUtils.parseCurrentPages(this.main);
        if (!pages) return;

        for (let i = 0; i < this.spreadEls.length; i++) {
            this.spreadEls[i].classList.remove('flipbook-thumb-strip-spread-active');
        }

        for (let i = 0; i < this.thumbEls.length; i++) {
            const pageNum = i + 1;
            if (pages.has(pageNum)) {
                this.thumbEls[i].classList.add('flipbook-thumb-strip-active');
                const spread = this.thumbEls[i].closest('.flipbook-thumb-strip-spread');
                if (spread) spread.classList.add('flipbook-thumb-strip-spread-active');
            } else {
                this.thumbEls[i].classList.remove('flipbook-thumb-strip-active');
            }
        }
    }

    scrollToActive() {
        const active = this.scroller.querySelector('.flipbook-thumb-strip-active');
        if (active) {
            const spread = active.closest('.flipbook-thumb-strip-spread') || active;
            spread.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
        }
    }
};

FLIPBOOK.Lightbox = class {
    static get sharedOverlay() {
        if (!FLIPBOOK.Lightbox._overlay) {
            const el = document.createElement('div');
            el.className = 'flipbook-overlay';
            document.body.appendChild(el);
            FLIPBOOK.Lightbox._overlay = el;
        }
        return FLIPBOOK.Lightbox._overlay;
    }

    constructor(context, content, options) {
        this.context = context;
        this.options = options;

        this.$body = document.body;
        this.$html = document.documentElement;

        this.overlay = FLIPBOOK.Lightbox.sharedOverlay;

        // Build per-instance wrapper (not attached to DOM yet)
        this.wrapper = document.createElement('div');
        this.wrapper.className = 'flipbook-wrapper-transparent';
        this.wrapper.style.cssText = 'margin:0;padding:0;height:100%;width:100%;';
        this.wrapper.appendChild(content);

        const toolbar = document.createElement('div');
        toolbar.className = 'flipbook-lightbox-toolbar';
        this.wrapper.appendChild(toolbar);

        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') this.closeLightbox();
        });
    }

    // Apply this instance's styles to the shared overlay
    _applyOverlayStyles() {
        const el = FLIPBOOK.Lightbox.sharedOverlay;
        const o = this.options;

        el.style.top = o.lightboxMarginV;
        el.style.bottom = o.lightboxMarginV;
        el.style.left = o.lightboxMarginH;
        el.style.right = o.lightboxMarginH;

        Object.assign(el.style, o.lightboxCSS);

        if (o.lightboxBackground) el.style.background = o.lightboxBackground;
        if (o.lightboxBackgroundColor) el.style.background = o.lightboxBackgroundColor;
        if (o.lightboxBackgroundPattern) el.style.background = `url(${o.lightboxBackgroundPattern}) repeat`;
        if (o.lightboxBackgroundImage) {
            el.style.background = `url(${o.lightboxBackgroundImage}) no-repeat`;
            el.style.backgroundSize = 'cover';
            el.style.backgroundPosition = 'center center';
        }
    }

    openLightbox() {
        if (this.lightboxOpened) return;
        this.lightboxOpened = true;

        this.showOverlay();

        window.dispatchEvent(new Event('r3d-lightboxopen'));

        if (!this.options.deeplinkingEnabled) {
            window.history.pushState(null, '', window.location.href);
            this.context.historyStateChange();
        }

        if (this.context.options.password && !this.context.pdfinitStarted && this.context.initialized) {
            this.context.initPdf();
        }
    }

    showOverlay() {
        if (!this.$html) return;

        const el = FLIPBOOK.Lightbox.sharedOverlay;

        this._applyOverlayStyles();
        el.appendChild(this.wrapper);
        el.classList.add('flipbook-overlay-visible');

        this.context.saveScrollPosition();
        this.$body.classList.add('flipbook-overflow-hidden');
        this.$html.classList.add('flipbook-overflow-hidden');
    }

    hideOverlay() {
        if (!this.$html) return;

        const el = FLIPBOOK.Lightbox.sharedOverlay;
        el.classList.remove('flipbook-overlay-visible');

        /* Detach the wrapper once the fade-out ends. Same guard as the side
           panels: a hide that never transitions would leave this armed, and
           it would then fire during the NEXT open and tear the wrapper back
           out of the visible overlay. */
        const done = () => {
            el.removeEventListener('transitionend', done);
            clearTimeout(timer);
            if (el.classList.contains('flipbook-overlay-visible')) return;
            if (el.contains(this.wrapper)) el.removeChild(this.wrapper);
        };
        const timer = setTimeout(done, 600);
        el.addEventListener('transitionend', done);

        this.$body.classList.remove('flipbook-overflow-hidden');
        this.$html.classList.remove('flipbook-overflow-hidden');
        this.context.restoreScrollPosition();
    }

    closeLightbox(popState) {
        if (!this.lightboxOpened) return;
        this.lightboxOpened = false;

        this.hideOverlay();

        window.dispatchEvent(new Event('r3d-lightboxclose'));
        this.context.trigger('lightboxclose');
        this.context.fullscreenElement.classList.remove('flipbook-browser-fullscreen');
        this.context.lightboxEnd();

        if (!popState && !this.options.deeplinkingEnabled) history.back();
    }

    disposeLightbox() {
        this.lightboxOpened = false;

        this.hideOverlay();

        window.dispatchEvent(new Event('r3d-lightboxclose'));
        this.context.trigger('lightboxclose');
        this.context.fullscreenElement.classList.remove('flipbook-browser-fullscreen');
        this.context.lightboxEnd();
        this.context.disposed = true;
    }
};

// FLIPBOOK.Lightbox = class {
//     constructor(context, content, options) {
//         this.context = context;
//         this.options = options;

//         this.$document = document;
//         this.$body = document.body;
//         this.$html = document.documentElement;
//         this.$window = window;

//         this.overlay = document.createElement('div');
//         this.overlay.className = 'flipbook-overlay';
//         // this.overlay.classList.add('flipbook-hidden');
//         this.overlay.style.top = this.options.lightboxMarginV;
//         this.overlay.style.bottom = this.options.lightboxMarginV;
//         this.overlay.style.left = this.options.lightboxMarginH;
//         this.overlay.style.right = this.options.lightboxMarginH;
//         Object.assign(this.overlay.style, options.lightboxCSS);
//         document.body.appendChild(this.overlay);

//         if (options.lightboxBackground) {
//             this.overlay.style.background = options.lightboxBackground;
//         }

//         if (options.lightboxBackgroundColor) {
//             this.overlay.style.background = options.lightboxBackgroundColor;
//         }

//         if (options.lightboxBackgroundPattern) {
//             this.overlay.style.background = 'url(' + options.lightboxBackgroundPattern + ') repeat';
//         }

//         if (options.lightboxBackgroundImage) {
//             this.overlay.style.background = 'url(' + options.lightboxBackgroundImage + ') no-repeat';
//             this.overlay.style.backgroundSize = 'cover';
//             this.overlay.style.backgroundPosition = 'center center';
//         }

//         document.addEventListener('keydown', (e) => {
//             if (e.key === 'Escape') {
//                 this.closeLightbox();
//             }
//         });

//         this.wrapper = document.createElement('div');
//         this.wrapper.style.height = 'auto';
//         this.wrapper.className = 'flipbook-wrapper-transparent';
//         this.wrapper.style.margin = '0px auto';
//         this.wrapper.style.padding = '0px';
//         this.wrapper.style.height = '100%';
//         this.wrapper.style.width = '100%';
//         this.overlay.appendChild(this.wrapper);

//         this.wrapper.appendChild(content);

//         var toolbar = document.createElement('div');
//         toolbar.className = 'flipbook-lightbox-toolbar';
//         this.wrapper.appendChild(toolbar);
//     }

//     openLightbox() {
//         if (this.lightboxOpened) {
//             return;
//         }

//         this.lightboxOpened = true;

//         this.showOverlay();

//         const lightboxOpenEvent = new Event('r3d-lightboxopen');
//         window.dispatchEvent(lightboxOpenEvent);

//         if (!this.options.deeplinkingEnabled) {
//             window.history.pushState(null, '', window.location.href);
//             this.context.historyStateChange();
//         }

//         if (this.context.options.password && !this.context.pdfinitStarted && this.context.initialized) {
//             this.context.initPdf();
//         }
//     }

//     showOverlay() {
//         if (!this.overlay || !this.$html) return;

//         const element = this.overlay;
//         element.classList.add('flipbook-overlay-visible');

//         this.context.saveScrollPosition();

//         document.body.classList.add('flipbook-overflow-hidden');
//         this.$html.classList.add('flipbook-overflow-hidden');
//     }

//     hideOverlay() {
//         if (!this.overlay || !this.$html) return;

//         const element = this.overlay;
//         element.classList.remove('flipbook-overlay-visible');

//         document.body.classList.remove('flipbook-overflow-hidden');
//         this.$html.classList.remove('flipbook-overflow-hidden');

//         this.context.restoreScrollPosition();
//     }

//     closeLightbox(popState) {
//         if (!this.lightboxOpened /*|| !this.context.Book || !this.context.Book.enabled*/) {
//             return;
//         }

//         this.lightboxOpened = false;

//         this.hideOverlay();

//         const lightboxCloseEvent = new Event('r3d-lightboxclose');
//         window.dispatchEvent(lightboxCloseEvent);

//         this.context.trigger('lightboxclose');

//         this.context.fullscreenElement.classList.remove('flipbook-browser-fullscreen');

//         this.context.lightboxEnd();

//         if (!popState && !this.options.deeplinkingEnabled) {
//             history.back();
//         }
//     }

//     disposeLightbox() {
//         this.lightboxOpened = false;

//         this.hideOverlay();

//         const lightboxCloseEvent = new Event('r3d-lightboxclose');
//         window.dispatchEvent(lightboxCloseEvent);

//         this.context.trigger('lightboxclose');

//         this.context.fullscreenElement.classList.remove('flipbook-browser-fullscreen');

//         this.context.lightboxEnd();

//         this.context.disposed = true;
//     }
// };

FLIPBOOK.onPageLinkClick = function (link) {
    var id = link.dataset.bookid;
    var page = link.dataset.page;
    if (page) {
        FLIPBOOK.books[id].goToPage(Number(page));
    }
    var _url = link.dataset.url;
    if (_url) {
        window.open(_url, '_blank');
    }
};

FLIPBOOK.easings = {
    linear: function (t) {
        return t;
    },
    easeInQuad: function (t) {
        return t * t;
    },
    easeOutQuad: function (t) {
        return t * (2 - t);
    },
    easeInOutQuad: function (t) {
        return t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t;
    },
    easeInCubic: function (t) {
        return t * t * t;
    },
    easeOutCubic: function (t) {
        return --t * t * t + 1;
    },
    easeInOutCubic: function (t) {
        return t < 0.5 ? 4 * t * t * t : (t - 1) * (2 * t - 2) * (2 * t - 2) + 1;
    },
    easeInQuart: function (t) {
        return t * t * t * t;
    },
    easeOutQuart: function (t) {
        return 1 - --t * t * t * t;
    },
    easeInOutQuart: function (t) {
        return t < 0.5 ? 8 * t * t * t * t : 1 - 8 * --t * t * t * t;
    },
    easeInQuint: function (t) {
        return t * t * t * t * t;
    },
    easeOutQuint: function (t) {
        return 1 + --t * t * t * t * t;
    },
    easeInOutQuint: function (t) {
        return t < 0.5 ? 16 * t * t * t * t * t : 1 + 16 * --t * t * t * t * t;
    },
    easeInSine: function (t) {
        return 1 - Math.cos((t * Math.PI) / 2);
    },
    easeOutSine: function (t) {
        return Math.sin((t * Math.PI) / 2);
    },
    easeInOutSine: function (t) {
        return 0.5 * (1 - Math.cos(Math.PI * t));
    },
};

FLIPBOOK.animate = function (params) {
    let start = performance.now();
    let from = params.from;
    let to = params.to;
    let duration = params.duration;
    let change = to - from;
    let easing = FLIPBOOK.easings[params.easing] || FLIPBOOK.easings.linear;
    let rafId = null;
    let pausedAt = null;
    let repeatCount = params.repeat || 1;
    let yoyo = params.yoyo || false;
    let currentIteration = 0;
    let reversed = false;
    let delay = params.delay || 0;

    function animate() {
        let now = performance.now();
        let timeElapsed = pausedAt !== null ? pausedAt - start : now - start;

        if (timeElapsed < delay) {
            rafId = requestAnimationFrame(animate);
            return;
        }

        timeElapsed -= delay; // Adjust timeElapsed after delay
        let progress = Math.min(timeElapsed / duration, 1);
        let value;

        if (reversed) {
            value = from + change * easing(1 - progress);
        } else {
            value = from + change * easing(progress);
        }

        if (params.step) {
            params.step(value);
        }

        if (progress < 1) {
            rafId = requestAnimationFrame(animate);
        } else {
            currentIteration++;
            if (currentIteration < repeatCount) {
                if (yoyo) {
                    reversed = !reversed;
                }
                start = performance.now();
                rafId = requestAnimationFrame(animate);
            } else {
                if (params.step) {
                    params.step(to);
                }
                if (params.complete) {
                    params.complete();
                }
            }
        }
    }

    function pause() {
        if (rafId) {
            cancelAnimationFrame(rafId);
            pausedAt = performance.now();
        }
    }

    function resume() {
        if (pausedAt) {
            start += performance.now() - pausedAt;
            pausedAt = null;
            rafId = requestAnimationFrame(animate);
        }
    }

    function stop() {
        if (rafId) {
            cancelAnimationFrame(rafId);
        }
    }

    if (delay > 0) {
        setTimeout(() => {
            start = performance.now(); // Reset start time after delay
            rafId = requestAnimationFrame(animate);
        }, delay);
    } else {
        rafId = requestAnimationFrame(animate);
    }

    return {
        pause,
        resume,
        stop,
    };
};
FLIPBOOK.extend = function () {
    function isPlainObject(obj) {
        if (Object.prototype.toString.call(obj) !== '[object Object]') return false;
        var proto = Object.getPrototypeOf(obj);
        return proto === null || Object.getPrototypeOf(proto) === null;
    }

    var options,
        name,
        src,
        copy,
        copyIsArray,
        clone,
        target = arguments[0] || {},
        i = 1,
        length = arguments.length,
        deep = false;

    // Handle a deep copy situation
    if (typeof target === 'boolean') {
        deep = target;
        target = arguments[1] || {};
        // Skip the boolean and the target
        i = 2;
    }

    // Handle case when target is a string or something (possible in deep copy)
    if (typeof target !== 'object' && typeof target !== 'function') {
        target = {};
    }

    // Extend the target object if only one argument is passed
    if (length === i) {
        target = this;
        --i;
    }

    for (; i < length; i++) {
        // Only deal with non-null/undefined values
        if ((options = arguments[i]) != null) {
            // Extend the base object
            for (name in options) {
                if (Object.prototype.hasOwnProperty.call(options, name)) {
                    src = target[name];
                    copy = options[name];

                    // Prevent never-ending loop
                    if (target === copy) {
                        continue;
                    }

                    // Recurse if we're merging plain objects or arrays
                    if (deep && copy && (isPlainObject(copy) || (copyIsArray = Array.isArray(copy)))) {
                        if (copyIsArray) {
                            copyIsArray = false;
                            clone = src && Array.isArray(src) ? src : [];
                        } else {
                            clone = src && isPlainObject(src) ? src : {};
                        }

                        // Never move original objects, clone them
                        target[name] = FLIPBOOK.extend(deep, clone, copy);

                        // Don't bring in undefined values
                    } else if (copy !== undefined) {
                        target[name] = copy;
                    }
                }
            }
        }
    }

    // Return the modified object
    return target;
};

FLIPBOOK.Tooltip2 = class {
    constructor(wrapper) {
        this.wrapper = wrapper;
        this.tooltipEl = null;

        this.activeTarget = null;
        this.tooltipObserver = null;

        this.init();
    }

    init() {
        this.tooltipEl = document.createElement('span');
        this.tooltipEl.className = 'flipbook-tooltip-element skin-color skin-color-bg';
        this.tooltipEl.setAttribute('role', 'tooltip');
        this.tooltipEl.id = 'flipbook-tooltip';
        this.wrapper.appendChild(this.tooltipEl);

        this.wrapper.addEventListener('mouseover', this.handleMouseOver.bind(this));
        this.wrapper.addEventListener('mouseout', this.handleMouseOut.bind(this));
        this.wrapper.addEventListener('focusin', this.handleFocusIn.bind(this));
        this.wrapper.addEventListener('focusout', this.handleMouseOut.bind(this));
        this.wrapper.addEventListener('touchstart', this.handleTouchStart.bind(this), { passive: true });
    }

    handleMouseOver(e) {
        if (Date.now() - (this._touchAt || 0) < 1000) return;
        const target = e.target.closest('.flipbook-has-tooltip');
        if (target && !target.classList.contains('disabled')) {
            this.showTooltip(target);
        }
    }

    handleFocusIn(e) {
        const target = e.target.closest('.flipbook-has-tooltip');
        if (target && !target.classList.contains('disabled')) {
            target.setAttribute('aria-describedby', 'flipbook-tooltip');
            this.showTooltip(target);
        }
    }

    handleTouchStart(e) {
        this._touchAt = Date.now();
        const target = e.target.closest('.flipbook-has-tooltip');
        if (target && !target.classList.contains('disabled')) {
            this.showTooltip(target);
            setTimeout(() => this.hideTooltip(), 2000);
        }
    }

    handleMouseOut() {
        this.hideTooltip();
    }

    showTooltip(target) {
        this.activeTarget = target;

        target.setAttribute('aria-describedby', 'flipbook-tooltip');

        this.observeTooltipChanges(target);

        this.updateTooltipText();

        this.tooltipEl.style.opacity = 0;
        this.tooltipEl.style.display = 'block';

        const targetRect = target.getBoundingClientRect();
        const tooltipRect = this.tooltipEl.getBoundingClientRect();
        const wrapperRect = this.wrapper.getBoundingClientRect();

        let top = targetRect.top - wrapperRect.top - tooltipRect.height - 10;
        let left = targetRect.left - wrapperRect.left + (targetRect.width - tooltipRect.width) / 2;
        let isBelow = false;

        const rail = target.closest('.flipbook-menu-rail');
        if (rail) {
            top = targetRect.top - wrapperRect.top + (targetRect.height - tooltipRect.height) / 2;
            left = rail.classList.contains('flipbook-menu-rail-right')
                ? targetRect.left - wrapperRect.left - tooltipRect.width - 10
                : targetRect.right - wrapperRect.left + 10;
        }

        let arrowLeft = targetRect.left - wrapperRect.left + targetRect.width / 2 - left;
        arrowLeft = Math.max(6, Math.min(tooltipRect.width - 6, arrowLeft));

        if (top < 0) {
            top = targetRect.bottom - wrapperRect.top + 10;
            isBelow = true;
        }
        if (top + tooltipRect.height > wrapperRect.height) {
            top = wrapperRect.height - tooltipRect.height - 5;
        }
        if (left < 0) {
            left = 5;
            arrowLeft = targetRect.left - wrapperRect.left + targetRect.width / 2 - left;
            arrowLeft = Math.max(6, Math.min(tooltipRect.width - 6, arrowLeft));
        }
        if (left + tooltipRect.width > wrapperRect.width) {
            left = wrapperRect.width - tooltipRect.width - 5;
            arrowLeft = targetRect.left - wrapperRect.left + targetRect.width / 2 - left;
            arrowLeft = Math.max(6, Math.min(tooltipRect.width - 6, arrowLeft));
        }

        top += this.wrapper.scrollTop;
        left += this.wrapper.scrollLeft;

        this.tooltipEl.style.top = `${top}px`;
        this.tooltipEl.style.left = `${left}px`;
        this.tooltipEl.style.setProperty('--arrow-left', `${arrowLeft}px`);
        this.tooltipEl.classList.toggle('below', isBelow);

        this.tooltipEl.style.opacity = 1;
    }

    updateTooltipText() {
        if (!this.activeTarget) return;
        this.tooltipEl.innerText = this.activeTarget.dataset.tooltip || '';
    }

    observeTooltipChanges(target) {
        if (this.tooltipObserver) {
            this.tooltipObserver.disconnect();
            this.tooltipObserver = null;
        }

        this.tooltipObserver = new MutationObserver((mutations) => {
            if (!this.activeTarget || this.activeTarget !== target) return;

            for (const m of mutations) {
                if (m.type === 'attributes' && m.attributeName === 'data-tooltip') {
                    this.updateTooltipText();
                    break;
                }
            }
        });

        this.tooltipObserver.observe(target, {
            attributes: true,
            attributeFilter: ['data-tooltip'],
        });
    }

    hideTooltip() {
        this.tooltipEl.style.opacity = 0;
        this.tooltipEl.style.display = 'none';

        if (this.activeTarget) {
            this.activeTarget.removeAttribute('aria-describedby');
        }

        this.activeTarget = null;

        if (this.tooltipObserver) {
            this.tooltipObserver.disconnect();
            this.tooltipObserver = null;
        }
    }
};
