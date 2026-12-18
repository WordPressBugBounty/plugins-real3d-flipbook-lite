'use strict';

FLIPBOOK.BookCalendar = class extends FLIPBOOK.BookFlat {
    constructor(el, wrapper, main, options) {
        super(el, wrapper, main, options, 'calendar');

        this.numSheets = this.singlePage ? this.numPages : Math.ceil(this.numPages / 2);
        this.maxSheet = this.singlePage ? this.numPages - 1 : Math.floor(this.numPages / 2);

        this.sheet = 0;
        this.angle = 0;
        this._flip = null;
        this._drag = null;
        this._queue = [];

        if (this.singlePage) wrapper.classList.add('flipbook-calendar-single');

        this.topSlot = this._div('flipbook-calendar-slot flipbook-calendar-top', this.stage);
        this.bottomSlot = this._div('flipbook-calendar-slot flipbook-calendar-bottom', this.stage);
        this.topShade = this._div('flipbook-calendar-cast', this.topSlot);
        this.bottomShade = this._div('flipbook-calendar-cast', this.bottomSlot);

        this.flipper = this._div('flipbook-calendar-sheet', this.stage);
        this.front = this._div('flipbook-calendar-face flipbook-calendar-front', this.flipper);
        this.back = this._div('flipbook-calendar-face flipbook-calendar-back', this.flipper);
        this.frontShade = this._div('flipbook-calendar-shade', this.front);
        this.backShade = this._div('flipbook-calendar-shade', this.back);
        this.flipper.style.display = 'none';

        if (options.pageClickAreaWdith) {
            this.hitNext = this._div('flipbook-calendar-hit flipbook-calendar-hit-next', this.bottomSlot);
            this.hitPrev = this._div(
                'flipbook-calendar-hit flipbook-calendar-hit-prev',
                this.singlePage ? this.bottomSlot : this.topSlot
            );
        }


        this._layout();
        this._showSheet(this.sheet);
        this._updateIndex();
    }

    frontIndex(s) {
        return this.singlePage ? s : 2 * s;
    }

    backIndex(s) {
        return this.singlePage ? -1 : 2 * s + 1;
    }

    _showSheet(s) {
        this._mount(this.bottomSlot, s <= this.maxSheet ? this.frontIndex(s) : -1);
        this._mount(this.topSlot, s > 0 ? this.backIndex(s - 1) : -1);
        this.flipper.style.display = 'none';
        this._setCast(0);
        this._preload(s);
    }

    _preload(s) {
        const near = [];
        for (let d = -1; d <= 2; d++) {
            const t = s + d;
            if (t < 0 || t > this.maxSheet + 1) continue;
            near.push(this.frontIndex(t), this.backIndex(t - 1));
        }
        near.forEach((i) => {
            const p = this._page(i);
            if (p) p.prefetch();
        });
        this._unloadFar(this.frontIndex(s));
    }

    _layout() {
        const w = this.wrapper.clientWidth;
        const h = this.wrapper.clientHeight;
        if (!w || !h) return;

        const ratio = this.options.pageWidth / this.options.pageHeight;
        const pad = Math.max(12, Math.min(w, h) * 0.04);
        const rows = this.singlePage ? 1 : 2;
        const availW = Math.max(1, w - 2 * pad);
        const availH = Math.max(1, h - 2 * pad);

        this.fitPageH = Math.min(availH / rows, availW / ratio);

        const pageH = this.fitPageH * this.scale;
        const pageW = pageH * ratio;
        const stageH = rows * pageH;

        this.pageW = pageW;
        this.pageH = pageH;

        this._clampPan(w, h, pageW, stageH);

        const left = (w - pageW) / 2 + this.panX;
        const top = (h - stageH) / 2 + this.panY + this._offset(pageH);
        const topH = this.singlePage ? 0 : pageH;

        Object.assign(this.stage.style, {
            width: pageW + 'px',
            height: stageH + 'px',
            left: left + 'px',
            top: top + 'px',
        });

        this.axisY = topH;

        this._box(this.topSlot, 0, pageW, pageH);
        this.topSlot.style.display = this.singlePage ? 'none' : '';
        this._box(this.bottomSlot, topH, pageW, pageH);
        this._box(this.flipper, topH, pageW, pageH);
        this.flipper.style.transformOrigin = '50% 0';

        this.stage.style.perspective = pageH * 4 + 'px';
        this.stage.style.perspectiveOrigin = '50% ' + this.axisY + 'px';

        this.pagesArr.forEach((p) => p.setSize(pageW, pageH));
        this._setAngle(this.angle);
    }

    _offset(pageH) {
        if (this.singlePage) return 0;
        const s = this._flip && !this._flip.drag ? this._flip.target : this.sheet;
        const shift = pageH / 2;
        if (s === 0) return -shift;
        if (this.frontIndex(s) >= this.numPages) return shift;
        return 0;
    }

    _recenter() {
        if (this.singlePage) return;
        this.stage.classList.add('flipbook-calendar-moving');
        this._layout();
        clearTimeout(this._moveTimer);
        this._moveTimer = setTimeout(() => this.stage.classList.remove('flipbook-calendar-moving'), 450);
    }

    _box(el, top, w, h) {
        el.style.top = top + 'px';
        el.style.width = w + 'px';
        el.style.height = h + 'px';
    }

    _setAngle(a) {
        this.angle = a;
        if (!this._flip) return;
        const rad = (a * Math.PI) / 180;
        this.flipper.style.transform = 'translateZ(1px) rotateX(' + a + 'deg)';
        const lift = Math.sin(rad);
        this.frontShade.style.opacity = a < 90 ? 0.45 * (a / 90) : 0;
        this.backShade.style.opacity = a > 90 ? 0.35 * ((180 - a) / 90) : 0;
        if (this.singlePage) {
            this.flipper.style.opacity = a > 110 ? Math.max(0, 1 - (a - 110) / 60) : 1;
        } else {
            this.flipper.style.opacity = '';
        }
        this._setCast(lift, a);
    }

    _setCast(lift, a) {
        const under = a < 90 ? this.bottomShade : this.topShade;
        const other = under === this.bottomShade ? this.topShade : this.bottomShade;
        other.style.opacity = 0;
        if (!lift) {
            under.style.opacity = 0;
            return;
        }
        const far = a < 90 ? 1 - a / 90 : (a - 90) / 90;
        under.style.opacity = 0.28 * (1 - far);
    }

    _startFlip(dir, target, drag) {
        const s = this.sheet;
        if (dir > 0) {
            this._mount(this.front, this.frontIndex(s));
            this._mount(this.back, this.backIndex(target - 1));
            this._mount(this.bottomSlot, target <= this.maxSheet ? this.frontIndex(target) : -1);
        } else {
            this._mount(this.back, this.backIndex(s - 1));
            this._mount(this.front, this.frontIndex(target));
            this._mount(this.topSlot, target > 0 ? this.backIndex(target - 1) : -1);
        }
        this._flip = { dir: dir, target: target, drag: !!drag };
        this.flipper.style.display = '';
        this.flipping = true;
        this._setAngle(dir > 0 ? 0 : 180);
        if (!drag) this._recenter();
        this.main.turnPageStart && this.main.turnPageStart();
    }

    _settle() {
        const d = this._drag;
        this._drag = null;
        const commit = d.dir > 0 ? this.angle > 90 : this.angle < 90;
        this._animateTo(commit ? (d.dir > 0 ? 180 : 0) : d.dir > 0 ? 0 : 180, () => this._endFlip(commit));
    }

    _animateTo(to, done) {
        const from = this.angle;
        const dur = Math.max(120, (this.options.pageFlipDuration || 1) * 650 * (Math.abs(to - from) / 180));
        this._tween(from, to, dur, (a) => this._setAngle(a), done);
    }

    _endFlip(commit) {
        const f = this._flip;
        this._flip = null;
        this.flipping = false;
        this.flipper.style.transform = '';
        if (commit) this.sheet = f.target;
        this._mount(this.front, -1);
        this._mount(this.back, -1);
        this._showSheet(this.sheet);
        this._updateIndex();
        const next = this._queue.shift();
        if (next !== undefined) this._turnTo(next, false);
    }

    gutter(side) {
        const base = Math.max(0, Number(this.options.pageMiddleShadowSize) || 0) / 64;
        if (!base || this.singlePage) return null;
        const top = side === 'top';
        const depth = top ? this.sheet : this.numSheets - this.sheet + 1;
        const k = 1 - Math.exp(-Math.max(1, depth) / 12);
        return {
            w: base * (0.35 + 2.4 * k),
            s: top ? 0.13 * (0.5 + 1.2 * k) : -0.054 * (0.6 + 0.4 * k),
            c: 0.09 + 0.07 * k,
        };
    }

    _applyGutter(slot, g, dir) {
        const st = slot.style;
        if (!g) {
            st.setProperty('--fb-gutter-bg', 'none');
            return;
        }
        const dark = [];
        const light = [];
        const n = 14;
        for (let i = 0; i <= n; i++) {
            const t = (i / n) * (i / n);
            const soft = 0.45 * (1 - t) * (1 - t);
            const crease = 0.19 * Math.exp(-t / 0.035);
            const p = (t * 100).toFixed(1) + '%';
            dark.push('rgba(0,0,0,' + (Math.max(0, g.s) * soft + g.c * crease).toFixed(3) + ') ' + p);
            light.push('rgba(255,255,255,' + (Math.max(0, -g.s) * soft).toFixed(3) + ') ' + p);
        }
        st.setProperty('--fb-gutter-w', (g.w * 100).toFixed(2) + '%');
        st.setProperty(
            '--fb-gutter-bg',
            'linear-gradient(' + dir + ', ' + dark.join(', ') + '), linear-gradient(' + dir + ', ' + light.join(', ') + ')'
        );
    }

    _updateIndex() {
        this.rightIndex = this.singlePage ? this.sheet : 2 * this.sheet;
        this._applyGutter(this.topSlot, this.gutter('top'), 'to top');
        this._applyGutter(this.bottomSlot, this.gutter('bottom'), 'to bottom');
        if (this.hitNext) {
            this.hitNext.style.display = this.canFlipNext() ? '' : 'none';
            this.hitPrev.style.display = this.canFlipPrev() ? '' : 'none';
        }
        this.main.turnPageComplete();
    }

    _turnTo(target, instant) {
        target = Math.max(0, Math.min(this.maxSheet, target));
        if (target === this.sheet) return;
        if (this.flipping) {
            if (this._drag && this._flip && this._flip.drag) this._settle();
            this._queue = [target];
            return;
        }
        if (instant || !this.enabled) {
            this.sheet = target;
            this._layout();
            this._showSheet(target);
            this._updateIndex();
            return;
        }
        const dir = target > this.sheet ? 1 : -1;
        this._startFlip(dir, target);
        this._animateTo(dir > 0 ? 180 : 0, () => this._endFlip(true));
    }

    goToPage(value, instant) {
        if (!this.enabled && !instant) return;
        value = parseInt(value, 10);
        if (isNaN(value)) return;
        const index = Math.max(0, Math.min(this.numPages - 1, value - 1));
        const target = this.singlePage ? index : Math.floor((index + 1) / 2);
        this._turnTo(target, instant);
    }

    nextPage(instant) {
        this._turnTo(this.sheet + 1, instant);
    }

    prevPage(instant) {
        this._turnTo(this.sheet - 1, instant);
    }

    canFlipNext() {
        return this.sheet < this.maxSheet;
    }

    canFlipPrev() {
        return this.sheet > 0;
    }

    getCurrentPageNumber() {
        return this.singlePage ? this.sheet + 1 : super.getCurrentPageNumber();
    }

    _localY(e) {
        const t = (e.changedTouches && e.changedTouches[0]) || (e.touches && e.touches[0]) || e;
        const r = this.stage.getBoundingClientRect();
        return t.clientY - r.top - this.axisY;
    }

    onSwipe(e, phase, dx, dy, duration) {
        if (!this.enabled || this.options.pageDragDisabled) return;

        if (phase === 'start') {
            if (this._drag && this._flip && this._flip.drag) this._settle();
            this._drag = null;
            if (this.isZoomed()) {
                this._pan = { x: this.panX, y: this.panY };
                return;
            }
            this._pan = null;
            if (this.flipping || this._blocked(e.target)) return;
            const y = this._localY(e);
            this._drag = { y0: y, dir: 0 };
            return;
        }

        if (phase === 'move') {
            if (this._pan) {
                this.panX = this._pan.x + dx;
                this.panY = this._pan.y + dy;
                this._layout();
                return;
            }
            const d = this._drag;
            if (!d || Math.abs(dy) < 5) return;
            if (!d.dir) {
                let dir;
                if (this.singlePage) dir = dy < 0 ? 1 : -1;
                else dir = d.y0 > 0 ? 1 : -1;
                if ((dir > 0 && !this.canFlipNext()) || (dir < 0 && !this.canFlipPrev())) {
                    this._drag = null;
                    return;
                }
                if (this.singlePage && dir < 0) d.y0 = -this.pageH * 0.5;
                d.dir = dir;
                d.r = Math.max(this.pageH * 0.35, Math.abs(d.y0));
                this._startFlip(dir, this.sheet + dir, true);
            }
            const yNow = d.y0 + dy;
            const c = Math.max(-1, Math.min(1, yNow / d.r));
            this._setAngle((Math.acos(c) * 180) / Math.PI);
            return;
        }

        if (phase === 'end' || phase === 'cancel') {
            this._pan = null;
            const d = this._drag;
            this._drag = null;
            if (!d || !d.dir) return;
            const flick = duration && duration < 300 && Math.abs(dy) > 25;
            const forwardMotion = d.dir > 0 ? dy < 0 : dy > 0;
            let commit = d.dir > 0 ? this.angle > 90 : this.angle < 90;
            if (flick) commit = forwardMotion;
            if (phase === 'cancel' && !flick) commit = d.dir > 0 ? this.angle > 90 : this.angle < 90;
            const to = commit ? (d.dir > 0 ? 180 : 0) : d.dir > 0 ? 0 : 180;
            if (commit && this._flip) {
                this._flip.drag = false;
                this._recenter();
            }
            this._animateTo(to, () => this._endFlip(commit));
        }
    }


    destroy() {
        clearTimeout(this._moveTimer);
        super.destroy();
    }
};
