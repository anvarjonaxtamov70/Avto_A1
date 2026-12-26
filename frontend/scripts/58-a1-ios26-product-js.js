
/* ═══════════════════════════════════════════════════════════════════
   iOS 26 · Avto A1 — Tovar qo'shish / Tahrirlash (#addProductModal, #editModal)
   Eski funksiyalar (saqlash, yuklash, AI, ovoz, skaner) o'zgarmaydi —
   bu qatlam faqat ko'rinishni boshqaradi: segmentlar, flash kaliti,
   rasm plitkalari, jonli ko'rinish va kategoriya sanog'i.
   ═══════════════════════════════════════════════════════════════════ */
(function () {
    'use strict';
    var $ = function (id) { return document.getElementById(id); };
    var MODAL = { add: 'addProductModal', edit: 'editModal' };
    var hap = function (k) { try { if (typeof window._hap === 'function') window._hap(k || 'selection'); } catch (e) {} };
    var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
    var num = function (v) { return (typeof window.parsePrice === 'function') ? window.parsePrice(v) : (parseInt(String(v || '').replace(/[^\d]/g, ''), 10) || 0); };
    var fmt = function (n) { return String(Math.round(n || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ' '); };
    var urls = function (k) { try { return window.readImgUrls(k); } catch (e) { return []; } };
    var ph = function (t) { try { return window._brandPlaceholder(t); } catch (e) { return ''; } };
    var dirty = function () { window._formDirty = true; };
    var SV = function (d, w) { return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' + (w || 2) + '" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>'; };
    var IC = {
        x: SV('<path d="M7 7l10 10M17 7L7 17"/>', 2.8),
        star: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 3.2l2.6 5.5 6 .8-4.4 4.1 1.1 5.9L12 16.6l-5.3 2.9 1.1-5.9-4.4-4.1 6-.8z"/></svg>',
        flame: SV('<path d="M12 22c4.4 0 7-2.9 7-6.8 0-3.9-2.6-6.4-4.4-8.7-.4 2-1.4 3.2-2.6 3.8C12 7 10.6 4.3 8.4 2.5 8.6 6 5 8.7 5 14.9 5 19 7.6 22 12 22z"/>', 2.2),
        warn: SV('<path d="M12 3l9.5 17h-19z"/><path d="M12 10v4.5M12 17.5v.01"/>', 2.2)
    };

    /* ── Segment boshqaruvi (yashirin <select> bilan sinxron) ── */
    function syncSegs(k) {
        var m = $(MODAL[k]); if (!m) return;
        m.querySelectorAll('.tf-seg[data-for]').forEach(function (seg) {
            var sel = $(seg.getAttribute('data-for')); if (!sel) return;
            seg.querySelectorAll('button[data-v]').forEach(function (b) {
                var on = b.getAttribute('data-v') === sel.value;
                b.classList.toggle('on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false');
            });
        });
    }
    document.addEventListener('click', function (e) {
        var b = e.target.closest && e.target.closest('.tf-seg[data-for] button[data-v]'); if (!b) return;
        var seg = b.parentElement, sel = $(seg.getAttribute('data-for')); if (!sel) return;
        if (sel.value !== b.getAttribute('data-v')) {
            sel.value = b.getAttribute('data-v');
            sel.dispatchEvent(new Event('change', { bubbles: true }));
            dirty(); hap('selection');
        }
        var k = seg.closest('#editModal') ? 'edit' : 'add';
        syncSegs(k);
    });

    /* ── Qoldiq stepper ── */
    window.tfStep = function (id, d) {
        var i = $(id); if (!i) return;
        var v = Math.max(0, (parseInt(i.value, 10) || 0) + d);
        i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); hap('selection');
    };

    /* ── Flash chegirma kaliti ── */
    function flashEls(k) { return { card: $(k + '-tf-flash'), sw: $(k + '-tf-flash-sw'), fp: $(k + '-flash-price'), fh: $(k + '-flash-hours') }; }
    window.tfFlash = function (k, on) {
        var f = flashEls(k); if (!f.card) return;
        f.card.classList.toggle('on', !!on);
        if (on) {
            if (f.fh && !f.fh.value) f.fh.value = 24;
            setTimeout(function () { try { f.fp && f.fp.focus({ preventScroll: true }); } catch (e) {} }, 260);
        } else { if (f.fp) f.fp.value = ''; if (f.fh) f.fh.value = ''; }
        tfHoursSync(k); dirty(); hap('light');
        window.updateLivePreview && window.updateLivePreview(k);
    };
    window.tfHours = function (k, h) {
        var f = flashEls(k); if (!f.fh) return;
        f.fh.value = h; tfHoursSync(k); dirty(); hap('selection');
    };
    function tfHoursSync(k) {
        var f = flashEls(k), box = $(k + '-tf-hours'); if (!box || !f.fh) return;
        var v = parseFloat(String(f.fh.value).replace(',', '.')) || 0;
        box.querySelectorAll('.tf-pill').forEach(function (p) { p.classList.toggle('on', Number(p.getAttribute('data-h')) === v); });
    }
    window.tfHoursSync = tfHoursSync;
    function syncFlash(k) {
        var f = flashEls(k); if (!f.sw) return;
        var on = !!((f.fp && f.fp.value.trim()) || (f.fh && f.fh.value.trim()));
        f.sw.checked = on; f.card.classList.toggle('on', on); tfHoursSync(k);
    }

    /* ── Ishlab chiqarilgan joy — inline uslublarni olib tashlaymiz ── */
    var origSelectOrigin = window.selectOrigin;
    if (typeof origSelectOrigin === 'function' && !origSelectOrigin.__tf) {
        window.selectOrigin = function (el, type) {
            var r = origSelectOrigin.apply(this, arguments);
            var box = $(type + '-origin-chips');
            if (box && box.classList.contains('tf-seg')) box.querySelectorAll('.origin-chip').forEach(function (c) { c.removeAttribute('style'); });
            return r;
        };
        window.selectOrigin.__tf = 1;
    }

    /* ── Rasm plitkalari ── */
    function photosState(k) {
        var wrap = $(k + '-tf-photos'), box = $(k + '-img-previews'); if (!wrap || !box) return;
        var n = box.children.length;
        wrap.classList.toggle('is-empty', n === 0);
        wrap.classList.toggle('is-full', urls(k).length >= 3 && !box.querySelector('.up-prog'));
    }
    window.updateImgPreviews = function (k) {
        var list = urls(k), box = $(k + '-img-previews');
        if (box) {
            box.innerHTML = list.map(function (u, i) {
                var main = i === 0;
                return '<div class="tf-thumb' + (main ? ' is-main' : '') + '">' +
                    '<button type="button" class="tf-thumb-img" ' + (main ? 'aria-label="Asosiy rasm"' : 'onclick="setMainImg(\'' + k + '\',' + i + ')" aria-label="Asosiy qilish"') + '>' +
                    '<img src="' + esc(u) + '" alt="" loading="lazy" onerror="this.closest(\'.tf-thumb\').classList.add(\'is-bad\');this.src=window._brandPlaceholder(\'Xato\')"></button>' +
                    (main ? '<span class="tf-badge">' + IC.star + 'Asosiy</span>' : '<span class="tf-badge tf-badge-n">' + (i + 1) + '</span>') +
                    '<button type="button" class="tf-del" onclick="removeImg(\'' + k + '\',' + i + ')" aria-label="Rasmni o\u2018chirish">' + IC.x + '</button>' +
                    '</div>';
            }).join('');
        }
        if (k === 'add') window.a1Cover?.sync();
        photosState(k);
        if (typeof window.updateLivePreview === 'function') window.updateLivePreview(k);
    };
    ['add', 'edit'].forEach(function (k) {
        var box = $(k + '-img-previews');
        if (box && window.MutationObserver) new MutationObserver(function () { photosState(k); }).observe(box, { childList: true });
    });

    /* ── Jonli ko'rinish (mijoz kartasi) ── */
    window.updateLivePreview = function (k) {
        var box = $(k + '-live-preview'); if (!box) return;
        var v = function (id) { var e = $(k + '-' + id); return e ? e.value.trim() : ''; };
        var name = v('name'), price = num(v('price')), code = v('code'), img = (k === 'add' && window.a1Cover?.preview()) || urls(k)[0] || '';
        var fp = num(v('flash-price')), fh = parseFloat(String(v('flash-hours')).replace(',', '.')) || 0;
        if (!name && !price && !img) {
            box.innerHTML = '<div class="tf-pv-empty"><span>' + SV('<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>', 1.8) + '</span>Rasm, nom va narxni kiriting — mijozga qanday ko\u2018rinishi shu yerda chiqadi</div>';
            return;
        }
        var flashOk = fp > 0 && price > 0 && fp < price && fh > 0;
        var flashBad = fp > 0 && price > 0 && fp >= price;
        var pct = flashOk ? Math.round((1 - fp / price) * 100) : 0;
        var mainName = (name || 'Tovar nomi').split('\u00b7')[0].trim();
        box.innerHTML =
            '<div class="tf-pv">' +
                '<div class="tf-pv-img"><img src="' + esc(img || ph('Rasm')) + '" alt="" onerror="this.src=window._brandPlaceholder(\'Rasm\')">' +
                    (flashOk ? '<span class="tf-pv-pct">\u2212' + pct + '%</span>' : '') + '</div>' +
                '<div class="tf-pv-tx">' +
                    '<b' + (name ? '' : ' class="dim"') + '>' + esc(mainName) + '</b>' +
                    (code ? '<span class="tf-pv-code">' + esc(code) + '</span>' : '') +
                    '<div class="tf-pv-pr">' +
                        (flashOk ? '<strong class="hot">' + fmt(fp) + ' so\u2018m</strong><s>' + fmt(price) + '</s>' : '<strong>' + fmt(price) + ' so\u2018m</strong>') +
                    '</div>' +
                    (flashOk ? '<span class="tf-pv-timer">' + IC.flame + fmt(fh) + ' soat davomida</span>' : '') +
                    (flashBad ? '<span class="tf-pv-warn">' + IC.warn + 'Flash narx asl narxdan kam bo\u2018lishi kerak</span>' : '') +
                '</div>' +
            '</div>';
    };

    /* ── Kategoriya sanog'i ── */
    function syncCats(k) {
        var box = $(k + '-model-chips'), out = $(k + '-tf-catn'); if (!box || !out) return;
        var n = box.querySelectorAll('.model-chip.selected').length;
        out.textContent = box.querySelector('[data-val="aksessuar"].selected') ? 'Universal' : (n ? n + ' ta tanlandi' : '');
    }
    ['add', 'edit'].forEach(function (k) {
        var box = $(k + '-model-chips'); if (!box) return;
        box.addEventListener('click', function (e) {
            if (!e.target.closest('.model-chip')) return;
            setTimeout(function () { syncCats(k); }, 0); dirty(); hap('selection');
        });
    });

    /* ── Hammasini sinxronlash ── */
    var stripEmoji = function (s) { return String(s || '').replace(/[\u2600-\u27BF\uFE0F\u200D]|[\uD83C-\uDBFF][\uDC00-\uDFFF]/g, '').replace(/\s+/g, ' ').trim(); };
    function tidy(k) {
        // Kategoriya guruh nomlaridagi emoji (ba'zi qurilmalarda «▯» bo'lib chiqadi) olib tashlanadi
        document.querySelectorAll('#' + k + '-model-chips .apx-sub').forEach(function (h) { var t = stripEmoji(h.textContent); if (t !== h.textContent) h.textContent = t; });
        // Razmer qatorlari — qisqa, kesilmaydigan placeholderlar
        document.querySelectorAll('#' + MODAL[k] + ' .tf-sizes .size-input-row').forEach(function (r) {
            var a = r.querySelector('.size-name'), b = r.querySelector('.size-stock');
            if (a) a.setAttribute('placeholder', 'mas: 92.5'); if (b) b.setAttribute('placeholder', '0');
        });
    }
    function sync(k) {
        syncSegs(k); syncFlash(k); photosState(k); syncCats(k); tidy(k);
        var box = $(k + '-origin-chips'); if (box) box.querySelectorAll('.origin-chip').forEach(function (c) { c.removeAttribute('style'); });
    }
    function toTop(k) { var m = $(MODAL[k]); if (m) m.scrollTop = 0; }
    window.tfSync = sync;

    function wrap(name, after) {
        var f = window[name];
        if (typeof f !== 'function' || f.__tf) return;
        var w = function () { var r = f.apply(this, arguments); try { after.apply(this, arguments); } catch (e) {} return r; };
        w.__tf = 1; window[name] = w;
    }
    function install() {
        wrap('resetAddForm', function () { sync('add'); });
        wrap('fillAddFormFromProduct', function () { sync('add'); });
        wrap('openAddProduct', function () { sync('add'); toTop('add'); });
        wrap('cloneProductFromEdit', function () { sync('add'); toTop('add'); });
        wrap('addSizeField', function () { tidy('add'); });
        wrap('addEditSizeField', function () { tidy('edit'); });
        wrap('buildCatalog', function () { tidy('add'); tidy('edit'); });
        wrap('toggleProductTypeFields', function () { syncSegs('add'); });
        wrap('toggleEditProductTypeFields', function () { syncSegs('edit'); });
        wrap('openEditModal', function () {
            var idEl = $('edit-id'), id = idEl ? idEl.value : '';
            var list = (typeof productsDB !== 'undefined' && Array.isArray(productsDB)) ? productsDB : (window.productsDB || []);
            var p = list.find(function (x) { return String(x.id) === String(id); });
            // Birlik ilgari tahrirlashda yuklanmas edi — endi tovarniki tiklanadi
            var u = $('edit-unit'); if (u && p) u.value = p.unit === 'komplekt' ? 'komplekt' : 'dona';
            var sub = $('edit-tf-sub');
            if (sub) sub.textContent = p ? ((p.is_draft ? 'Qoralama' : 'Katalogda') + (p.code ? ' \u00b7 ' + p.code : '') + ' \u00b7 ID ' + p.id) : 'O\u2018zgartiring va saqlang';
            sync('edit'); toTop('edit');
            window._formDirty = false;
        });
    }
    install();
    window.addEventListener('load', function () { install(); sync('add'); sync('edit'); });
    sync('add'); sync('edit');
    try { window.updateLivePreview('add'); } catch (e) {}
})();































/* ── Android ilova (APK): kirish ekrani matni va belgisi ── */
(function () {
    if (!window.A1_APP) return;
    var ls = document.getElementById('login-screen'); if (!ls || ls.__a1app) return; ls.__a1app = 1;
    var brand = document.createElement('div'); brand.className = 'a1-app-brand';
    brand.innerHTML = '<i>A1</i><b>Avto A1<svg viewBox="0 0 24 24" aria-label="Rasmiy do\u2018kon"><path fill="currentColor" d="M12 1.5l2.6 1.9 3.2-.1 1 3 2.6 1.9-1 3.1 1 3.1-2.6 1.9-1 3-3.2-.1L12 22.5l-2.6-1.9-3.2.1-1-3-2.6-1.9 1-3.1-1-3.1 2.6-1.9 1-3 3.2.1z"/><path d="M7.8 12.3l2.8 2.8 5.6-5.8" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg></b><span>Ehtiyot qismlar do\u2018koni</span>';
    ls.insertBefore(brand, ls.firstChild);
    var t = ls.querySelector('.login-title'); if (t) t.textContent = 'Ro\u2018yxatdan o\u2018tish';
    var sub = ls.querySelector('.login-sub'); if (sub) sub.textContent = 'Ism va telefon raqamingizni kiriting \u2014 buyurtmalar, keshbek va yetkazib berish shu raqamga bog\u2018lanadi.';
    var btn = document.getElementById('login-submit-btn'); if (btn && !btn.dataset.busy) btn.textContent = 'Davom etish';
})();

// A1 product cover. Originals stay in the form until the product write.
(function () {
    'use strict';
    const panel = document.getElementById('a1-cover');
    if (!panel) return;
    const modal = document.getElementById('addProductModal');
    const name = document.getElementById('add-name');
    const picture = panel.querySelector('img'), status = panel.querySelector('small');
    const files = new Map();
    let auto = 'local', mode = 'local', key = '', ready = '', uploaded = '', revision = 0, timer, cancel;
    const source = () => window.readImgUrls('add')[0] || '';
    const title = () => name.value.trim().replace(/\s+/g, ' ');
    const identity = () => JSON.stringify([modal.dataset.addSession, source(), mode, title()]);
    const studioUrl = u => /^https:\/\/i\.ibb\.co\/[\w.-]+\/[\w.%+-]+$/i.test(u);
    function clear() {
        revision++;
        clearTimeout(timer);
        if (cancel) cancel();
        if (ready.startsWith('blob:')) URL.revokeObjectURL(ready);
        key = ready = uploaded = '';
        picture.hidden = true;
        picture.removeAttribute('src');
    }
    function show(url, message) {
        ready = url;
        picture.src = url;
        picture.hidden = false;
        status.textContent = message;
        window.updateLivePreview?.('add');
    }
    function image(src, remote = false) {
        return new Promise((resolve, reject) => {
            const el = new Image();
            if (remote) el.crossOrigin = 'anonymous';
            const timeout = setTimeout(() => { el.src = ''; reject(); }, 18000);
            el.onload = () => { clearTimeout(timeout); resolve(el); };
            el.onerror = () => { clearTimeout(timeout); reject(); };
            el.src = src;
        });
    }

    // Preserve the complete photograph when the edges aren't a neutral tabletop.
    function frame(img) {
        const w = img.naturalWidth, h = img.naturalHeight;
        const small = document.createElement('canvas');
        small.width = small.height = 128;
        const c = small.getContext('2d');
        c.drawImage(img,0,0,128,128);
        const px = c.getImageData(0,0,128,128).data;
        const row = new Uint16Array(128), col = new Uint16Array(128);
        for (let y=0; y<128; y++) for (let x=0; x<128; x++) {
            const i = 4*(128*y+x), r=px[i], g=px[i+1], b=px[i+2];
            if (px[i+3]>80 && (Math.max(r,g,b)-Math.min(r,g,b)>60 || Math.max(r,g,b)<62)) {
                row[y]++; col[x]++;
            }
        }
        // Only trim a dense, isolated rectangular package. Keep irregular parts intact.
        const rows = [], cols = [];
        for(let i=0;i<128;i++){
            if(row[i]>18) rows.push(i);
            if(col[i]>18) cols.push(i);
        }
        const full=[0,0,w,h];
        if(rows.length<24 || cols.length<24) return full;
        const l=cols[0], r=cols[cols.length-1], t=rows[0], b=rows[rows.length-1];
        if(l<4 || t<4 || r>123 || b>123) return full;
        if(rows.length<b-t || cols.length<r-l) return full;
        if(rows.some(y=>row[y]<(r-l)*.64) || cols.some(x=>col[x]<(b-t)*.67)) return full;
        const outside = row.reduce((n,v,i)=>n+(i<t-2 || i>b+2?v:0),0)
            + col.reduce((n,v,i)=>n+(i<l-2 || i>r+2?v:0),0);
        if(outside>100) return full;
        return [l*w/128,t*h/128,(r-l+1)*w/128,(b-t+1)*h/128];
    }
    function design(img, text) {
        const cv = document.createElement('canvas');
        cv.width = cv.height = 1080;
        const ctx = cv.getContext('2d');
        const crop = frame(img), [, , w,h] = crop;
        const wide = w/h>1.08;
        const glow = ctx.createRadialGradient(830,800,0,830,800,900);
        glow.addColorStop(0,'#68451d'); glow.addColorStop(.57,'#211b14'); glow.addColorStop(1,'#0b0b0c');
        ctx.fillStyle=glow; ctx.fillRect(0,0,1080,1080);
        const gold=ctx.createLinearGradient(0,40,0,130);
        gold.addColorStop(0,'#fff3c8'); gold.addColorStop(1,'#dfa33d');
        ctx.fillStyle=gold; ctx.textAlign='center'; ctx.font='italic 900 60px Arial,sans-serif';
        ctx.fillText('AVTO A1',540,103);
        ctx.beginPath(); ctx.moveTo(389,131); ctx.quadraticCurveTo(539,101,691,126);
        ctx.quadraticCurveTo(539,115,389,131); ctx.fill();
        const width=wide?950:450;
        let size=wide?81:88, lines;
        do {
            ctx.font='italic 900 '+size+'px Arial,sans-serif';
            lines=[''];
            for (const word of text.split(' ')) {
                const i=lines.length-1, next=(lines[i]+' '+word).trim();
                if (lines[i] && ctx.measureText(next).width>width) lines.push(word);
                else lines[i]=next;
            }
            if (lines.length*size*1.12 <= (wide?230:615) && lines.every(v=>ctx.measureText(v).width<=width)) break;
            size-=2;
        } while (size>=30);
        const step = Math.max(32,size)*1.12;
        const count=Math.min(lines.length,Math.floor((wide?230:615)/step));
        const x=wide?540:48, y=(wide?247:544)-(count-1)*step/2;
        ctx.textAlign=wide?'center':'left'; ctx.textBaseline='middle';
        for(let i=0;i<count;i++){
            ctx.fillStyle=i===count-1?'#f6c253':'#fffdf7';
            ctx.fillText(lines[i]+(i===count-1 && count<lines.length?'…':''),x,y+i*step,width);
        }
        const scale=Math.min((wide?946:495)/w,(wide?617:816)/h);
        const dw=w*scale,dh=h*scale,dx=(wide?540:786)-dw/2,dy=(wide?702:572)-dh/2;
        ctx.beginPath();
        if(ctx.roundRect) ctx.roundRect(dx,dy,dw,dh,32); else ctx.rect(dx,dy,dw,dh);
        ctx.shadowColor='#0009'; ctx.shadowBlur=36; ctx.shadowOffsetY=18;
        ctx.fillStyle='#171615'; ctx.fill(); ctx.shadowColor='transparent';
        ctx.strokeStyle='#dfb562'; ctx.lineWidth=4; ctx.stroke(); ctx.clip();
        ctx.imageSmoothingQuality='high';
        ctx.drawImage(img,...crop,dx,dy,dw,dh);
        return new Promise((resolve,reject)=>cv.toBlob(b=>b?resolve(b):reject(),'image/jpeg',.93));
    }
    function studio(url, text) {
        if (!studioUrl(url)) return Promise.reject(new Error('AI uchun avval galereyadan surat yuklang.'));
        return new Promise((resolve,reject)=>{
            const ref=db.ref('ai_admin_tasks').push();
            let done=false;
            const finish=(result,error)=>{
                if(done) return;
                done=true; clearTimeout(limit); cancel=null;
                ref.off('value',receive);
                ref.remove().catch(()=>{});
                if(result) resolve(result); else reject(new Error(error || 'AI javob bermadi. A1 dizaynni tanlang.'));
            };
            const receive=snap=>{
                const data=snap.val();
                if(data?.error) return finish(null, data.error==='not_configured'?'AI studiya ulanmagan. A1 dizayn bepul.':
                    data.error==='limit'?'AI limiti tugadi. A1 dizaynni tanlang.':'AI rasm tayyorlay olmadi. A1 dizaynni tanlang.');
                if(studioUrl(data?.cover_url)) finish(data.cover_url);
            };
            cancel=()=>finish();
            const limit=setTimeout(cancel,150000);
            ref.set({action:'product_cover',image_url:url,product_name:text,created_at:firebase.database.ServerValue.TIMESTAMP,needs_processing:true}).catch(()=>finish());
            ref.on('value',receive,()=>finish());
        });
    }
    async function render(id,url,text) {
        let object;
        try {
            if(mode==='studio'){
                const result=await studio(url,text);
                if(id!==revision) return;
                await image(result);
                if(id===revision) show(result,'AI rasmi • Qadoq, artikul va yozuvlarni tekshiring.');
                return;
            }
            const file=files.get(url);
            if(file) object=URL.createObjectURL(file);
            let img;
            try { img=await image(object || url,!object); }
            catch(err) {
                if(!object || id!==revision) throw err;
                img=await image(url,true);
            }
            if(id!==revision) return;
            const blob=await design(img,text);
            if(id===revision) show(URL.createObjectURL(blob),'A1 dizayn • Asosiy rasm tayyor');
        } catch(e) {
            if(id!==revision) return;
            if(mode==='studio') auto='local';
            status.textContent=mode==='studio' && e?.message?.startsWith('AI') ? e.message :
                'Rasm tayyorlanmadi. Asl rasmni tanlang yoki qayta yuklang.';
            key='';
        } finally { if(object) URL.revokeObjectURL(object); }
    }
    function sync() {
        const url=source(), next=identity();
        for (const k of files.keys()) if(!window.readImgUrls('add').includes(k)) files.delete(k);
        if(next===key) return;
        clear(); key=next;
        panel.hidden=!url;
        if(!url) return;
        panel.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.mode===mode)));
        if(mode==='original') return show(url,'Asl rasm saqlanadi');
        const text=title();
        if(!text) { status.textContent='Tovar nomini kiriting — reklama avtomatik tayyorlanadi.'; return; }
        if(mode==='studio' && document.activeElement===name) {
            key=''; status.textContent='Nomni kiritib bo‘lgach, keyingi maydonga o‘ting.'; return;
        }
        status.textContent=mode==='studio'?'AI suratni tahrirlayapti…':'A1 dizayn tayyorlanmoqda…';
        const id=revision;
        timer=setTimeout(()=>render(id,url,text),mode==='studio'?800:260);
    }
    panel.querySelectorAll('button').forEach(b=>b.onclick=()=>{
        if(b.dataset.mode==='studio' && mode!=='studio' &&
            !confirm('AI studiya surat va nomni OpenAI xizmatiga yuboradi. Har bir yangi asosiy rasm uchun API xarajati bo‘lishi mumkin. Shu seansda avtomatik ishlatilsinmi?')) return;
        mode=b.dataset.mode;
        auto=mode==='studio'?'studio':'local';
        sync();
    });
    name.addEventListener('input',sync);
    name.addEventListener('blur',()=>{ if(mode==='studio' && !key) sync(); });
    new MutationObserver(()=>{
        if(modal.style.display==='none') clear();
        else if(!key) sync();
    }).observe(modal,{attributes:true,attributeFilter:['style']});
    window.a1Cover={
        remember:(url,file)=>files.set(url,file), sync,
        preview:()=>key===identity()?ready:'',
        clone(){ mode='original'; },
        reset(){ mode=auto; clear(); files.clear(); delete modal.dataset.uploading; panel.hidden=true; },
        async apply(product,current){
            if(mode==='original') return current();
            if(!key || key!==identity()) sync();
            if(!ready || key!==identity() || product.img!==source()){
                showToast('Reklama tayyorligini tekshiring yoki Asl rasmni tanlang.', 'warning');
                return false;
            }
            const id=revision;
            let cover=ready;
            if(mode==='local' && !uploaded){
                try {
                    const blob=await (await fetch(ready)).blob();
                    const file=new File([blob],'avto-a1.jpg',{type:'image/jpeg'});
                    let deadline;
                    try {
                        cover=await Promise.race([window.uploadFileWithProgress(file,()=>{}),
                            new Promise((_,reject)=>{deadline=setTimeout(reject,45000);})]);
                    } finally { clearTimeout(deadline); }
                    if(id===revision) uploaded=cover;
                } catch(e) { showToast('Reklama yuklanmadi. Asl rasm saqlanib turibdi.','warning'); return false; }
            } else if(uploaded) cover=uploaded;
            if(id!==revision || !current() || key!==identity()) return false;
            product.originalImage=product.img;
            product.img=cover;
            product.images=product.images.length<3 ? [cover,...product.images] : [cover,...product.images.slice(1)];
            return true;
        }
    };
})();
