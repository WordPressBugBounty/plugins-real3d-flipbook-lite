'use strict';

FLIPBOOK.Book3 = class extends FLIPBOOK.Book {
    constructor(el, main, options) {
        super(main, options);

        // Decouple book layout coordinates from texture size, matching WebGL mode.
        // Without this, pageWidth/pageHeight inherit pageTextureLarge (e.g. 2500),
        // which makes iOS allocate compositor backing stores per page at the full
        // texture size and blows the GPU memory budget. PanZoom scales the book
        // visually; the texture <img> still renders at full pageTextureLarge inside.
        const aspect = options.pageWidth / options.pageHeight;
        options.pageHeight = 1000;
        options.pageWidth = Math.round(1000 * aspect);
        this.pageWidth = options.pageWidth;
        this.pageHeight = options.pageHeight;

        // Set up the wrapper and parent container
        this.wrapper = el;
        this.wrapper.classList.add('flipbook-book3');
        this.bookLayer = this.wrapper.parentNode;
        this.bookLayer.classList.add('flipbook-mode-3d');

        // Insert a viewport between bookLayer and the book. Mirrors
        // BookScroll's bookLayer/viewport split — overlays appended
        // to bookLayer afterwards (e.g. arrow buttons, flipbook-nav)
        // stay fixed because they're siblings of the viewport, not
        // descendants of the panned book.
        this.viewport = document.createElement('div');
        this.viewport.className = 'flipbook-pan-viewport';
        this.bookLayer.insertBefore(this.viewport, this.wrapper);
        this.viewport.appendChild(this.wrapper);

        this.flipEasing = 'easeOutQuad';
        this.translateZ = '';

        // Set book's natural layout size before PanZoom captures it.
        this.wrapper.style.width = `${2 * this.pageWidth}px`;
        this.wrapper.style.height = `${this.pageHeight}px`;

        this._realScalePages = [];

        const center = document.createElement('div');
        center.className = 'flipbook-center-container3';
        center.style.cssText = `width:${this.pageWidth * 2}px;height:${this.pageHeight}px;`;
        this.wrapper.appendChild(center);
        this.centerContainer = center;

        this.iscroll = new FLIPBOOK.PanZoom(this.viewport, {
            zoomMin: options.zoomMin || 0.95,
            zoomMax: options.zoomMax || 4,
            naturalWidth: 2 * this.pageWidth,
            naturalHeight: this.pageHeight,
        });

        main.on('disableIScroll', this.disableIscroll.bind(this));
        main.on('enableIScroll', this.enableIscroll.bind(this));

        this.iscroll.on('zoomEnd', () => {
            if (isNaN(this.iscroll.scale)) {
                if (!this._zoomFallback) {
                    this._zoomFallback = true;
                    this.zoomTo(options.zoomMin);
                    this._zoomFallback = false;
                }
                return;
            }

            options.main.onZoom(this.iscroll.scale / this.ratio);
            this.updateVisiblePages();

            this.zoomed = options.main.zoom > 1;
        });

        const perspective = this.options.perspective || (this.options.viewMode === '3d' ? 3 * this.pageHeight : 200000);
        this.centerContainer.style.perspective = `${perspective}px`;

        this.pagesArr = [];
        this.animating = false;

        var p = this.options.pages;

        for (let i = 0; i < this.numSheets; i++) {
            const page = new FLIPBOOK.Page3(this, i);
            this.pagesArr.push(page);
            this.centerContainer.appendChild(page.wrapper);
        }

        this.createShadowURL(1024).then((url) => {
            this.wrapper.style.setProperty('--flipbook-page-shadow-image', `url(${url})`);
        });

        /* Hover lift previews a fold opening, so it is bound only where a fold
           opens over time: 2d has no rotation to show, and 'simple' arrives
           here as 3d + instantFlip, which turns with no in-between. Listeners
           sit on the viewport rather than the book so the catch can reach off
           the page, the way it does in webgl.

           Held back for now. Everything below is intact and unreferenced while
           this is false — to bring it back, restore:
             options.viewMode === '3d' && !options.instantFlip && !!options.pageHoverLift */
        this._hoverLiftOk = false;

        if (this._hoverLiftOk) {
            const self = this;
            this._onHoverMove = function (e) {
                self._setHoverTarget(self._hoverTargetAt(e));
                self._setCursor(self.dragging ? 'grabbing' : self._grabbableAt(e) ? 'grab' : null);
            };
            this._onHoverOut = function () {
                self._setHoverTarget(null);
                self._setCursor(null);
            };
            this.viewport.addEventListener('mousemove', this._onHoverMove);
            this.viewport.addEventListener('mouseleave', this._onHoverOut);
        }
    }

    createShadowURL(width = 2048) {
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = 1;

        const ctx = canvas.getContext('2d');

        const g = ctx.createLinearGradient(0, 0, width, 0);

        g.addColorStop(0.0, 'rgba(0, 0, 0, 1.0)');
        g.addColorStop(0.01, 'rgba(0, 0, 0, 0.95)');
        g.addColorStop(0.025, 'rgba(0, 0, 0, 0.85)');
        g.addColorStop(0.06, 'rgba(0, 0, 0, 0.70)');
        g.addColorStop(0.12, 'rgba(0, 0, 0, 0.55)');
        g.addColorStop(0.22, 'rgba(0, 0, 0, 0.38)');
        g.addColorStop(0.38, 'rgba(0, 0, 0, 0.22)');
        g.addColorStop(0.6, 'rgba(0, 0, 0, 0.10)');
        g.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');

        ctx.fillStyle = g;
        ctx.fillRect(0, 0, width, 1);

        return new Promise((resolve) => {
            canvas.toBlob((blob) => {
                resolve(URL.createObjectURL(blob));
            }, 'image/png');
        });
    }

    enableIscroll() {
        if (this.iscrollDisabled) {
            this.iscroll.enable();
            this.iscrollDisabled = false;
        }
    }

    disableIscroll() {
        if (!this.iscrollDisabled) {
            this.iscroll.disable();
            this.iscroll.initiated = false;
            this.iscrollDisabled = true;
        }
    }

    enableMouseWheelZoom() {
        this.iscroll.options.eventPassthrough = 'vertical';
        this.iscroll.refresh();
    }

    disableMouseWheelZoom() {
        this.iscroll.options.eventPassthrough = '';
        this.iscroll.refresh();
    }

    enablePrev(val) {
        this.prevEnabled = val;
    }

    enablePan() {
        this.iscroll.enable();
    }

    disablePan() {
        this.iscroll.disable();
    }

    setRightIndex(val) {
        this.rightIndex = val;
    }

    enableNext(val) {
        this.nextEnabled = val;
    }

    isZoomed() {
        return this.options.main.zoom > this.options.zoomMin && this.options.main.zoom > 1;
    }

    getNumPages() {}

    move(direction) {
        if (this.zoom <= 1) {
            return;
        }

        var iscroll = this.iscroll;
        var offset2 = 0;

        if (iscroll) {
            var posX = iscroll.x;
            var posY = iscroll.y;
            var offset = 20 * this.zoom;
            switch (direction) {
                case 'left':
                    posX += offset;
                    break;
                case 'right':
                    posX -= offset;
                    break;
                case 'up':
                    posY += offset;
                    break;
                case 'down':
                    posY -= offset;
                    break;
            }

            if (posX > 0) {
                posX = offset2;
            }
            if (posX < iscroll.maxScrollX) {
                posX = iscroll.maxScrollX - offset2;
            }
            if (posY > 0) {
                posY = offset2;
            }
            if (posY < iscroll.maxScrollY) {
                posY = iscroll.maxScrollY - offset2;
            }

            iscroll.scrollTo(posX, posY, 0);
        }
    }

    zoomTo(zoom, time, x, y) {
        if (!this.enabled) {
            return;
        }

        if (typeof x === 'number' && typeof y === 'number' && this.main.wrapper) {
            const wr = this.main.wrapper.getBoundingClientRect();
            x += wr.left;
            y += wr.top - (this.main.bookVerticalPadding || 0);
        }
        x = x || 0;
        y = y || 0;
        time = time || 0;
        this.zoom = zoom;

        // Any zoom change reverts the real-size commit. The 150ms timer
        // in zoomEnd will re-commit if the new zoom > 1 settles.
        this._resetRealSize();

        var iscroll = this.iscroll;
        if (iscroll) {
            iscroll.zoom(zoom * this.ratio, x, y, time);
        }
    }

    setWrapperW(w) {
        if (this.wrapperW != w) {
            this.wrapper.style.width = w + 'px';
            this.wrapperW = w;
            // Keep PanZoom's natural size in sync so its scroll-mode
            // bounds & focal math use the new wrapper width on view
            // changes (single ↔ spread).
            if (this.iscroll && this.iscroll.setNaturalSize) {
                this.iscroll.setNaturalSize(w, this.pageHeight);
            }
        }
    }

    updateBookPosition() {
        if (this.singlePage) {
            this.setWrapperW(this.pageWidth);
            if (this.iscroll) {
                this.iscroll.refresh();
            }
            this.view = 1;
            this.focusRight();
            return;
        }

        if (this.view == 1) {
            this.setWrapperW(this.pageWidth);
        } else {
            this.setWrapperW(2 * this.pageWidth);
        }
        if (this.iscroll) {
            this.iscroll.refresh();
        }

        if (this.view == 2) {
            if (this.isCover()) {
                this.focusRight();
            } else if (this.isBackCover()) {
                if (!this.options.cover) {
                    this.focusBoth();
                } else {
                    this.focusLeft();
                }
            } else {
                this.focusBoth();
            }
        } else if (this.view == 1) {
            if (this.isCover()) {
                this.focusRight();
            } else if (this.isBackCover()) {
                this.focusLeft();
            }
        }
    }

    focusLeft(time, delay, updatePageNumber) {
        var pos = this.view == 1 || this.singlePage ? 0 : this.pageWidth / 2;

        this.setBookPosition(pos, time, delay, updatePageNumber);
    }

    focusRight(time, delay, updatePageNumber) {
        var pos = this.view == 1 || this.singlePage ? -this.pageWidth : -this.pageWidth / 2;

        this.setBookPosition(pos, time, delay, updatePageNumber);
    }

    focusBoth(time, delay) {
        var pos = this.view == 1 ? -this.pageWidth / 2 : 0;

        this.setBookPosition(pos, time, delay);
    }

    setBookPosition(pos, time, delay, updatePageNumber) {
        if (this.centerContainerPosition == pos) {
            return;
        }
        var start = this.centerContainerPosition;

        if (time) {
            var self = this;
            delay = delay || 0;

            const animationParams = {
                from: start,
                to: pos,
                delay,
                duration: time,
                step(now) {
                    self.centerContainer.style.transform = 'translateX(' + now + 'px) ' + self.translateZ;
                },
                complete() {
                    self.centerContainerPosition = pos;
                    if (updatePageNumber) {
                        self.updateFlipped();
                        self.options.main.turnPageComplete();
                    }
                },
            };

            this.animate(animationParams);
        } else if (this.centerContainerPosition != pos) {
            this.centerContainerPosition = pos;
            this.centerContainer.style.transform = 'translateX(' + pos + 'px) ' + this.translateZ;

            this.updateFlipped();
            this.options.main.turnPageComplete();
        }
    }

    updateSinglePage(singlePage) {
        if (singlePage == this.singlePage) return;
        this.singlePage = singlePage;

        var p = this.options.pages;
        var evenPages = p.length % 2 == 0;
        var numSheets = evenPages ? p.length / 2 : (p.length + 1) / 2;
        if (!this.options.cover && evenPages) {
            numSheets += 1;
        }
        if (this.options.singlePageMode || this.singlePage) numSheets = p.length;
        this.numSheets = numSheets;

        let ri = this.rightIndex;
        if (ri > 0) {
            if (this.singlePage) {
                ri--;
            } else if (ri % 2 == 1) {
                ri++;
            }
            this.setRightIndex(ri);
        }
        this.resetLoadedPages();
        this.onResize();
        this.updateVisiblePages();
    }

    resetLoadedPages() {
        this.pagesArr.forEach(function (page) {
            if (page.bgFront) page.bgFront.replaceChildren();
            if (page.bgBack) page.bgBack.replaceChildren();
            page.sizeFront = 0;
            page.sizeBack = 0;

            if (page.html.front) page.html.front.replaceChildren();
            if (page.html.back) page.html.back.replaceChildren();
            if (page.htmlContent) {
                page.htmlContent.front = null;
                page.htmlContent.back = null;
            }
            if (page.htmlLoaded) {
                page.htmlLoaded.front = null;
                page.htmlLoaded.back = null;
            }
            page._sidePromises = null;
            page._sideHTMLPromises = null;
        });
    }

    async updateVisiblePages(loadNextPrev) {
        if (typeof loadNextPrev == 'undefined') {
            loadNextPrev = true;
        }
        const aheadSeq = (this._aheadSeq = (this._aheadSeq || 0) + 1);
        var index = this.rightIndex;
        if (!this.singlePage) {
            index /= 2;
        }

        var p = this.options.pages;
        var evenPages = p.length % 2 == 0;
        var numSheets = evenPages ? p.length / 2 : (p.length + 1) / 2;
        if (!this.options.cover && evenPages) {
            numSheets += 1;
        }
        if (this.options.singlePageMode || this.singlePage) numSheets = p.length;

        this.visibleSheets = [];
        for (let i = 0; i < numSheets; i++) {
            this.visibleSheets.push(this.pagesArr[i]);
        }

        var right = this.visibleSheets[index];
        var left = this.visibleSheets[index - 1];

        [
            [left, 'back'],
            [right, 'front'],
            [this.visibleSheets[index + 1], 'front'],
            [right, 'back'],
            [this.visibleSheets[index - 2], 'back'],
            [left, 'front'],
        ].forEach(function (f) {
            if (f[0]) f[0].showThumb(f[1]);
        });

        if (left) {
            left._setAngle(180);
        }
        if (right) {
            right._setAngle(0);
        }

        for (var i = 0; i < this.pagesArr.length; i++) {
            if (this.pagesArr[i] == right) {
                this.pagesArr[i].show();
                this.pagesArr[i].unpauseHtml('front');
                this.pagesArr[i].pauseHtml('back');
            } else if (this.pagesArr[i] == left && !this.singlePage) {
                this.pagesArr[i].show();
                this.pagesArr[i].unpauseHtml('back');
                this.pagesArr[i].pauseHtml('front');
            } else {
                this.pagesArr[i].hide();
            }

            this.pagesArr[i]._setZIndex(0);
        }
        this.updateBookPosition();

        const stale = () => aheadSeq !== this._aheadSeq || this.flipping;

        if (this._sharpWait() > 0 && this._neighbourSize()) {
            if (left && !this.singlePage) await this._loadNeighbour(left, 'back');
            if (right) await this._loadNeighbour(right, 'front');
            if (stale()) return;
            if (left && !this.singlePage) await this.loadHTMLAsync(left, 'back');
            if (right) await this.loadHTMLAsync(right, 'front');
            if (stale()) return;
            this._loadAhead(aheadSeq, index);
            await new Promise((resolve) => setTimeout(resolve, this._sharpWait()));
            if (stale()) return;
        }

        if (left && !this.singlePage) {
            await this.loadPageAsync(left, 'back');
            if (stale()) return;
            this.pageLoaded(left, 'back');
        }
        if (right) {
            await this.loadPageAsync(right, 'front');
            if (stale()) return;
            this.pageLoaded(right, 'front');
        }

        if (left && !this.singlePage) await this.loadHTMLAsync(left, 'back');
        if (right) await this.loadHTMLAsync(right, 'front');
        if (stale()) return;

        // Schedule real-size commit 150ms after visible-pages update settles.
        // Covers both zoom (zoomEnd → updateVisiblePages) and page flips
        // (goToPage complete → updateVisiblePages). Tier images are loaded
        // by the awaits above so sizeFront/sizeBack reflect current state.
        clearTimeout(this._commitTimer);
        this._commitTimer = setTimeout(() => {
            this._commitTimer = null;
            this._commitRealSize();
        }, 150);

        this._loadAhead(aheadSeq, index);
    }

    async _loadAhead(seq, index) {
        if (this._aheadRun === seq) return;
        this._aheadRun = seq;

        const sheets = this.visibleSheets;
        const depth = this.options.pagePrefetchSpreads == null ? 3 : Math.floor(this.options.pagePrefetchSpreads) || 1;
        const back = (this._travelDir || (this.options.rightToLeft ? 'prev' : 'next')) === 'prev';
        const list = [
            [sheets[index + 1], 'front'],
            [sheets[index], 'back'],
            [sheets[index - 2], 'back'],
            [sheets[index - 1], 'front'],
        ];
        for (let d = 2; d <= depth; d++) {
            if (this.singlePage) list.push([sheets[back ? index - d : index + d], 'front']);
            else if (back) list.push([sheets[index - d], 'front'], [sheets[index - 1 - d], 'back']);
            else list.push([sheets[index + d - 1], 'back'], [sheets[index + d], 'front']);
        }

        for (let k = 0; k < list.length; k++) {
            if (seq !== this._aheadSeq || this.flipping) return;
            if (list[k][0]) await this._loadNeighbour(list[k][0], list[k][1]);
        }
    }

    _neighbourSize() {
        const o = this.options;
        const tier = this.currentPageTextureSize;
        if (!tier) return 0;
        if (!o.pdfMode) {
            const medium = o.pageTextureMedium || o.pageTextureLarge;
            const n = this.main.imageTierKey(o.pageTextureNeighbour || (tier > medium ? medium : o.pageTextureSmall));
            return n < tier ? n : 0;
        }
        if (o.pageTextureNeighbour) return Math.min(o.pageTextureNeighbour, tier);
        const medium = o.pageTextureMedium || o.pageTextureLarge;
        return tier > medium ? medium : Math.min(o.pageTextureSmall || tier, tier);
    }

    _sharpWait() {
        const d = this.options.pageSharpDelay == null ? 300 : this.options.pageSharpDelay;
        if (!this._landedAt || !(d > 0)) return 0;
        return Math.max(0, d - (performance.now() - this._landedAt));
    }

    async _loadNeighbour(page, side) {
        const size = this._neighbourSize();
        if (!size) {
            await this.loadPageAsync(page, side);
            this.pageLoaded(page, side);
            return;
        }
        if (side == 'front' || this.singlePage ? page.sizeFront : page.sizeBack) return;
        await this.loadPageAsync(page, side, size);
        page.loaded(side, size);
    }

    _loadIncoming(page, side) {
        if (!this._neighbourSize()) {
            this.loadPageAsync(page, side);
            return;
        }
        const key = '_incoming' + side;
        if (page[key]) return;
        page[key] = true;
        const done = () => {
            page[key] = false;
        };
        this._loadNeighbour(page, side).then(done, done);
    }

    _cancelSharpRenders() {
        const keep = this._neighbourSize();
        if (!keep) return;
        this._cancelRenders((i, size) => size > keep);
    }

    _cancelDistantRenders() {
        const o = this.options;
        const sheets = this.visibleSheets;
        if (!sheets) return;
        const index = this.singlePage ? this.rightIndex : this.rightIndex / 2;
        const centres = [];
        [sheets[index], sheets[index - 1]].forEach((sheet) => {
            if (!sheet) return;
            [sheet.indexFront, sheet.indexBack].forEach((bookIdx) => {
                if (typeof bookIdx !== 'number' || bookIdx < 0) return;
                centres.push(o.doublePage ? Math.round(bookIdx / 2) : bookIdx);
            });
        });
        if (!centres.length) return;

        const reach = o.pageRenderReach == null ? 4 : o.pageRenderReach;
        this._cancelRenders((i) => centres.every((c) => Math.abs(i - c) > reach));
    }

    _cancelRenders(shouldCancel) {
        const doublePage = !!this.options.doublePage;

        this._cancelPdfRenders(shouldCancel).forEach((job) => {
            this.pagesArr.forEach((sheet) => {
                if (!sheet._sidePromises) return;
                [
                    ['front', sheet.indexFront],
                    ['back', sheet.indexBack],
                ].forEach(([side, bookIdx]) => {
                    const promises = sheet._sidePromises[side];
                    if (!promises || typeof bookIdx !== 'number' || bookIdx < 0) return;
                    if ((doublePage ? Math.round(bookIdx / 2) : bookIdx) !== job.page) return;
                    job.sizes.forEach((sz) => {
                        if (!(sheet.images && sheet.images[side] && sheet.images[side][sz])) delete promises[sz];
                    });
                });
            });
        });
    }

    enable() {
        this.onResize();
        this.enabled = true;
    }

    disable() {
        this.enabled = false;
    }

    getLeftPage() {
        return this.pagesArr[this.flippedleft - 1];
    }

    getRightPage() {
        return this.pagesArr[this.flippedleft];
    }

    getLeftBackPage() {
        return this.pagesArr[this.flippedleft - 2];
    }

    getRightBackPage() {
        return this.pagesArr[this.flippedleft + 1];
    }

    getNextPage() {
        return this.pagesArr[this.flippedleft + 2];
    }

    getPrevPage() {
        return this.pagesArr[this.flippedleft - 3];
    }

    nextPage() {
        if (!this.nextEnabled) {
            return;
        }

        if (this.view == 1 && this.isFocusedLeft() && !this.singlePage) {
            if (this.options.simpleView) {
                this._fadeTurn(() => this.focusRight(0, 0, true));
                return;
            }
            var duration = 700;
            var d = (this.options.pageFlipDuration * duration) / 2;
            this.focusRight(d, 0, true);
            return;
        }
        this.goToPage(this.rightIndex + 2);
    }

    prevPage() {
        if (!this.prevEnabled) {
            return;
        }

        if (this.view == 1 && this.isFocusedRight() && !this.singlePage) {
            if (this.options.simpleView) {
                this._fadeTurn(() => this.focusLeft(0, 0, true));
                return;
            }
            var duration = 700;
            var d = (this.options.pageFlipDuration * duration) / 2;
            this.focusLeft(d, 0, true);
            return;
        }
        var target = this.singlePage ? this.rightIndex : this.rightIndex - 1;
        this.goToPage(target);
    }

    goToPage(index, instant) {
        if (!this.enabled || this.flipping || isNaN(index)) {
            return;
        }

        // Flip starts → revert real-size pages to default for performance.
        this._resetRealSize();

        var rightSide = index % 2 != 0;

        if (this.singlePage || index % 2 != 0) {
            index--;
        }

        if (index < 0) {
            index = 0;
        }

        if (index > this.numSheets * 2) {
            index = this.numSheets * 2;
        }

        rightSide = index == 0 || (rightSide && index < this.numSheets * 2);
        var fade = !instant && this.options.simpleView;
        instant = instant || this.options.instantFlip;
        var onePage = this.view == 1 && !this.singlePage;

        if (index == this.rightIndex) {
            if (onePage) {
                var t = instant ? 0 : (this.options.pageFlipDuration * 700) / 2;
                const focus = () => (rightSide ? this.focusRight(t, 0, true) : this.focusLeft(t, 0, true));
                if (fade && !(rightSide ? this.isFocusedRight() : this.isFocusedLeft())) this._fadeTurn(focus);
                else focus();
            }
            return;
        }

        this._travelDir = Math.abs(index - this.rightIndex) <= 2 ? (index > this.rightIndex ? 'next' : 'prev') : null;
        this._cancelSharpRenders();

        if (instant) {
            const turn = () => {
                this.setRightIndex(index);
                this.updateFlipped();
                if (onePage) {
                    rightSide ? this.focusRight() : this.focusLeft();
                }
                this._landedAt = performance.now();
                this._cancelDistantRenders();
                this.updateVisiblePages();
                this.options.main.turnPageComplete();
            };
            if (fade) this._fadeTurn(turn);
            else turn();
        } else {
            var self = this;
            var end;
            var duration = 600;
            var d = this.options.pageFlipDuration * duration;
            var easing = this.flipEasing;

            if (index > this.rightIndex) {
                end = 180;
                if (self.angle <= 0 || self.angle >= 180 || !self.angle) {
                    self.angle = 1;
                }
            } else if (index < this.rightIndex) {
                end = -180;
                if (self.angle >= 0 || self.angle <= -180 || !self.angle) {
                    self.angle = -1;
                }
            }

            this.flipping = true;

            if (!this.singlePage) {
                if (this.view == 1) {
                    rightSide ? this.focusRight(d) : this.focusLeft(d);
                } else {
                    if (index == 0) {
                        this.focusRight(d);
                    } else if (index == this.visibleSheets.length * 2) {
                        this.focusLeft(d);
                    } else {
                        this.focusBoth(d);
                    }
                }
            }

            this.goingToPage = index;

            if (this.singlePage) {
                d /= 2;
            }

            const animationParams = {
                from: self.angle,
                to: end,
                duration: d,
                easing: easing,
                step(now) {
                    self._setPageAngle(now);
                },
                complete() {
                    self.setRightIndex(self.goingToPage);
                    self.angle = 0;
                    self.flipping = false;

                    self.updateFlipped();
                    self._landedAt = performance.now();
                    self._cancelDistantRenders();
                    self.updateVisiblePages();
                    self.options.main.turnPageComplete();
                },
            };
            this.animate(animationParams);

            this.options.main.turnPageStart();
        }
    }

    animate(params) {
        FLIPBOOK.animate(params);
    }

    _fadeTurn(turn) {
        if (this._fadingOut) return;
        const el = this.wrapper;
        this._fadingOut = true;
        this.flipping = true;
        clearTimeout(this._fadeTimer);
        el.style.transition = 'opacity 0.06s ease-out';
        el.style.opacity = '0';
        this._fadeTimer = setTimeout(() => {
            this._fadingOut = false;
            this.flipping = false;
            turn();
            el.style.transition = 'opacity 0.1s ease-in';
            el.style.opacity = '';
            this._fadeTimer = setTimeout(() => {
                el.style.transition = '';
            }, 100);
        }, 60);
    }

    updateFlipped() {
        if (this.singlePage) {
            this.flippedleft = this.rightIndex;
        } else {
            this.flippedleft = (this.rightIndex + (this.rightIndex % 2)) / 2;
        }
        this.flippedright = this.numSheets - this.flippedleft;
    }

    onSwipe(event, phase, distanceX, distanceY, duration, fingerCount) {
        if (this.isZoomed() || event.target.className === 'flipbook-page-link' || this.flipping) {
            return;
        }

        const angle = (-distanceX * 180) / this.main.wrapperW;
        const threshold = 5;
        const distance = Math.abs(distanceX);

        if (phase === 'start') {
            this.dragging = true;
            /* Carry whatever the hover already opened, so the press does not
               snap the sheet shut before the drag's own angle takes over. */
            this._liftCarry = this._hoverAngle || 0;
            this.cancelHoverLift();
            this.main.dragPage();
            // Snapshot focus + start position so portrait one-page-view drag
            // (below) can keep referencing them after centerContainer moves.
            this._dragStartFocus = (this.view == 1 && !this.singlePage)
                ? (this.isFocusedLeft() ? 'left' : (this.isFocusedRight() ? 'right' : null))
                : null;
            this._dragStartPos = this.centerContainerPosition;
            return;
        }

        // Portrait one-page view (view == 1, double-page layout): a drag in
        // the focus-shift direction (focused-left → swipe-left, focused-right
        // → swipe-right) translates centerContainer with the finger so the
        // slide follows touch instead of jumping on touchend. Cross-spread
        // drags (focused-left + swipe-right etc.) still use the rotation
        // flip below.
        const slideMode = this._dragStartFocus
            && ((this._dragStartFocus === 'left' && angle > 0)
                || (this._dragStartFocus === 'right' && angle < 0));

        if (slideMode && phase === 'move' && fingerCount <= 1) {
            if (Math.abs(distanceY) > Math.abs(distanceX) && Math.abs(distanceY) > 10) return;
            if (event && event.cancelable) event.preventDefault();
            if (distance <= threshold) return;
            // distanceX is screen px; centerContainer translate is layout px
            // (PanZoom scales the wrapper for fit). Convert so the book
            // moves 1:1 with the finger.
            const scale = (this.iscroll && this.iscroll.scale) || 1;
            const distanceLayout = distanceX / scale;
            const startPos = this._dragStartPos;
            const endPos = this._dragStartFocus === 'left' ? -this.pageWidth : 0;
            let pos = startPos + distanceLayout;
            // Clamp to [endPos, startPos] (or [startPos, endPos] when sliding
            // right) so the user can't overshoot past either focus position.
            if (this._dragStartFocus === 'left') pos = Math.max(endPos, Math.min(startPos, pos));
            else pos = Math.min(endPos, Math.max(startPos, pos));
            this.centerContainer.style.transform = 'translateX(' + pos + 'px) ' + this.translateZ;
            this.centerContainerPosition = pos;
            return;
        }

        if (slideMode && (phase === 'end' || phase === 'cancel')) {
            // Commit if past 20% of page width OR a fast flick (vx > 0.8 px/ms,
            // matching BookSwipe's fling threshold). Otherwise snap back.
            // nextPage/prevPage in view==1+focused* will call focusRight/focusLeft
            // which animates from the current (dragged) centerContainerPosition
            // to the target — smooth continuation, no jump.
            // distance is screen px; pageWidth is layout px — convert to compare.
            const scale = (this.iscroll && this.iscroll.scale) || 1;
            const distanceLayout = distance / scale;
            const vx = duration ? distanceX / duration : 0;
            const fling = Math.abs(vx) > 0.8;
            const commit = fingerCount <= 1 && (distanceLayout > this.pageWidth * 0.2 || fling);
            if (commit) {
                angle > 0 ? this.nextPage() : this.prevPage();
            } else {
                this._dragStartFocus === 'left' ? this.focusLeft(200) : this.focusRight(200);
            }
            this._dragStartFocus = null;
            this.dragging = false;
            this._liftCarry = 0;
            return;
        }

        // Reached end without slideMode engaging — clear snapshot so it
        // doesn't leak into the next gesture.
        if (phase === 'end' || phase === 'cancel') this._dragStartFocus = null;

        if ((phase === 'end' || phase === 'cancel') && fingerCount <= 1 && distance > threshold) {
            angle > 0 ? this.nextPage() : this.prevPage();
            this.dragging = false;
            this._liftCarry = 0;
            return;
        }

        if (phase === 'move' && fingerCount <= 1) {
            // Treat clearly-vertical drags as page scroll — bail so the
            // browser handles it natively. Anything else (horizontal or
            // ambiguous) we consume; preventDefault stops native pan-y
            // from running concurrently with the flip preview.
            if (Math.abs(distanceY) > Math.abs(distanceX) && Math.abs(distanceY) > 10) {
                return;
            }
            if (event && event.cancelable) event.preventDefault();

            if (!this.dragging || distance <= threshold) return;

            let increment = angle > 0 ? (this.singlePage ? 1 : 2) : this.singlePage ? -1 : -2;
            if ((angle > 0 && !this.nextEnabled) || (angle < 0 && !this.prevEnabled)) {
                return;
            }

            this.goingToPage = this.rightIndex + increment;

            if (
                this.goingToPage !== this.rightIndex &&
                this.goingToPage >= 0 &&
                this.goingToPage <= this.pagesArr.length * 2 &&
                !this.options.instantFlip
            ) {
                /* Only while the drag pulls the same way the lift opened —
                   dragging back the other way should close it, not add to it. */
                const carry = this._liftCarry || 0;
                this._setPageAngle(angle + ((carry > 0) === (angle > 0) ? carry : 0));
            }
        }
    }

    pauseHtml() {
        for (var i = 0; i < this.pagesArr.length; i++) {
            this.pagesArr[i].pauseHtml();
        }
    }

    _setPageAngle(angle) {
        if (this.angle == angle) {
            return;
        }

        this.angle = angle;

        var prev;
        var next;
        var left;
        var right;
        this.angle = angle;
        // this.pauseHtml();

        var ri = this.rightIndex;
        var ri2 = this.goingToPage;
        // if (this.options.rightToLeft && !this.options.backCover) {
        //     ri--;
        //     ri2--;
        // }

        var flippping;

        if (this.singlePage) {
            right = this.visibleSheets[ri];
            left = this.visibleSheets[ri - 1];
            if (angle > 0) {
                right._setAngle(angle / 2);
                next = this.visibleSheets[ri2];
                if (next) {
                    next.show();
                    this._loadIncoming(next, 'front');
                }
            } else {
                left = this.visibleSheets[ri2];
                left.show();
                this._loadIncoming(left, 'front');
                left._setAngle(angle / 2 + 90);
            }

            if (next) {
                next._setAngle(0);
            }
            if (prev) {
                prev._setAngle(90);
            }
        } else {
            right = this.visibleSheets[ri / 2];
            left = this.visibleSheets[ri / 2 - 1];
            var newRight = this.visibleSheets[ri2 / 2 - 1];
            var newLeft = this.visibleSheets[ri2 / 2];
            if (angle > 0) {
                if (this.view == 1 && this.isFocusedLeft()) {
                    return;
                }
                //flipping from right to left
                //angle 0 -> 180

                if (angle < 90) {
                    flippping = right;
                    if (newRight && newRight !== flippping) newRight.hide();
                } else {
                    flippping = newRight;
                    if (right !== flippping) right.hide();
                }
                flippping.show();
                flippping._setAngle(angle);
                next = this.visibleSheets[ri2 / 2];
                if (next) {
                    next.show();
                    this._loadIncoming(next, 'front');
                }

                this._loadIncoming(flippping, 'back');
            } else {
                if (this.view == 1 && this.isFocusedRight()) {
                    return;
                }
                //flipping from left to right
                //angle 0 -> -180

                if (angle > -90) {
                    flippping = left;
                    if (newLeft && newLeft !== flippping) newLeft.hide();
                } else {
                    flippping = newLeft;
                    if (left !== flippping) left.hide();
                }
                flippping.show();
                flippping._setAngle(180 + angle);
                prev = this.visibleSheets[ri2 / 2 - 1];
                if (prev) {
                    prev.show();
                    this._loadIncoming(prev, 'back');
                }
                this._loadIncoming(flippping, 'front');
            }

            if (next) {
                next._setAngle(0);
            }
            if (prev) {
                prev._setAngle(180);
            }
        }
    }

    /* ---- Hover lift (3d only) ------------------------------------------ */

    /* The sheets are unrotated at rest, so their own client rects are the page
       rectangle exactly. Sheet indexing mirrors _setPageAngle so the lift and
       the drag always act on the same sheet. */
    _hoverTargetAt(e) {
        const o = this.options;
        if (!this._hoverLiftOk || !this.enabled || this.flipping || this.dragging) return null;
        if (this.isZoomed() || !this.visibleSheets) return null;
        const cx = e && (e.touches && e.touches[0] ? e.touches[0].clientX : e.clientX);
        const cy = e && (e.touches && e.touches[0] ? e.touches[0].clientY : e.clientY);
        if (cx == null || cy == null) return null;

        const edgeIn = Math.max(0, o.pageHoverEdgeWidth);
        const edgeOut = Math.max(0, o.pageHoverEdgeOuter == null ? edgeIn : o.pageHoverEdgeOuter);
        const corner = Math.max(0, o.pageHoverCornerSize);
        const ri = this.rightIndex;
        const pairs = [
            [this.singlePage ? this.visibleSheets[ri] : this.visibleSheets[ri / 2], this.nextEnabled, 'next', true],
            [this.singlePage ? null : this.visibleSheets[ri / 2 - 1], this.prevEnabled, 'prev', false],
        ];

        for (let i = 0; i < pairs.length; i++) {
            const sheet = pairs[i][0];
            if (!sheet || !pairs[i][1] || sheet.hidden) continue;
            const r = sheet.wrapper.getBoundingClientRect();
            if (!r.width || !r.height) continue;
            const edgeX = pairs[i][3] ? r.right : r.left;
            /* positive is off the page, negative is into it */
            const out = pairs[i][3] ? cx - edgeX : edgeX - cx;
            if (cy >= r.top && cy <= r.bottom && (out >= 0 ? out <= edgeOut : -out <= edgeIn)) return pairs[i][2];
            if (
                corner &&
                Math.abs(cx - edgeX) <= corner &&
                (Math.abs(cy - r.top) <= corner || Math.abs(cy - r.bottom) <= corner)
            )
                return pairs[i][2];
        }
        return null;
    }

    /* A drag turns a page from anywhere over the book, but the cursor should
       not promise a turn that side cannot make. */
    _grabbableAt(e) {
        if (!this._hoverLiftOk || !this.enabled || this.isZoomed() || this.flipping) return false;
        const cx = e && (e.touches && e.touches[0] ? e.touches[0].clientX : e.clientX);
        const cy = e && (e.touches && e.touches[0] ? e.touches[0].clientY : e.clientY);
        if (cx == null || cy == null) return false;
        const r = this.centerContainer.getBoundingClientRect();
        if (cx < r.left || cx > r.right || cy < r.top || cy > r.bottom) return false;
        return cx >= (r.left + r.right) / 2 ? !!this.nextEnabled : !!this.prevEnabled;
    }

    _setCursor(mode) {
        if (this._cursorMode === mode) return;
        this._cursorMode = mode;
        const cl = this.bookLayer.classList;
        cl.toggle('r3d-grab', mode === 'grab');
        cl.toggle('r3d-grabbing', mode === 'grabbing');
    }

    turnHint() {
        const o = this.options;
        const dir = o.rightToLeft ? 'prev' : 'next';
        if (this.flipping || this.dragging || this._hoverDir || !(dir === 'prev' ? this.canFlipPrev() : this.canFlipNext())) return;
        const deg = o.pageHoverLift;
        const ms = o.pageHoverLiftDuration;
        o.pageHoverLift = 25;
        o.pageHoverLiftDuration = 450;
        this._hoverLift(dir);
        o.pageHoverLift = deg;
        o.pageHoverLiftDuration = ms;
        setTimeout(() => {
            if (!this._hoverDir && !this.flipping && !this.dragging) this._hoverLift(null);
        }, 750);
    }

    _setHoverTarget(dir) {
        if (this._hoverDir === dir) return;
        this._hoverDir = dir;
        this._hoverLift(dir);
    }

    /* Rise a few degrees, or settle back. Runs through _setPageAngle, so the
       arriving sheet is shown and preloaded exactly as a drag's first move
       does it — this is the opening of one, just not committed. */
    _hoverLift(dir) {
        const o = this.options;
        const deg = Math.max(0, o.pageHoverLift || 0);
        const to = !dir ? 0 : dir === 'next' ? deg : -deg;
        const from = this._hoverAngle || 0;
        if (from === to) return;
        if (this._hoverTween) this._hoverTween.stop();
        if (to !== 0) {
            const increment = to > 0 ? (this.singlePage ? 1 : 2) : this.singlePage ? -1 : -2;
            const target = this.rightIndex + increment;
            if (target < 0 || target > this.pagesArr.length * 2) return;
            this.goingToPage = target;
        }
        const self = this;
        this._hoverTween = FLIPBOOK.animate({
            from: from,
            to: to,
            duration: o.pageHoverLiftDuration,
            easing: 'easeOutSine',
            step: function (v) {
                if (self.flipping || self.dragging) return;
                self._hoverAngle = v;
                /* _setPageAngle picks its sheets by the sign of the angle and
                   has no branch for exactly 0, so the settle finishes below. */
                if (v !== 0) self._setPageAngle(v);
            },
            complete: function () {
                self._hoverTween = null;
                if (to !== 0 || self.flipping || self.dragging) return;
                self._hoverAngle = 0;
                self.angle = 0;
                self.goingToPage = self.rightIndex;
                self.updateVisiblePages();
            },
        });
    }

    /* Drop the tween without settling — a drag is taking over from here. */
    cancelHoverLift() {
        if (this._hoverTween) {
            this._hoverTween.stop();
            this._hoverTween = null;
        }
        this._hoverDir = null;
    }

    isCover() {
        return this.rightIndex == 0;
    }

    isBackCover() {
        return this.rightIndex == this.numSheets * 2;
    }

    onPageUnloaded(index) {
        var pageIndex = index;

        if (this.options.rightToLeft) {
            pageIndex = this.pagesArr.length * 2 - index - 1;
        }

        if (this.pagesArr[pageIndex]) {
            this.pagesArr[pageIndex].unload();
        }
    }

    onResize() {
        var self = this;

        var main = this.main;
        var w = main.wrapperW;
        var h = main.wrapperH - 2 * main.bookVerticalPadding;
        // Use Book3's normalized 1000-tall layout coords (not main.bookH/pageH which
        // were cached at texture size). PanZoom's scale then maps directly to the
        // user-facing zoom value without any compensation factor.
        var bw = 2 * this.pageWidth;
        var bh = this.pageHeight;
        var pw = this.pageWidth;
        var ph = this.pageHeight;
        var r1 = w / h;
        var r2 = pw / ph;
        var options = this.options;

        function fitToHeight() {
            self.ratio = h / bh;
            fit();
        }

        function fitToWidth() {
            self.ratio = self.view == 1 ? w / pw : w / bw;
            fit();
        }

        function fit() {
            if (self.iscroll) {
                self.iscroll.options.zoomMin = self.ratio * options.zoomMin;
                self.iscroll.options.zoomMax = self.ratio * options.zoomMax;
            }

            self.updateBookPosition();
            if (self.iscroll) {
                self.iscroll.zoom(self.ratio * options.main.zoom, w / 2, h / 2, 0);
            }

            self.bookScale = self.iscroll.scale;
        }

        var s = Math.min(this.zoom, 1);

        var zoomMin = Number(this.options.zoomMin);

        if (
            this.singlePage ||
            (this.options.responsiveView &&
                w <= this.options.responsiveViewTreshold &&
                r1 < 2 * r2 &&
                r1 < this.options.responsiveViewRatio)
        ) {
            this.view = 1;

            if (r2 > r1) {
                this.sc = (zoomMin * r1) / (r2 * s);
            } else {
                this.sc = 1;
            }

            if (w / h > pw / ph) {
                fitToHeight();
            } else {
                fitToWidth();
            }
        } else {
            this.view = 2;

            if (r1 < 2 * r2) {
                this.sc = (zoomMin * r1) / (2 * r2 * s);
            } else {
                this.sc = 1;
            }

            if (w / h >= bw / bh) {
                fitToHeight();
            } else {
                fitToWidth();
            }
        }

        this.updateBookPosition();
        this.updateFlipped();
        this.options.main.turnPageComplete();
    }

    _displayPageSizePhysical() {
        const scale = this.iscroll && this.iscroll.scale ? this.iscroll.scale : (this.ratio || 0) * (this.zoom || 1);
        const dpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
        return this.pageHeight * scale * dpr;
    }

    // For each currently visible page, resize CSS to (pageWidth × zoom) ×
    // (pageHeight × zoom) and counter-scale the wrapper transform by 1/zoom.
    // Visual stays the same; the IMG inside (height:100%) grows to native
    // bitmap resolution → Safari rasterizes the layer sharp instead of
    // GPU-stretching the cached fit-size raster. Reverted on any zoom
    // change or page flip via _resetRealSize() for performance.
    _commitRealSize() {
        if (!this.zoom || this.zoom <= 1) return;
        this._resetRealSize();
        this.pagesArr.forEach((p) => {
            if (p.hidden) return;
            p.setRealSize(this.zoom);
            this._realScalePages.push(p);
        });
    }

    _resetRealSize() {
        if (!this._realScalePages || !this._realScalePages.length) return;
        this._realScalePages.forEach((p) => p.resetSize());
        this._realScalePages = [];
    }

    isFocusedRight() {
        var center = this.view == 1 ? -this.pageWidth / 2 : 0;
        if (this.singlePage) {
            return this.rightIndex % 2 == 0;
        } else {
            return this.centerContainerPosition < center;
        }
    }

    isFocusedLeft() {
        var center = this.view == 1 ? -this.pageWidth / 2 : 0;

        if (this.singlePage) {
            return this.rightIndex % 2 == 1;
        } else {
            return this.centerContainerPosition > center;
        }
    }
};

