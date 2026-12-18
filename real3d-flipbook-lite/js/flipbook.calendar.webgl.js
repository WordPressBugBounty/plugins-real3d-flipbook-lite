'use strict';

FLIPBOOK.BookCalendarWebGL = class extends FLIPBOOK.BookCalendar {
    constructor(el, wrapper, main, options) {
        super(el, wrapper, main, options);
        this._glTick = this._glTick.bind(this);
        this._texCache = new Map();
        try {
            this._initGL();
        } catch (e) {
            this._disposeGL();
        }
        if (this.gl) wrapper.classList.add('flipbook-calendar-webgl');
    }

    _initGL() {
        const canvas = document.createElement('canvas');
        canvas.className = 'flipbook-calendar-gl';
        const gl = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, alpha: true });
        gl.setClearColor(0x000000, 0);
        gl.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
        this.el.appendChild(canvas);
        this.canvas = canvas;
        this.gl = gl;

        this.scene = new THREE.Scene();
        this.camera = new THREE.PerspectiveCamera(30, 1, 1, 1000);
        this.scene.add(new THREE.AmbientLight(0xffffff, 0.6));
        const light = new THREE.DirectionalLight(0xffffff, 0.4);
        light.position.set(0, 0, 1);
        this.scene.add(light);

        this.cols = 16;
        this.rows = 40;
        const nc = this.cols + 1;
        const nr = this.rows + 1;
        const pos = new THREE.BufferAttribute(new Float32Array(nc * nr * 3), 3);
        const nrm = new THREE.BufferAttribute(new Float32Array(nc * nr * 3), 3);
        const uvF = new Float32Array(nc * nr * 2);
        const uvB = new Float32Array(nc * nr * 2);
        const index = [];
        for (let i = 0; i < nr; i++) {
            for (let j = 0; j < nc; j++) {
                const k = i * nc + j;
                const u = j / this.cols;
                const v = i / this.rows;
                uvF.set([u, 1 - v], k * 2);
                uvB.set([u, v], k * 2);
                if (i < this.rows && j < this.cols) index.push(k, k + nc, k + 1, k + 1, k + nc, k + nc + 1);
            }
        }
        const geo = (uv) => {
            const g = new THREE.BufferGeometry();
            g.setIndex(index);
            g.setAttribute('position', pos);
            g.setAttribute('normal', nrm);
            g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
            return g;
        };
        this.geoF = geo(uvF);
        this.geoB = geo(uvB);
        this.posAttr = pos;

        this.white = new THREE.DataTexture(new Uint8Array([255, 255, 255]), 1, 1, THREE.RGBFormat);
        this.white.needsUpdate = true;
        const mat = (side, hingeAtZero) => {
            const m = new THREE.MeshLambertMaterial({ map: this.white, side: side, transparent: this.singlePage });
            m.userData.gutter = { value: new THREE.Vector4(0, 0, 0, hingeAtZero) };
            m.onBeforeCompile = (shader) => {
                shader.uniforms.uGutter = m.userData.gutter;
                shader.fragmentShader = shader.fragmentShader
                    .replace('#include <common>', '#include <common>\nuniform vec4 uGutter;')
                    .replace(
                        '#include <map_fragment>',
                        [
                            '#include <map_fragment>',
                            'float fbD = mix(1.0 - vUv.y, vUv.y, uGutter.w);',
                            'float fbT = clamp(fbD / max(uGutter.x, 0.0001), 0.0, 1.0);',
                            'float fbSoft = 0.45 * (1.0 - fbT) * (1.0 - fbT);',
                            'float fbCrease = 0.19 * exp(-fbT / 0.035);',
                            'float fbLight = max(-uGutter.y, 0.0) * fbSoft;',
                            'diffuseColor.rgb *= 1.0 - max(uGutter.y, 0.0) * fbSoft - uGutter.z * fbCrease;',
                            'diffuseColor.rgb = diffuseColor.rgb * (1.0 - fbLight) + fbLight;',
                        ].join('\n')
                    );
            };
            return m;
        };
        this.matF = mat(THREE.FrontSide, 0);
        this.matB = mat(THREE.BackSide, 1);
        this.meshF = new THREE.Mesh(this.geoF, this.matF);
        this.meshB = new THREE.Mesh(this.geoB, this.matB);
        this.meshF.frustumCulled = false;
        this.meshB.frustumCulled = false;
        this.scene.add(this.meshF, this.meshB);

        this._resetBend();
        this.canvas.style.display = 'none';
    }

    _slotPage(slot) {
        const c = Array.from(slot.children).find((el) => el._flatPage);
        return c ? c._flatPage : null;
    }

    _texFor(page) {
        if (!page) return this.white;
        const src = page.bgImg || page._thumb;
        if (!src || !(src.naturalWidth || (src.tagName === 'CANVAS' && src.width))) return this.white;
        const hit = this._texCache.get(page.index);
        if (hit && hit.src === src) return hit.tex;
        if (hit) hit.tex.dispose();
        const tex = new THREE.Texture(src);
        tex.minFilter = THREE.LinearFilter;
        tex.generateMipmaps = false;
        const w = parseFloat(src.style.width) / 100 || 1;
        const left = -(parseFloat(src.style.left) || 0) / 100;
        tex.repeat.set(1 / w, 1);
        tex.offset.set(left / w, 0);
        tex.needsUpdate = true;
        this._texCache.set(page.index, { src: src, tex: tex });
        return tex;
    }

    _trimTextures(keep) {
        this._texCache.forEach((e, i) => {
            if (keep.indexOf(i) === -1) {
                e.tex.dispose();
                this._texCache.delete(i);
            }
        });
    }

    _resetBend() {
        this.force = 0;
        this.offset = 0;
        this.tilt = 0;
        this._last = null;
        this._phase = null;
        this._dragScale = null;
        this._fingerBend = false;
    }

    _opt(name, def) {
        const v = this.options[name];
        return v == null ? def : v;
    }

    _hard() {
        return this._opt('pageHardness', 2) || 2;
    }

    _unit() {
        const f = 1.35 / Math.pow(this._hard(), 1.5);
        return this._flip && this._flip.dir < 0 ? -f : f;
    }

    _travel(a) {
        return this._flip && this._flip.dir < 0 ? Math.PI - a : a;
    }

    _maxWrap(theta) {
        let t = FLIPBOOK.calendarWrapLimit;
        if (!t) {
            const depth = (th, A) => {
                let sum = 0;
                for (let i = 0; i < 16; i++) sum += Math.sin(th - (A * (i + 0.5)) / 16);
                return sum;
            };
            t = FLIPBOOK.calendarWrapLimit = new Float64Array(49);
            for (let j = 0; j <= 48; j++) {
                const th = (Math.PI * j) / 48;
                let lo = 0;
                let hi = 2 * Math.PI;
                for (let k = 1; k <= 240; k++) {
                    const A = (2 * Math.PI * k) / 240;
                    if (depth(th, A) < 0) {
                        lo = (2 * Math.PI * (k - 1)) / 240;
                        hi = A;
                        break;
                    }
                }
                for (let it = 0; it < 20; it++) {
                    const mid = 0.5 * (lo + hi);
                    if (depth(th, mid) >= 0) lo = mid;
                    else hi = mid;
                }
                t[j] = lo;
            }
        }
        const x = (Math.min(Math.abs(theta), Math.PI) / Math.PI) * 48;
        const i = Math.min(47, Math.floor(x));
        return t[i] + (t[i + 1] - t[i]) * (x - i);
    }

    onSwipe(e, phase, dx, dy, duration) {
        if (this.gl && phase === 'start') {
            const p = (e.touches && e.touches[0]) || e;
            const r = this.stage.getBoundingClientRect();
            const m = Math.max(Math.abs(this._opt('pageFlipAngleMin', -20)), Math.abs(this._opt('pageFlipAngleMax', 20)));
            const x = r.width && p.clientX != null ? (p.clientX - r.left) / r.width - 0.5 : 0;
            this._grabTilt = this.options.pageFlipAngle ? Math.max(-0.5, Math.min(0.5, x)) * 2 * m : 0;
        }
        super.onSwipe(e, phase, dx, dy, duration);
    }

    _startFlip(dir, target, drag) {
        super._startFlip(dir, target, drag);
        if (!this.gl) return;
        this._stopAnim();
        this._resetBend();
        this.tilt = drag ? ((this._grabTilt || 0) * Math.PI) / 180 : 0;
        this.canvas.style.display = '';
        this.flipper.style.opacity = 0;
        this._kick();
    }

    _animateTo(to, done) {
        if (!this.gl || !this._flip) return super._animateTo(to, done);
        this._stopAnim();
        const h = this._hard();
        const dur = this.options.pageFlipDuration || 1;
        const from = this.angle;
        const span = Math.abs(to - from) / 180;
        const finger = this._fingerBend;
        this._fingerBend = false;
        const base = this._opt('pageBendInFactor', 2) * dur * 300 * Math.pow(h, 0.25) * (1 + h / 30);
        this._rotRef = base;
        const time1 = Math.max(60, base * Math.pow(span, finger ? 0.3 : 0.5));
        const slow = Math.min(1, this._opt('pageBendInEndSlow', 0));
        const ease = (t) => t * (1 - slow) + (0.5 - 0.5 * Math.cos(Math.PI * t)) * slow;
        this._phase = 'in';
        this._anim(time1, ease, (k) => this._setAngle(from + (to - from) * k), () => {
            const f0 = this.force;
            const o0 = this.offset;
            const time2 = this._opt('pageBendOutFactor', 1.1) * dur * Math.sqrt(Math.abs(f0)) * 800;
            this._phase = 'out';
            if (time2 < 16) {
                this._phase = null;
                done();
                return;
            }
            const out = (t) => Math.sin((t * Math.PI) / 2);
            this._anim(time2, out, (k) => {
                this.force = f0 * (1 - k);
                this.offset = o0 + (1 - o0) * k;
                this._kick();
            }, () => {
                this._phase = null;
                done();
            });
        });
    }

    _anim(time, ease, step, done) {
        const t0 = performance.now();
        const tick = (now) => {
            const t = Math.min(1, (now - t0) / time);
            step(ease(t));
            if (t < 1) this._animRaf = requestAnimationFrame(tick);
            else {
                this._animRaf = 0;
                done();
            }
        };
        this._animRaf = requestAnimationFrame(tick);
    }

    _stopAnim() {
        cancelAnimationFrame(this._animRaf);
        this._animRaf = 0;
    }

    _endFlip(commit) {
        if (this.gl) {
            this._stopAnim();
            this.canvas.style.display = 'none';
            this.flipper.style.opacity = '';
            cancelAnimationFrame(this._glRaf);
            this._glRaf = 0;
            this._resetBend();
        }
        super._endFlip(commit);
        if (this.gl) {
            const s = this.sheet;
            const keep = [];
            for (let t = s - 1; t <= s + 1; t++) keep.push(this.frontIndex(t), this.backIndex(t - 1));
            this._trimTextures(keep);
        }
    }

    _setAngle(a) {
        super._setAngle(a);
        if (!this.gl || !this._flip) return;
        this.flipper.style.opacity = 0;
        this._kick();
    }

    _kick() {
        if (!this._glRaf) this._glRaf = requestAnimationFrame(this._glTick);
    }

    _glTick(now) {
        this._glRaf = 0;
        if (!this.gl || !this._flip) return;
        const last = this._last;
        const dt = last ? Math.min(100, Math.max(1, now - last.t)) : 16;
        let a = (this.angle * Math.PI) / 180;
        let travel = this._travel(a);
        const unit = this._unit();
        const dragging = !!(this._drag && this._drag.dir && this._flip.drag);

        if (dragging) {
            this._fingerBend = true;
            const knee = ((this._opt('pageLiftKnee', 20) * Math.PI) / 180) || 0.0001;
            let lift = 0;
            if (travel < knee) {
                let sK = travel / knee;
                sK = sK * sK * (3 - 2 * sK);
                const out = travel * sK;
                lift = (travel - out) / knee;
                travel = out;
                a = this._flip.dir < 0 ? Math.PI - travel : travel;
            }
            const kFast = 1 - Math.exp(-dt / 60);
            const g0 = this._opt('pageGravity', 1);
            const vTarget = 1 + (-Math.cos(travel) - 1) * g0;
            this._dragScale = this._dragScale == null ? vTarget : this._dragScale + (vTarget - this._dragScale) * kFast;
            let f = unit * Math.sin((travel / Math.PI) * Math.PI * 0.5) * this._dragScale;
            f += -unit * this._opt('pageLiftBend', 0.7) * lift;
            this.force = f;
        } else if (this._phase === 'in') {
            const w = last ? Math.abs(travel - last.travel) / dt : 0;
            const wRef = Math.PI / (this._rotRef || 600);
            const tau = (this._opt('pageBendResponse', 400) * Math.sqrt(this._hard())) / 2;
            const target = unit * Math.min(1.2, w / wRef);
            let tauEff = tau;
            if (Math.abs(this.force) > Math.abs(target) || this.force * unit < 0) {
                tauEff = tau * (1 + this._opt('pageBendInForceFactor', 2));
            }
            this.force += (target - this.force) * (1 - Math.exp(-dt / tauEff));
        }
        this._last = { t: now, travel: travel };

        const trailing = this.force * unit > 0;
        const cap = (0.92 * this._maxWrap(trailing ? travel : Math.PI - travel)) / Math.PI;
        const f = Math.max(-cap, Math.min(cap, this.force));
        this._render(a, Math.abs(f) < 0.0001 ? 0 : f);
        this._glRaf = requestAnimationFrame(this._glTick);
    }

    _shape(a, f) {
        const W = this.pageW;
        const H = this.pageH;
        const nc = this.cols + 1;
        const P = this.posAttr.array;
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        const ct = Math.cos(this.tilt);
        const st = Math.sin(this.tilt);
        const pv = st >= 0 ? W / 2 : -W / 2;
        const off = f ? this.offset : 1;
        const k = f ? H / (Math.PI * f) : 0;
        for (let i = 0; i <= this.rows; i++) {
            const u0 = (H * i) / this.rows;
            for (let j = 0; j <= this.cols; j++) {
                const v0 = -W / 2 + (W * j) / this.cols;
                let u = u0;
                let v = v0;
                let z = 0;
                const rv = v0 - pv;
                const rn = u0 * ct + rv * st;
                const rat = rn / H;
                if (f && rat > off) {
                    const ang = ((rat - off) * H) / k;
                    const nOff = H * off + k * Math.sin(ang);
                    const rd = -u0 * st + rv * ct;
                    u = -rd * st + nOff * ct;
                    v = pv + rd * ct + nOff * st;
                    z = k * (Math.cos(ang) - 1);
                }
                const o = (i * nc + j) * 3;
                P[o] = v;
                P[o + 1] = -u * ca + z * sa;
                P[o + 2] = u * sa + z * ca;
            }
        }
        this.posAttr.needsUpdate = true;
        this.geoF.computeVertexNormals();
    }

    _render(a, f) {
        const er = this.el.getBoundingClientRect();
        const sr = this.stage.getBoundingClientRect();
        const cw = Math.round(er.width);
        const ch = Math.round(er.height);
        if (!cw || !ch || !this.pageH) return;
        if (cw !== this._cw || ch !== this._ch) {
            this._cw = cw;
            this._ch = ch;
            this.gl.setSize(cw, ch);
        }

        const ox = sr.left - er.left + sr.width / 2;
        const oy = sr.top - er.top + this.axisY;
        const D = this.pageH * 4;
        const fw = 2 * Math.max(ox, cw - ox, 1);
        const fh = 2 * Math.max(oy, ch - oy, 1);
        const cam = this.camera;
        cam.fov = (2 * Math.atan(fh / 2 / D) * 180) / Math.PI;
        cam.aspect = fw / fh;
        cam.near = D * 0.05;
        cam.far = D * 3;
        cam.position.set(0, 0, D);
        cam.setViewOffset(fw, fh, fw / 2 - ox, fh / 2 - oy, cw, ch);
        cam.updateProjectionMatrix();

        this._setGutter(this.matF, this.gutter('bottom'));
        this._setGutter(this.matB, this.gutter('top'));
        this.matF.map = this._texFor(this._slotPage(this.front));
        this.matB.map = this._texFor(this._slotPage(this.back));
        if (this.singlePage) {
            const deg = (a * 180) / Math.PI;
            const op = deg > 110 ? Math.max(0, 1 - (deg - 110) / 60) : 1;
            this.matF.opacity = op;
            this.matB.opacity = op;
        }

        this._shape(a, f);
        this.gl.render(this.scene, cam);
    }

    _setGutter(mat, g) {
        const v = mat.userData.gutter.value;
        if (g) v.set(g.w, g.s, g.c, v.w);
        else v.set(0, 0, 0, v.w);
    }

    _disposeGL() {
        this._stopAnim();
        cancelAnimationFrame(this._glRaf);
        this._glRaf = 0;
        if (this._texCache) this._trimTextures([]);
        [this.geoF, this.geoB, this.matF, this.matB, this.white].forEach((o) => o && o.dispose());
        if (this.gl) {
            this.gl.dispose();
            this.gl = null;
        }
        if (this.canvas && this.canvas.parentNode) this.canvas.parentNode.removeChild(this.canvas);
        this.canvas = null;
    }

    destroy() {
        this._disposeGL();
        super.destroy();
    }
};
