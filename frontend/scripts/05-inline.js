
    window._catalogCache = (function () {
        var KEY = 'avto_catalog_v1';
        var MAX_AGE = 24 * 3600 * 1000;   // 1 kundan eski keshni ishlatmaymiz
        var MAX_BYTES = 900 * 1024;       // localStorage limitini to'ldirib qo'ymaymiz
        function clear() { try { localStorage.removeItem(KEY); } catch (e) {} }
        function validItem(item) { return !!item && typeof item === 'object' && !Array.isArray(item); }
        return {
            /** Saqlangan katalogni qaytaradi (yo'q/eskirgan/buzilgan bo'lsa null). */
            read: function () {
                try {
                    var raw = localStorage.getItem(KEY);
                    if (!raw) return null;
                    if (raw.length > MAX_BYTES) { clear(); return null; }
                    var box = JSON.parse(raw);
                    var age = box ? Date.now() - box.at : NaN;
                    if (!box || !Number.isFinite(box.at) || !Number.isFinite(age) || age < 0 || age > MAX_AGE ||
                        !Array.isArray(box.items) || !box.items.length || !box.items.every(validItem)) {
                        clear();
                        return null;
                    }
                    return box.items;
                } catch (e) { clear(); return null; }
            },
            /** Katalogni saqlaydi (joy yetmasa jimgina o'tib ketadi). */
            write: function (items) {
                try {
                    if (!Array.isArray(items) || !items.length) { clear(); return false; }
                    // Bound serialization work before joining the catalog string.
                    // Never persist a partial catalog as a complete snapshot.
                    var prefix = '{"at":' + Date.now() + ',"items":[';
                    var parts = [], length = prefix.length + 2;
                    for (var i = 0; i < items.length; i++) {
                        if (!validItem(items[i])) { clear(); return false; }
                        var part = JSON.stringify(items[i]);
                        if (!part || part[0] !== '{') { clear(); return false; }
                        length += part.length + (i ? 1 : 0);
                        if (length > MAX_BYTES) { clear(); return false; }
                        parts.push(part);
                    }
                    localStorage.setItem(KEY, prefix + parts.join(',') + ']}');
                    return true;
                } catch (e) { clear(); return false; }
            },
            clear: clear
        };
    })();
    