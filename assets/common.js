/* PDF Sathi - shared helpers and generic tool UI. All file processing happens in the browser. */
(function () {
  'use strict';
  var LANG = document.documentElement.lang === 'ur' ? 'ur' : 'en';
  var S = {
    en: { drop: 'Drag & drop files here', or: 'or tap to choose from your device', remove: 'Remove', up: 'Move up', down: 'Move down', working: 'Working…', done: 'Done!', download: 'Download', downloadAll: 'Download all (ZIP)', copy: 'Copy', copied: 'Copied!', tooBig: 'File too large (max {n} MB): ', wrongType: 'Unsupported file type: ', noFile: 'Please add a file first.', err: 'Something went wrong: ', empty: 'Nothing found.', textDl: 'Download .txt', lib: ' could not load. Check your internet connection and reload the page.' },
    ur: { drop: 'فائلیں یہاں کھینچ کر چھوڑیں', or: 'یا اپنے ڈیوائس سے چننے کے لیے ٹیپ کریں', remove: 'ہٹائیں', up: 'اوپر', down: 'نیچے', working: 'کام جاری ہے…', done: 'مکمل!', download: 'ڈاؤن لوڈ', downloadAll: 'سب ڈاؤن لوڈ (ZIP)', copy: 'کاپی', copied: 'کاپی ہو گیا!', tooBig: 'فائل بہت بڑی ہے (زیادہ سے زیادہ {n} MB): ', wrongType: 'فائل کی قسم درست نہیں: ', noFile: 'پہلے فائل شامل کریں۔', err: 'مسئلہ پیش آیا: ', empty: 'کچھ نہیں ملا۔', textDl: '.txt ڈاؤن لوڈ', lib: ' لوڈ نہیں ہو سکی۔ انٹرنیٹ چیک کریں اور صفحہ دوبارہ کھولیں۔' }
  };
  var T = S[LANG];
  var PS = (window.PS = { tools: {}, T: T, lang: LANG });

  function $(s, r) { return (r || document).querySelector(s); }
  function h(tag, attrs) {
    var e = document.createElement(tag);
    attrs = attrs || {};
    Object.keys(attrs).forEach(function (k) {
      if (k === 'text') e.textContent = attrs[k];
      else if (k === 'class') e.className = attrs[k];
      else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), attrs[k]);
      else e.setAttribute(k, attrs[k]);
    });
    for (var i = 2; i < arguments.length; i++) {
      var c = arguments[i];
      if (c == null) continue;
      e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    }
    return e;
  }
  PS.$ = $; PS.h = h;
  PS.t = function (en, ur) { return LANG === 'ur' ? ur : en; };
  PS.need = function (g, name) { if (!window[g]) throw new Error(name + T.lib); };
  PS.fmtSize = function (b) { return b < 1024 ? b + ' B' : b < 1048576 ? (b / 1024).toFixed(1) + ' KB' : (b / 1048576).toFixed(2) + ' MB'; };
  PS.baseName = function (n) { return String(n).replace(/\.[^.]+$/, ''); };
  PS.download = function (blob, name) {
    var a = h('a', { href: URL.createObjectURL(blob), download: name });
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
  };
  PS.uniq = function (list, name) {
    var n = name, i = 1, m = name.match(/^(.*?)(\.[^.]+)?$/);
    var has = function (x) { return list.some(function (r) { return r.name === x; }); };
    while (has(n)) { i++; n = m[1] + '-' + i + (m[2] || ''); }
    return n;
  };
  /* "1-3, 5, 8-" -> zero-based page indexes, in the order typed */
  PS.parseRanges = function (str, max) {
    var out = [];
    String(str || '').split(/[,،\s]+/).forEach(function (part) {
      if (!part) return;
      var m = part.match(/^(\d*)-(\d*)$/), a, b;
      if (m) { a = m[1] ? +m[1] : 1; b = m[2] ? +m[2] : max; }
      else if (/^\d+$/.test(part)) { a = b = +part; }
      else throw new Error('Invalid page range: ' + part);
      if (a < 1 || b > max || a > b) throw new Error('Page out of range: ' + part + ' (this file has ' + max + ' pages)');
      for (var i = a; i <= b; i++) out.push(i - 1);
    });
    return out;
  };
  PS.openPdf = async function (file) {
    PS.need('pdfjsLib', 'PDF viewer library');
    pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
    return pdfjsLib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  };
  PS.renderPage = async function (pdf, n, scale) {
    var page = await pdf.getPage(n), vp = page.getViewport({ scale: scale });
    var c = document.createElement('canvas');
    c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
    var x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
    await page.render({ canvasContext: x, viewport: vp }).promise;
    return c;
  };
  PS.canvasBlob = function (c, type, q) { return new Promise(function (res) { c.toBlob(res, type, q); }); };
  /* Draw through a canvas so phone-photo (EXIF) rotation is applied correctly */
  PS.imgToCanvas = async function (file, maxDim, keepAlpha) {
    var bmp = await createImageBitmap(file);
    var s = maxDim ? Math.min(1, maxDim / Math.max(bmp.width, bmp.height)) : 1;
    var c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(bmp.width * s)); c.height = Math.max(1, Math.round(bmp.height * s));
    var x = c.getContext('2d');
    if (!keepAlpha) { x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); }
    x.drawImage(bmp, 0, 0, c.width, c.height);
    if (bmp.close) bmp.close();
    return c;
  };
  PS.copyText = function (t, btn) {
    var done = function () { var o = btn.textContent; btn.textContent = T.copied; setTimeout(function () { btn.textContent = o; }, 1500); };
    var fallback = function () {
      var ta = h('textarea'); ta.value = t; document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); } catch (e) {}
      ta.remove(); done();
    };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(done, fallback);
    else fallback();
  };

  function mount(cfg) {
    var root = $('#tool'); if (!root) return;
    var fn = PS.tools[cfg.id];
    if (!fn) { root.appendChild(h('p', { class: 'status bad', text: T.err + cfg.id })); return; }
    if (cfg.kind === 'custom') { fn(root, cfg); return; }
    var files = [], fields = {};
    var input = h('input', { type: 'file', hidden: '', accept: cfg.accept });
    if (cfg.multiple) input.multiple = true;
    var drop = h('div', { class: 'drop', tabindex: '0', role: 'button' }, h('div', { class: 'drop-ico', text: '📂' }), h('b', { text: T.drop }), h('span', { text: T.or }));
    var list = h('ul', { class: 'flist' });
    var optsBox = h('div', { class: 'opts', hidden: '' });
    var btn = h('button', { class: 'btn', type: 'button', hidden: '', text: cfg.run[LANG] });
    var bar = h('div', { class: 'progress', hidden: '' }, h('div'));
    var status = h('p', { class: 'status', role: 'status' });
    var res = h('div', { class: 'res' });

    (cfg.opts || []).forEach(function (o) {
      var ctl;
      if (o.type === 'select') {
        ctl = h('select');
        o.options.forEach(function (op) { ctl.appendChild(h('option', { value: op[0], text: LANG === 'ur' ? op[2] : op[1] })); });
      } else {
        ctl = h('input', { type: o.type || 'text' });
        if (o.placeholder) ctl.placeholder = o.placeholder[LANG];
        if (o.min != null) ctl.min = o.min;
        if (o.max != null) ctl.max = o.max;
      }
      if (o.value != null) ctl.value = o.value;
      fields[o.id] = ctl;
      optsBox.appendChild(h('label', {}, o.label[LANG], ctl));
    });

    function say(m, bad) { status.textContent = m || ''; status.className = 'status' + (bad ? ' bad' : ''); }
    function setBar(p) { bar.firstChild.style.width = Math.max(2, Math.min(100, p)) + '%'; }
    function clearResults() { res.innerHTML = ''; say(''); }
    function move(i, d) { var j = i + d; if (j < 0 || j >= files.length) return; var t = files[i]; files[i] = files[j]; files[j] = t; renderList(); }
    function renderList() {
      list.innerHTML = '';
      files.forEach(function (f, i) {
        var li = h('li', {}, h('span', { class: 'nm', text: f.name }), h('small', { text: PS.fmtSize(f.size) }));
        if (cfg.sortable && files.length > 1) {
          li.appendChild(h('button', { type: 'button', 'aria-label': T.up, text: '↑', onclick: function () { move(i, -1); } }));
          li.appendChild(h('button', { type: 'button', 'aria-label': T.down, text: '↓', onclick: function () { move(i, 1); } }));
        }
        li.appendChild(h('button', { type: 'button', 'aria-label': T.remove, text: '✕', onclick: function () { files.splice(i, 1); renderList(); clearResults(); } }));
        list.appendChild(li);
      });
      optsBox.hidden = !files.length; btn.hidden = !files.length;
    }
    function addFiles(fl) {
      var ok = cfg.accept.split(',').map(function (s) { return s.trim().toLowerCase(); });
      Array.prototype.slice.call(fl).forEach(function (f) {
        var ext = '.' + f.name.split('.').pop().toLowerCase();
        var good = ok.some(function (a) { return a === ext || a === f.type || (a.slice(-2) === '/*' && f.type.indexOf(a.slice(0, -1)) === 0); });
        if (!good) { say(T.wrongType + f.name, true); return; }
        if (f.size > cfg.maxMB * 1048576) { say(T.tooBig.replace('{n}', cfg.maxMB) + f.name, true); return; }
        if (cfg.multiple) files.push(f); else files = [f];
      });
      renderList(); res.innerHTML = '';
    }
    function showResults(out) {
      res.innerHTML = '';
      if (!out || !out.length) { say(T.empty, true); return; }
      var blobs = out.filter(function (o) { return o.blob; });
      out.forEach(function (o) {
        if (o.text != null) {
          var ta = h('textarea', { readonly: '' }); ta.value = o.text;
          res.appendChild(h('div', { class: 'res-item', style: 'display:block' }, ta, h('div', { class: 'btnrow' },
            h('button', { class: 'btn sm', type: 'button', text: T.copy, onclick: function (ev) { PS.copyText(o.text, ev.target); } }),
            h('button', { class: 'btn sm alt', type: 'button', text: T.textDl, onclick: function () { PS.download(new Blob([o.text], { type: 'text/plain;charset=utf-8' }), o.name || 'text.txt'); } }))));
          return;
        }
        if (o.fn) { res.appendChild(h('button', { class: 'btn alt', type: 'button', text: o.label, onclick: o.fn })); return; }
        var item = h('div', { class: 'res-item' });
        if (o.blob.type.indexOf('image/') === 0) { var im = h('img', { alt: '' }); im.src = URL.createObjectURL(o.blob); item.appendChild(im); }
        item.appendChild(h('div', { class: 'res-info' }, h('b', { text: o.name }), h('small', { text: PS.fmtSize(o.blob.size) + (o.note ? ' · ' + o.note : '') })));
        item.appendChild(h('button', { class: 'btn sm', type: 'button', text: T.download, onclick: function () { PS.download(o.blob, o.name); } }));
        res.appendChild(item);
      });
      if (blobs.length > 1 && window.JSZip) {
        res.appendChild(h('button', { class: 'btn alt', type: 'button', text: T.downloadAll, onclick: async function () {
          var z = new JSZip(); blobs.forEach(function (o) { z.file(o.name, o.blob); });
          PS.download(await z.generateAsync({ type: 'blob' }), cfg.id + '.zip');
        } }));
      }
    }

    drop.addEventListener('click', function () { input.click(); });
    drop.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } });
    input.addEventListener('change', function () { addFiles(input.files); input.value = ''; });
    ['dragenter', 'dragover'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add('over'); }); });
    ['dragleave', 'drop'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove('over'); }); });
    drop.addEventListener('drop', function (e) { addFiles(e.dataTransfer.files); });
    btn.addEventListener('click', async function () {
      if (!files.length) { say(T.noFile, true); return; }
      var opts = {}; Object.keys(fields).forEach(function (k) { opts[k] = fields[k].value; });
      btn.disabled = true; res.innerHTML = ''; say(T.working); bar.hidden = false; setBar(2);
      try {
        var out = await fn({ files: files.slice(), opts: opts, cfg: cfg, progress: function (p, m) { setBar(p); if (m) say(m); } });
        setBar(100); showResults(out); if (out && out.length) say(T.done);
      } catch (e) { console.error(e); say(T.err + (e && e.message ? e.message : e), true); }
      btn.disabled = false; setTimeout(function () { bar.hidden = true; }, 700);
    });
    root.appendChild(h('div', { class: 'card' }, drop, input, list, optsBox, btn, bar, status, res));
  }

  document.addEventListener('DOMContentLoaded', function () {
    if (window.TOOL) mount(window.TOOL);
    var q = $('#q');
    if (q) q.addEventListener('input', function () {
      var v = q.value.trim().toLowerCase();
      document.querySelectorAll('.tcard').forEach(function (c) { c.hidden = !!(v && c.getAttribute('data-k').indexOf(v) < 0); });
      document.querySelectorAll('.catsec').forEach(function (s) { s.hidden = !s.querySelector('.tcard:not([hidden])'); });
    });
    var ck = $('#cookie');
    if (ck) {
      var seen = false; try { seen = localStorage.getItem('ps_ok') === '1'; } catch (e) {}
      if (!seen) { ck.hidden = false; $('button', ck).addEventListener('click', function () { try { localStorage.setItem('ps_ok', '1'); } catch (e) {} ck.hidden = true; }); }
    }
  });
})();
