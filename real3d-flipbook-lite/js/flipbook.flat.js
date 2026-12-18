'use strict';

FLIPBOOK.BookFlat = class extends FLIPBOOK.Book {
    constructor(el, wrapper, main, options, mode) {
        super(main, options);

        this.options = options;
        this.main = main;
        this.wrapper = wrapper;
        this.el = el;
        this.mode = mode;

        this.singlePage = !!options.singlePageMode;
        this.numPages = options.pages.length;
        this.rightIndex = 0;
        this.zoom = 1;
        this.scale = 1;
        this.panX = 0;
        this.panY = 0;
        this.enabled = false;
        this.flipping = false;

        wrapper.classList.add('flipbook-mode-' + mode);
        el.classList.remove('book');
        el.classList.add('flipbook-' + mode);

        this.stage = this._div('flipbook-' + mode + '-stage', el);

        this.pagesArr = [];
        for (let i = 0; i < this.numPages; i++) {
            this.pagesArr.push(new FLIPBOOK.PageFlat(this, main, options, i));
        }

        this._onClick = this._onClick.bind(this);
        this.stage.addEventListener('click', this._onClick);
    }

    _div(cls, parent) {
        const d = document.createElement('div');
        d.className = cls;
        if (parent) parent.appendChild(d);
        return d;
    }

    _page(index) {
        return index >= 0 && index < this.numPages ? this.pagesArr[index] : null;
    }

    _mount(slot, index) {
        const page = this._page(index);
        Array.from(slot.children).forEach((c) => {
            if (c._flatPage && (!page || c !== page.wrapper)) {
                slot.removeChild(c);
                c._flatPage.hide();
            }
        });
        slot.classList.toggle('flipbook-flat-empty', !page);
        if (!page) return;
        if (page.wrapper.parentNode !== slot) slot.insertBefore(page.wrapper, slot.firstChild);
        page.show();
    }

    _unloadFar(cur) {
        const half = (this.options.pagesInMemory || 20) / 2;
        this.pagesArr.forEach((p) => {
            if (p.loaded && !p.mounted && Math.abs(p.index - cur) > half) p.unload();
        });
    }

    _tween(from, to, dur, step, done) {
        const t0 = performance.now();
        cancelAnimationFrame(this._raf);
        const tick = (now) => {
            const t = Math.min(1, (now - t0) / dur);
            const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
            step(from + (to - from) * e);
            if (t < 1) this._raf = requestAnimationFrame(tick);
            else if (done) done();
        };
        this._raf = requestAnimationFrame(tick);
    }

    _clampPan(w, h, stageW, stageH) {
        const mx = Math.max(0, (stageW - w) / 2 + 20);
        const my = Math.max(0, (stageH - h) / 2 + 20);
        if (this.scale <= 1) {
            this.panX = 0;
            this.panY = 0;
        }
        this.panX = Math.max(-mx, Math.min(mx, this.panX));
        this.panY = Math.max(-my, Math.min(my, this.panY));
    }

    isFocusedRight() {
        return this.rightIndex % 2 === 0;
    }

    isFocusedLeft() {
        return this.rightIndex % 2 === 1;
    }

    isZoomed() {
        return this.scale > 1.01;
    }

    _blocked(target) {
        return !!(
            target &&
            target.closest &&
            target.closest('a, button, input, select, textarea, [onclick], .flipbook-hotspot, .r3d-link-btn, .flipbook-has-buttons')
        );
    }

    _onClick(e) {
        if (!this.enabled || this.flipping || this.main._swipeMoved) return;
        if (e.target === this.hitNext) this.main.nextPage();
        else if (e.target === this.hitPrev) this.main.prevPage();
    }

    zoomTo(scale, time, x, y) {
        if (!this.enabled) return;
        const old = this.scale;
        if (!scale || scale === old) return;
        const w = this.wrapper.clientWidth;
        const h = this.wrapper.clientHeight;
        let fx = w / 2;
        let fy = h / 2;
        if (typeof x === 'number' && typeof y === 'number' && this.main.wrapper) {
            const wr = this.main.wrapper.getBoundingClientRect();
            const lr = this.wrapper.getBoundingClientRect();
            fx = x - (lr.left - wr.left);
            fy = y - (lr.top - wr.top) - (this.main.bookVerticalPadding || 0);
        }
        const k = scale / old;
        const cx = w / 2 + this.panX;
        const cy = h / 2 + this.panY;
        this.panX += (fx - cx) * (1 - k);
        this.panY += (fy - cy) * (1 - k);
        this.scale = scale;
        this.zoom = scale;
        this._layout();
        clearTimeout(this._zoomTimer);
        this._zoomTimer = setTimeout(() => {
            this.pagesArr.forEach((p) => {
                if (p.mounted) p.load();
            });
        }, 150);
    }

    zoomIn(value, time) {
        this.zoomTo(value, time);
    }

    zoomOut(value, time) {
        this.zoomTo(value, time);
    }

    onZoom() {}

    move(direction) {
        if (!this.isZoomed()) return;
        const step = 60;
        if (direction === 'left') this.panX += step;
        else if (direction === 'right') this.panX -= step;
        else if (direction === 'up') this.panY += step;
        else if (direction === 'down') this.panY -= step;
        this._layout();
    }

    enable() {
        this.enabled = true;
        this.onResize();
    }

    disable() {
        this.enabled = false;
    }

    onResize() {
        const w = this.wrapper.clientWidth;
        const h = this.wrapper.clientHeight;
        if (!w || !h || (this._w === w && this._h === h)) return;
        this._w = w;
        this._h = h;
        this._layout();
        this.pagesArr.forEach((p) => {
            if (p.mounted) p.load();
        });
    }

    resize() {}

    destroy() {
        cancelAnimationFrame(this._raf);
        clearTimeout(this._zoomTimer);
        this.stage.removeEventListener('click', this._onClick);
        this.enabled = false;
    }

    enablePrev(val) {
        this.prevEnabled = val;
    }

    enableNext(val) {
        this.nextEnabled = val;
    }

    disableFlip() {}
    enableFlip() {}
    enablePan() {}
    disablePan() {}
    updateVisiblePages() {}
};

