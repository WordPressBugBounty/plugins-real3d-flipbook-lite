'use strict';

FLIPBOOK.BookStack = class extends FLIPBOOK.BookFlat {
    constructor(el, wrapper, main, options) {
        super(el, wrapper, main, options, 'stack');

        this.singlePage = true;
        this.numSheets = this.numPages;
        this.state = 0;
        this.depth = 3;
        this.overview = false;
        this._turn = null;
        this._drag = null;
        this._queue = [];

        this.cards = this.pagesArr.map((page, i) => {
            const card = this._div('flipbook-stack-card', this.stage);
            card._index = i;
            card._tilt = (((i * 37) % 9) - 4) * 0.7;
            card.style.visibility = 'hidden';
            return card;
        });

        this._layout();
        this._updateIndex();
    }

    _layout() {
        const w = this.wrapper.clientWidth;
        const h = this.wrapper.clientHeight;
        if (!w || !h) return;

        const ratio = this.options.pageWidth / this.options.pageHeight;
        const pad = Math.max(12, Math.min(w, h) * 0.04);
        const availW = Math.max(1, w - 2 * pad);
        const availH = Math.max(1, h - 2 * pad);

        this.fitPageH = Math.min(availH / 1.1, availW / ratio);
        this.pageH = this.fitPageH * this.scale;
        this.pageW = this.pageH * ratio;
        this.step = Math.max(6, this.pageH * 0.025);

        this._clampPan(w, h, this.pageW, this.pageH);
        this.cx = w / 2 + this.panX;
        this.cy = h / 2 + this.panY - (this.depth * this.step) / 2;

        Object.assign(this.stage.style, { width: w + 'px', height: h + 'px' });
        this.cards.forEach((c) => {
            c.style.width = this.pageW + 'px';
            c.style.height = this.pageH + 'px';
        });
        this.pagesArr.forEach((p) => p.setSize(this.pageW, this.pageH));
        this._render();
    }

    _place(card, x, y, rot, scale, opacity, z) {
        card.style.transform =
            'translate(' + (this.cx - this.pageW / 2 + x) + 'px,' + (this.cy - this.pageH / 2 + y) + 'px) rotate(' + rot + 'deg) scale(' + scale + ')';
        card.style.opacity = opacity;
        card.style.zIndex = z;
    }

    _render() {
        if (!this.cards || !this.pageW) return;
        if (this.overview) return this._renderFan();

        const s = this.state;
        const t = this._turn;
        const p = t ? t.p : 0;
        const away = this.wrapper.clientWidth / 2 + this.pageW;
        const lift = t && t.dir > 0 ? p : 0;
        const sink = t && t.dir < 0 ? p : 0;

        this.cards.forEach((card, i) => {
            let d = i - s;
            let show = d >= 0 && d <= this.depth;
            if (t && t.dir > 0 && d === this.depth + 1) show = true;
            if (t && t.dir < 0 && d === -1) show = true;

            if (show && d === 0 && t && t.dir > 0) {
                this._place(card, -away * p, this.pageH * 0.04 * p, -18 * p, 1, 1, 200);
            } else if (show && d === -1) {
                this._place(card, -away * (1 - p), this.pageH * 0.04 * (1 - p), -18 * (1 - p), 1, 1, 200);
            } else if (show) {
                const dd = Math.max(0, d - lift + sink);
                const tilt = card._tilt * Math.min(1, dd);
                const op = dd > this.depth ? Math.max(0, 1 - (dd - this.depth)) : 1;
                this._place(card, 0, dd * this.step, tilt, 1 - dd * 0.03, op, 100 - d);
            }
            this._setVisible(card, show);
        });
    }

    _renderFan() {
        const n = this.numPages;
        const w = this.wrapper.clientWidth;
        const h = this.wrapper.clientHeight;
        const ch = Math.min(h * 0.38, (w * 0.3 * this.pageH) / this.pageW);
        const k = ch / this.pageH;
        const cw = this.pageW * k;
        const R = ch * 1.3;
        const reach = R + ch / 2;
        const half = (Math.asin(Math.max(0.1, Math.min(1, (w * 0.46 - cw / 2) / reach))) * 180) / Math.PI;
        const spread = Math.min(2 * Math.min(70, half), Math.max(20, n * 10));
        const step = n > 1 ? spread / (n - 1) : 0;
        const py = h / 2 + (reach + reach * Math.cos((spread * Math.PI) / 360)) / 2;
        this.cards.forEach((card, i) => {
            const a = n > 1 ? -spread / 2 + step * i : 0;
            const r = (a * Math.PI) / 180;
            const x = w / 2 + reach * Math.sin(r);
            const y = py - reach * Math.cos(r);
            card.style.transform =
                'translate(' + (x - this.pageW / 2) + 'px,' + (y - this.pageH / 2) + 'px) rotate(' + a + 'deg) scale(' + k + ')';
            card.style.opacity = 1;
            card.style.zIndex = i + 1;
            this._setVisible(card, true);
        });
    }

    _setVisible(card, on) {
        const page = this.pagesArr[card._index];
        if (on) {
            if (page.wrapper.parentNode !== card) card.appendChild(page.wrapper);
            card.style.visibility = '';
            if (!page.mounted) page.show();
        } else {
            card.style.visibility = 'hidden';
            if (page.mounted) page.hide();
        }
    }

    _updateIndex() {
        this.rightIndex = this.state;
        this._render();
        for (let i = this.state - 1; i <= this.state + this.depth + 1; i++) {
            const p = this._page(i);
            if (p) p.prefetch();
        }
        this._unloadFar(this.state);
        this.main.turnPageComplete();
    }

    _start(dir, drag) {
        this._turn = { dir: dir, p: 0, drag: !!drag };
        this.flipping = true;
        this.main.turnPageStart && this.main.turnPageStart();
        this._render();
    }

    _finish(commit) {
        const t = this._turn;
        this._turn = null;
        this.flipping = false;
        if (commit) this.state += t.dir;
        this._updateIndex();
        const next = this._queue.shift();
        if (next !== undefined) this._turnTo(next, false);
    }

    _animate(to, done) {
        const t = this._turn;
        const dur = Math.max(140, (this.options.pageFlipDuration || 1) * 550 * Math.abs(to - t.p));
        this._tween(t.p, to, dur, (v) => {
            t.p = v;
            this._render();
        }, done);
    }

    _turnTo(target, instant) {
        target = Math.max(0, Math.min(this.numPages - 1, target));
        if (target === this.state) return;
        if (this.flipping) {
            if (!this._drag) this._queue = [target];
            return;
        }
        if (this.overview) this._setOverview(false);
        if (instant || !this.enabled) {
            this.state = target;
            this._updateIndex();
            return;
        }
        const dir = target > this.state ? 1 : -1;
        if (Math.abs(target - this.state) > 1) {
            this.state = target - dir;
            this._render();
        }
        this._start(dir);
        this._animate(1, () => this._finish(true));
    }

    goToPage(value, instant) {
        if (!this.enabled && !instant) return;
        value = parseInt(value, 10);
        if (isNaN(value)) return;
        this._turnTo(value - 1, instant);
    }

    nextPage(instant) {
        this._turnTo(this.state + 1, instant);
    }

    prevPage(instant) {
        this._turnTo(this.state - 1, instant);
    }

    canFlipNext() {
        return this.state < this.numPages - 1;
    }

    canFlipPrev() {
        return this.state > 0;
    }

    getCurrentPageNumber() {
        return this.state + 1;
    }

    toggleOverview() {
        this._setOverview(!this.overview);
    }

    _setOverview(on) {
        if (on === this.overview || this.flipping) return;
        this.stage.classList.add('flipbook-stack-moving');
        this.overview = on;
        this._render();
        clearTimeout(this._moveTimer);
        this._moveTimer = setTimeout(() => this.stage.classList.remove('flipbook-stack-moving'), 650);
    }

    _onClick(e) {
        if (!this.enabled || this.main._swipeMoved || !this.overview) return;
        const card = e.target.closest && e.target.closest('.flipbook-stack-card');
        if (!card) return;
        e.preventDefault();
        this._setOverview(false);
        this._turnTo(card._index, true);
    }

    onSwipe(e, phase, dx, dy, duration) {
        if (!this.enabled || this.options.pageDragDisabled || this.overview) return;

        if (phase === 'start') {
            this._drag = null;
            if (this.isZoomed()) {
                this._pan = { x: this.panX, y: this.panY };
                return;
            }
            this._pan = null;
            if (this.flipping || this._blocked(e.target)) return;
            this._drag = { dir: 0 };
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
            if (!d || Math.abs(dx) < 5) return;
            if (!d.dir) {
                const dir = dx < 0 ? 1 : -1;
                if ((dir > 0 && !this.canFlipNext()) || (dir < 0 && !this.canFlipPrev())) {
                    this._drag = null;
                    return;
                }
                d.dir = dir;
                this._start(dir, true);
            }
            this._turn.p = Math.max(0, Math.min(1, (-d.dir * dx) / (this.pageW * 0.9)));
            this._render();
            return;
        }

        if (phase === 'end' || phase === 'cancel') {
            this._pan = null;
            const d = this._drag;
            this._drag = null;
            if (!d || !d.dir || !this._turn) return;
            const flick = duration && duration < 300 && Math.abs(dx) > 25;
            const commit = flick ? -d.dir * dx > 0 : this._turn.p > 0.35;
            this._animate(commit ? 1 : 0, () => this._finish(commit));
        }
    }

    destroy() {
        clearTimeout(this._moveTimer);
        super.destroy();
    }
};