FLIPBOOK.Page3 = class {
    constructor(book, index) {
        this.book = book;
        this.main = book.main;
        this.options = book.options;

        this.index = index;

        this.wrapper = document.createElement('div');
        this.wrapper.className = 'flipbook-page3';
        this.wrapper.style.width = book.options.pageWidth + 'px';
        this.wrapper.style.height = book.options.pageHeight + 'px';
        this.angle = 0;
        this.wrapper.dataset.sheet = index;

        var options = book.options;

        this.front = document.createElement('div');
        this.wrapper.appendChild(this.front);
        this.front.className = 'flipbook-page3-inner flipbook-page3-inner-front';

        this.bgFront = document.createElement('div');
        this.front.appendChild(this.bgFront);
        this.bgFront.className = 'flipbook-page3-bg';

        this.htmlFront = document.createElement('div');
        this.front.appendChild(this.htmlFront);
        this.htmlFront.className = 'flipbook-page3-html page_' + String(2 * index);
        this.htmlFront.style.width = (1000 * options.pageWidth) / options.pageHeight + 'px';

        var transform = 'scale(' + this.options.pageHeight / 1000 + ')';
        if (this.options.doublePage && this.index > 0) {
            this.htmlFront.style.transform = transform + ' translateX(-100%)';
        } else {
            this.htmlFront.style.transform = transform;
        }

        this.html = { front: this.htmlFront };

        this.frontHtmlContentVisible = false;

        this.preloaderFront = this._createSpinner();
        this.front.appendChild(this.preloaderFront);

        if (!book.singlePage) {
            this.back = document.createElement('div');
            this.wrapper.appendChild(this.back);
            this.back.className = 'flipbook-page3-inner flipbook-page3-inner-back';
            this._setVisibility(this.back, false);

            this.bgBack = document.createElement('div');
            this.back.appendChild(this.bgBack);
            this.bgBack.className = 'flipbook-page3-bg';

            this.htmlBack = document.createElement('div');
            this.back.appendChild(this.htmlBack);
            this.htmlBack.className = 'flipbook-page3-html page_' + String(2 * index + 1);
            this.htmlBack.style.width = (1000 * options.pageWidth) / options.pageHeight + 'px';

            this.htmlBack.style.transform = transform;

            this.html.back = this.htmlBack;

            this.backHtmlContentVisible = false;

            this.preloaderBack = this._createSpinner();
            this.back.appendChild(this.preloaderBack);
        }

        this.htmlPaused = { front: false, back: false };

        this.hide();
        this.zIndex = 0;

        if (this.options.rightToLeft && !this.options.backCover) {
            index++;
        }
        this.wrapper.style.left = String(this.book.options.pageWidth - 1) + 'px';
    }

    // Scale up the page CSS box to (pageWidth × s) × (pageHeight × s) and
    // counter-shrink via wrapper transform: scale(1/s). The IMG inside
    // (height:100%) grows to s× CSS pixels — Safari rasterizes the layer
    // at that size, then the visible scale(1/s) makes it look correct
    // (sharp downsampling). HTML overlay is also scaled up so its content
    // fills the larger CSS box.
    setRealSize(s) {
        if (this._realScale === s) return;
        this._realScale = s;
        var o = this.options;
        var pw = o.pageWidth * s;
        var ph = o.pageHeight * s;

        this.wrapper.style.width = pw + 'px';
        this.wrapper.style.height = ph + 'px';
        // Override CSS .flipbook-page3 { transform-origin: 0 50% } —
        // with a larger CSS box, scale(1/s) anchored at 0 50% pushes
        // the visual top down by (s-1) × pageHeight/2 ≈ off-screen.
        // 0 0 anchors at the wrapper's top-left so visual position is
        // preserved. rotateY pivot is unaffected (only x of origin matters).
        this.wrapper.style.transformOrigin = '0 0';
        this._applyWrapperTransform();

        var t = 'scale(' + s + ')';
        if (this.htmlFront) {
            this.htmlFront.style.transform = (o.doublePage && this.index > 0)
                ? t + ' translateX(-100%)'
                : t;
        }
        if (this.htmlBack) {
            this.htmlBack.style.transform = t;
        }
    }

    resetSize() {
        if (!this._realScale || this._realScale === 1) return;
        this._realScale = 1;
        var o = this.options;

        this.wrapper.style.width = o.pageWidth + 'px';
        this.wrapper.style.height = o.pageHeight + 'px';
        this.wrapper.style.transformOrigin = '';
        this._applyWrapperTransform();

        var t = 'scale(1)';
        if (this.htmlFront) {
            this.htmlFront.style.transform = (o.doublePage && this.index > 0)
                ? t + ' translateX(-100%)'
                : t;
        }
        if (this.htmlBack) {
            this.htmlBack.style.transform = t;
        }
    }

    // Compose wrapper transform from current angle (rotateY) + real-size
    // counter-scale. Called by _setAngle (flip changes) and setRealSize/
    // resetSize (real-size enter/exit).
    _applyWrapperTransform() {
        var s = this._realScale || 1;
        var parts = [];
        if (this.angle && this.angle !== 0) parts.push('rotateY(' + this.angle + 'deg)');
        if (s !== 1) parts.push('scale(' + (1 / s) + ')');
        // Force a 3D context (own compositor layer) when in real-size mode.
        // Without it, the right page (angle=0, scale-only) shares the parent
        // .flipbook-book3 layer and PanZoom's scale transform GPU-stretches
        // its raster = blurry. Left page (rotateY) gets its own layer for
        // free from the 3D rotation, so it's sharp without this. translateZ(0)
        // makes both consistent.
        if (s !== 1) parts.push('translateZ(0)');
        this.wrapper.style.transform = parts.join(' ');
    }

    _createSpinner() {
        // pagePreloader: legacy per-page custom image option.
        if (this.options.pagePreloader) {
            var img = new Image();
            img.src = this.options.pagePreloader;
            img.className = 'flipbook-page-preloader-image';
            return img;
        }
        // Reuse the main flipbook preloader's DOM so a custom
        // options.preloader (or default speeding-wheel) shows the same
        // way per-page as it does at startup.
        var mainPreloader = this.main && this.main.preloader;
        var sourceEl = mainPreloader && mainPreloader.jquery ? mainPreloader[0] : mainPreloader;
        if (sourceEl && sourceEl.cloneNode) {
            var clone = sourceEl.cloneNode(true);
            // Strip startup-only state classes / inline styles.
            clone.classList.remove('flipbook-hidden');
            clone.style.display = '';
            clone.style.position = '';
            return clone;
        }
        // Fallback (constructor ran before main.preloader existed) —
        // build the same DOM the main preloader uses by default.
        var wrap = document.createElement('div');
        wrap.className = 'flipbook-preloader cssload-container';
        var wheel = document.createElement('div');
        wheel.className = 'cssload-speeding-wheel';
        wrap.appendChild(wheel);
        return wrap;
    }

    load(side, size, callback) {
        var o = this.options;
        var isFront = side == 'front' || this.book.singlePage;

        var pageIndex = this.book.singlePage ? this.index : isFront ? this.index * 2 : this.index * 2 + 1;
        var index = o.rightToLeft ? this.book.pagesArr.length * 2 - pageIndex - 1 : pageIndex;

        var self = this;

        if (!o.cover) index--;
        if (isFront) this.indexFront = index;
        else this.indexBack = index;

        this.showThumb(side);

        o.main.loadPage(index, size, function (page) {
            if (page && page.image) {
                var img = FLIPBOOK.tierSource(page.image, size);
                if (img && !img.tagName && typeof img.close === 'function') {
                    var cv = document.createElement('canvas');
                    cv.width = img.width;
                    cv.height = img.height;
                    cv.getContext('2d').drawImage(img, 0, 0);
                    var el = new Image();
                    el.src = cv.toDataURL('image/jpeg', 0.92);
                    img = el;
                }
                var page = o.pages[index];
                if (
                    (isFront && page && page.side == 'right') ||
                    (o.rightToLeft && isFront && page && page.side == 'left')
                ) {
                    if (!img.clone) {
                        img.clone = new Image();
                        img.clone.src = img.src;
                    }
                    img = img.clone;
                    img.style.transform = 'translateX(-50%)';
                }

                self.images = self.images || {};
                self.images[side] = self.images[side] || {};
                self.images[side][size] = img;
            } else if (self._sidePromises && self._sidePromises[side]) {
                delete self._sidePromises[side][size];
            }

            if (callback) {
                callback.call(self);
            }
        });
    }

    showThumb(side) {
        if (this.book.singlePage && side != 'front') return;
        const isFront = side == 'front' || this.book.singlePage;
        const bg = isFront ? this.bgFront : this.bgBack;
        if (!bg) return;
        this._thumbs = this._thumbs || {};
        if (this._thumbs[side] || (isFront ? this.sizeFront : this.sizeBack)) return;
        const o = this.options;
        const pageIndex = this.book.singlePage ? this.index : isFront ? this.index * 2 : this.index * 2 + 1;
        let index = o.rightToLeft ? this.book.pagesArr.length * 2 - pageIndex - 1 : pageIndex;
        if (!o.cover) index--;
        const p = o.pages[index];
        const spread = p && (p.side == 'left' || p.side == 'right');
        const ratio = (o.pageWidth / o.pageHeight) * (spread ? 2 : 1);
        const img = FLIPBOOK.pageThumb(o, index, ratio, (el) => {
            if (this._thumbs[side] !== el || (isFront ? this.sizeFront : this.sizeBack)) return;
            const pre = isFront ? this.preloaderFront : this.preloaderBack;
            if (pre) pre.style.display = 'none';
        });
        if (!img) return;
        if ((isFront && p && p.side == 'right') || (o.rightToLeft && isFront && p && p.side == 'left')) {
            img.style.transform = 'translateX(-50%)';
        }
        this._thumbs[side] = img;
        bg.insertBefore(img, bg.firstChild);
    }

    loaded(side, neighbourSize) {
        const isFront = side == 'front' || this.book.singlePage;
        const size = neighbourSize || this.book.currentPageTextureSize;
        if (!this.images || !this.images[side] || !this.images[side][size]) return;
        const newImg = this.images[side][size];
        const bg = isFront ? this.bgFront : this.bgBack;
        if (!bg) return;

        const swap = () => {
            if (neighbourSize) {
                if ((isFront ? this.sizeFront : this.sizeBack) || this.book.currentPageTextureSize < size) return;
            } else if (this.book.currentPageTextureSize > size) return;
            if (!this.images || !this.images[side] || this.images[side][size] !== newImg) return;
            if (!newImg.complete || newImg.naturalWidth === 0) {
                const retry = () => {
                    newImg.removeEventListener('load', retry);
                    newImg.removeEventListener('error', retry);
                    this.loaded(side, neighbourSize);
                };
                newImg.addEventListener('load', retry, { once: true });
                newImg.addEventListener('error', retry, { once: true });
                return;
            }
            // Append the new IMG BEFORE removing old ones. Both briefly
            // share the bg; the new one (last child) paints on top so the
            // visible content stays continuous — no blink to empty bg.
            // decode() is awaited below before this runs, so newImg is
            // paint-ready when appended.
            if (newImg.parentNode === bg) bg.removeChild(newImg);
            bg.appendChild(newImg);
            Array.from(bg.children).forEach((c) => {
                if (c !== newImg && c.tagName === 'IMG') bg.removeChild(c);
            });
            if (this._thumbs) this._thumbs[side] = null;
            if (isFront) {
                if (this.preloaderFront) this.preloaderFront.style.display = 'none';
                this.sizeFront = size;
            } else {
                if (this.preloaderBack) this.preloaderBack.style.display = 'none';
                this.sizeBack = size;
            }
        };

        if (newImg.decode) {
            newImg.decode().then(swap, swap);
        } else {
            swap();
        }
    }

    loadHTML(side, callback) {
        var self = this;

        var isFront = side == 'front';

        var pageIndex = this.book.singlePage ? this.index : isFront ? this.index * 2 : this.index * 2 + 1;

        var o = this.options;
        var index = o.rightToLeft ? this.book.pagesArr.length * 2 - pageIndex - 1 : pageIndex;

        if (index < 0) {
            callback.call(self);
            return;
        }

        if (!o.cover) index--;

        if (this.htmlContent && this.htmlContent[side]) {
            this.updateHtmlContent(side);
            callback.call(this);
        } else {
            this.options.main.loadPageHTML(index, function (html) {
                self.htmlContent = self.htmlContent || {};
                self.htmlContent[side] = html;
                self.updateHtmlContent(side);
                callback.call(self);
            });
        }
    }

    startHTML(side) {
        this.book.startPageItems(this.html[side]);
    }

    unload() {
        this.size = null;
        this.mat = false;
        this.pageSize = null;
    }

    pauseHtml(side) {
        if (!this.htmlPaused[side]) {
            this.htmlPaused[side] = true;
        }
    }

    unpauseHtml(side) {
        this.htmlPaused[side] = false;
        if (this.removedIframes && this.removedIframes.length) {
            this.removedIframes.forEach(function (obj) {
                obj.parentNode.appendChild(obj.iframe);
            });
        }
        this.removedIframes = [];
    }

    showHtml() {
        if (!this.htmlContentVisible) {
            this.htmlContentVisible = true;
        }
    }

    updateHtmlContent(side) {
        this.htmlLoaded = this.htmlLoaded || {};
        if (!this.htmlLoaded[side]) {
            var c = this.htmlContent[side];
            if (c.jquery) {
                c = c[0];
            }

            this.htmlLoaded[side] = true;
            var container = this.html[side];
            if (container) container.appendChild(c);

            this.main.trigger('showpagehtml', { page: this });
        }
        this.startHTML(side);
    }

    show() {
        if (this.hidden) {
            this.wrapper.style.display = 'block';
            this.wrapper.classList.add('p3-shown');
            this.setShadowOpacity(0);
            this.showHtml();
        }
        this.hidden = false;
    }

    setShadowOpacity(val) {
        if (this.shadowOpacity != val && !this.hidden) {
            this.wrapper.style.setProperty('--page3-shadow-opacity', val);
            this.shadowOpacity = val;
        }
    }

    hide() {
        if (!this.hidden) {
            this.wrapper.style.display = 'none';
            this.wrapper.classList.remove('p3-shown');
            this.setShadowOpacity(0);

            this.pauseHtml('front');
            this.pauseHtml('back');
        }

        this.hidden = true;
    }

    _setVisibility(div, visible) {
        if (div && div.dataset.visible != visible) {
            div.dataset.visible = visible;
            div.style.opacity = visible ? '1' : '0';
            div.style.pointerEvents = visible ? 'auto' : 'none';
        }
    }

    _setAngle(angle) {
        if (angle != this.angle) {
            if (angle != 0 && angle != 180) {
                this._setZIndex(1);
                this.wrapper.classList.add('p3-flipping');
            } else {
                this._setZIndex(0);
                this.wrapper.classList.remove('p3-flipping');
            }

            angle = -angle;
            this.angle = angle;
            this._applyWrapperTransform();
            this.setShadowOpacity((1 - Math.abs(angle + 90) / 90) * 0.2);
            this._setVisibility(this.front, angle > -90);
            this._setVisibility(this.back, angle < -90);
        }
    }

    _setZIndex(val) {
        if (this.zIndex != val) {
            this.wrapper.style['z-index'] = val;
            this.zIndex = val;
        }
    }
};