FLIPBOOK.PageFlat = class {
    constructor(book, main, options, index) {
        this.book = book;
        this.main = main;
        this.options = options;
        this.index = index;
        this.mounted = false;
        this.loaded = false;
        this.size = 0;

        this.wrapper = document.createElement('div');
        this.wrapper.className = 'flipbook-flat-page';
        this.wrapper._flatPage = this;

        this.bg = document.createElement('div');
        this.bg.className = 'flipbook-flat-page-bg';
        this.wrapper.appendChild(this.bg);

        this.html = document.createElement('div');
        this.html.className = 'flipbook-page3-html';
        this.wrapper.appendChild(this.html);

        if (options.doublePage) {
            this.html.style.left = index % 2 === 0 && index > 0 ? '-100%' : '0';
        }

        this.preloader = this._spinner();
        this.wrapper.appendChild(this.preloader);
    }

    _spinner() {
        if (this.options.pagePreloader) {
            const img = new Image();
            img.src = this.options.pagePreloader;
            img.className = 'flipbook-page-preloader-image';
            return img;
        }
        const mp = this.main && this.main.preloader;
        const src = mp && mp.jquery ? mp[0] : mp;
        if (src && src.cloneNode) {
            const clone = src.cloneNode(true);
            clone.classList.remove('flipbook-hidden');
            clone.style.display = '';
            clone.style.position = '';
            return clone;
        }
        const wrap = document.createElement('div');
        wrap.className = 'flipbook-preloader cssload-container';
        const wheel = document.createElement('div');
        wheel.className = 'cssload-speeding-wheel';
        wrap.appendChild(wheel);
        return wrap;
    }

    setSize(w, h) {
        this.w = w;
        this.h = h;
        this.html.style.width = (1000 * w) / h + 'px';
        this.html.style.transform = 'scale(' + h / 1000 + ') translateZ(0)';
    }

    show() {
        this.mounted = true;
        this.showThumb();
        this.load();
    }

    hide() {
        this.mounted = false;
        this.html.querySelectorAll('video, audio').forEach((m) => m.pause());
    }

    _tier() {
        const o = this.options;
        const dpr = window.devicePixelRatio || 1;
        const px = (this.book.pageH || o.pageHeight) * dpr;
        if (!o.pdfMode) return this.main.imageKeyFor(px, this.book.scale > 1);
        const tiers = [o.pageTextureSmall, o.pageTextureMedium, o.pageTextureLarge].filter(Boolean);
        return tiers.find((t) => px < t * 0.9) || o.pageTextureLarge;
    }

    _imgLayout(img) {
        const o = this.options;
        img.classList.add('page-flat-img');
        if (o.doublePage && this.index > 0 && this.index % 2 === 0) img.style.left = '-100%';
        if (o.doublePage) {
            const single = this.index === 0 || (this.index === o.pages.length - 1 && o.backCover);
            img.style.width = single ? '100%' : '200%';
        } else {
            img.style.width = '100%';
        }
    }

    showThumb() {
        if (this.bgImg || this._thumb) return;
        const o = this.options;
        const p = o.pages[this.index];
        const spread = p && (p.side === 'left' || p.side === 'right');
        const ratio = (o.pageWidth / o.pageHeight) * (spread ? 2 : 1);
        const img = FLIPBOOK.pageThumb(o, this.index, ratio, (el) => {
            if (this._thumb !== el || this.bgImg) return;
            if (this.preloader.parentNode) this.wrapper.removeChild(this.preloader);
        });
        if (!img) return;
        this._thumb = img;
        this._imgLayout(img);
        this.bg.insertBefore(img, this.bg.firstChild);
    }

    prefetch() {
        if (this.loaded) return;
        this._load(this.options.pageTextureSmall && this.options.pdfMode ? this.options.pageTextureSmall : this._tier(), true);
    }

    load() {
        if (!this.mounted) return;
        const size = this._tier();
        if (this.loaded && this.size >= size) {
            this.loadHTML();
            return;
        }
        this._load(size, false);
    }

    _load(size, quiet) {
        this.loaded = true;
        this.size = Math.max(this.size, size);
        const self = this;
        const o = this.options;
        o.main.loadPage(this.index, size, function (page) {
            if (self.size > size && self.bgImg) return;
            if (page && page.image) {
                let img = FLIPBOOK.tierSource(page.image, size);
                const p = o.pages[self.index];
                if (self.index % 2 === 0 && p && (p.side === 'left' || p.side === 'right')) {
                    if (!img.clone) {
                        img.clone = new Image();
                        img.clone.src = img.src;
                    }
                    img = img.clone;
                }
                self._imgLayout(img);
                const swap = function () {
                    if (!self.loaded) return;
                    self.bg.appendChild(img);
                    self.bgImg = img;
                    Array.from(self.bg.children).forEach(function (c) {
                        if (c !== img && c.tagName === 'IMG') self.bg.removeChild(c);
                    });
                    self._thumb = null;
                    if (self.preloader.parentNode) self.wrapper.removeChild(self.preloader);
                };
                if (typeof img.decode === 'function') img.decode().then(swap, swap);
                else swap();
            }
            if (!quiet && self.mounted) self.loadHTML();
        });
    }

    unload() {
        if (this.bgImg && this.bgImg.parentNode) this.bgImg.parentNode.removeChild(this.bgImg);
        if (this._thumb && this._thumb.parentNode) this._thumb.parentNode.removeChild(this._thumb);
        this.bgImg = null;
        this._thumb = null;
        this.loaded = false;
        this.size = 0;
        if (!this.preloader.parentNode) this.wrapper.appendChild(this.preloader);
    }

    loadHTML() {
        const self = this;
        if (this.htmlContent) {
            this.updateHtmlContent();
        } else if (!this._htmlLoading) {
            this._htmlLoading = true;
            this.options.main.loadPageHTML(this.index, function (html) {
                self.htmlContent = html;
                self.updateHtmlContent();
            });
        }
    }

    updateHtmlContent() {
        let c = this.htmlContent;
        if (c && !this.htmlContentVisible) {
            if (c.jquery) c = c[0];
            this.htmlContentVisible = true;
            this.html.replaceChildren();
            this.html.appendChild(c);
            this.main.trigger('showpagehtml', { page: this });
        }
        if (this.mounted) this.book.startPageItems(this.wrapper);
    }
};
