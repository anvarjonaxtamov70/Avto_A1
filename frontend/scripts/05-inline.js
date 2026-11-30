
    window._catalogCache = (function () {
        var KEY = 'avto_catalog_v1';
        var MAX_AGE = 24 * 3600 * 1000;   // 1 kundan eski keshni ishlatmaymiz
        var REFRESH_AGE = 60 * 60 * 1000; // refresh unchanged cache at most once an hour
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
                    var now = Date.now();
                    var prefix = '{"at":' + now + ',"items":[';
                    var parts = [], length = prefix.length + 2;
                    for (var i = 0; i < items.length; i++) {
                        if (!validItem(items[i])) { clear(); return false; }
                        var part = JSON.stringify(items[i]);
                        if (!part || part[0] !== '{') { clear(); return false; }
                        length += part.length + (i ? 1 : 0);
                        if (length > MAX_BYTES) { clear(); return false; }
                        parts.push(part);
                    }
                    var payload = parts.join(',') + ']}';
                    // Avoid synchronous storage writes on repeated openings with the
                    // same catalog. Compare the exact serialized payload, not IDs
                    // or a lossy hash; refresh its timestamp periodically.
                    try {
                        var raw = localStorage.getItem(KEY);
                        if (raw && raw.length <= MAX_BYTES) {
                            var head = /^\{"at":(\d+),"items":\[/.exec(raw);
                            if (head) {
                                var age = now - Number(head[1]);
                                if (Number.isFinite(age) && age >= 0 && age < REFRESH_AGE &&
                                    raw.length === head[0].length + payload.length &&
                                    raw.startsWith(payload, head[0].length)) return true;
                            }
                        }
                    } catch (e) {} // a failed read must not prevent a fresh write
                    localStorage.setItem(KEY, prefix + payload);
                    return true;
                } catch (e) { clear(); return false; }
            },
            clear: clear
        };
    })();
    