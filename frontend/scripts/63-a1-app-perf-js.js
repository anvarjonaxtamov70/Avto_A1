
/* 📱 Ilova rejimi — silliqlik (JS qismi) */
(function () {
    'use strict';
    var root = document.documentElement;
    if (!root.classList.contains('a1-app')) return;

    // Shisha effektlari saqlanadi; CSSOM o'zgartirilmaydi.

    /* 2) Rasmlar asosiy oqimni to'xtatmasdan (fon oqimida) dekodlansin */
    function fixImg(img) { try { if (img.decoding !== 'async') img.decoding = 'async'; } catch (e) {} }

    function scan(node) {
        if (!node || node.nodeType !== 1) return;
        if (node.tagName === 'IMG') fixImg(node);

        if (node.querySelectorAll) {
            var im = node.querySelectorAll('img'); for (var i = 0; i < im.length; i++) fixImg(im[i]);
        }
    }
    // Card decoration visibility is handled by the shared intersection observer.
    scan(document.body);
    try {
        new MutationObserver(function (ms) {
            for (var i = 0; i < ms.length; i++) { var a = ms[i].addedNodes; for (var k = 0; k < a.length; k++) scan(a[k]); }
        }).observe(document.documentElement, { childList: true, subtree: true });
    } catch (e) {}
})();
