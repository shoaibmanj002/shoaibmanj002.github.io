/* PDF Sathi - OCR, image tools and text tools. All processing happens in the browser. */
(function () {
  'use strict';
  var PS = window.PS, h = PS.h, t = PS.t;
  var tick = function () { return new Promise(function (r) { setTimeout(r, 0); }); };
  function imgType(fmt) { return fmt === 'png' ? ['image/png', '.png'] : fmt === 'webp' ? ['image/webp', '.webp'] : ['image/jpeg', '.jpg']; }
  /* older browsers may silently fall back to PNG, so name the file after what we really got */
  function extOf(blob, ty) { return blob.type === ty[0] ? ty[1] : '.png'; }
  function pctNote(b, f) {
    var p = Math.round(100 - b.size / f.size * 100);
    return p > 0 ? t('Smaller by ', 'سائز کم: ') + p + '%' : t('Not smaller - lower the quality', 'سائز کم نہیں ہوا - کوالٹی کم کریں');
  }

  PS.tools['ocr-pdf'] = async function (c) {
    PS.need('Tesseract', 'OCR library');
    var f = c.files[0], isPdf = /\.pdf$/i.test(f.name) || f.type === 'application/pdf', pdf = null, total = 1, cur = 0, texts = [];
    if (isPdf) { pdf = await PS.openPdf(f); total = Math.min(pdf.numPages, 50); }
    var worker = await Tesseract.createWorker(c.opts.lang, 1, {
      logger: function (m) {
        if (m.status === 'recognizing text') c.progress(5 + 90 * (cur + m.progress) / total, t('Reading page ', 'صفحہ پڑھا جا رہا ہے ') + (cur + 1) + ' / ' + total);
        else if (/load|init/i.test(m.status || '')) c.progress(3, t('Loading language data (first time only)…', 'زبان کا ڈیٹا لوڈ ہو رہا ہے (صرف پہلی بار)…'));
      }
    });
    try {
      for (var i = 0; i < total; i++) {
        cur = i;
        var cv = isPdf ? await PS.renderPage(pdf, i + 1, 2) : await PS.imgToCanvas(f, 3000, false);
        texts.push(((await worker.recognize(cv)).data.text || '').trim());
        cv.width = cv.height = 0;
      }
    } finally { await worker.terminate(); }
    var text = texts.join('\n\n').trim();
    if (!text) throw new Error(t('No text could be read. Try a clearer, straighter scan.', 'کوئی متن نہیں پڑھا جا سکا۔ زیادہ صاف اور سیدھا اسکین آزمائیں۔'));
    return [{ name: PS.baseName(f.name) + '-ocr.txt', text: text }];
  };

  PS.tools['compress-image'] = async function (c) {
    var q = parseFloat(c.opts.quality), md = parseInt(c.opts.maxdim, 10) || 0, ty = imgType(c.opts.format), res = [];
    for (var i = 0; i < c.files.length; i++) {
      var f = c.files[i], cv = await PS.imgToCanvas(f, md, false), b = await PS.canvasBlob(cv, ty[0], q);
      res.push({ name: PS.uniq(res, PS.baseName(f.name) + '-compressed' + extOf(b, ty)), blob: b, note: pctNote(b, f) });
      c.progress(5 + 90 * (i + 1) / c.files.length); await tick();
    }
    return res;
  };

  PS.tools['convert-image'] = async function (c) {
    var q = parseFloat(c.opts.quality), ty = imgType(c.opts.to), res = [];
    for (var i = 0; i < c.files.length; i++) {
      var f = c.files[i], cv = await PS.imgToCanvas(f, 0, c.opts.to !== 'jpg'), b = await PS.canvasBlob(cv, ty[0], q);
      res.push({ name: PS.uniq(res, PS.baseName(f.name) + extOf(b, ty)), blob: b });
      c.progress(5 + 90 * (i + 1) / c.files.length); await tick();
    }
    return res;
  };

  PS.tools['resize-image'] = async function (c) {
    var W = parseInt(c.opts.width, 10) || 0, H = parseInt(c.opts.height, 10) || 0, res = [];
    if (!W && !H) throw new Error(t('Enter a width or a height (or both).', 'چوڑائی یا اونچائی (یا دونوں) لکھیں۔'));
    for (var i = 0; i < c.files.length; i++) {
      var f = c.files[i], bmp = await createImageBitmap(f);
      var w = W || Math.max(1, Math.round(bmp.width * H / bmp.height)), ht = H || Math.max(1, Math.round(bmp.height * W / bmp.width));
      var png = /png/.test(f.type), webp = /webp/.test(f.type), ty = png ? imgType('png') : webp ? imgType('webp') : imgType('jpg');
      var cv = document.createElement('canvas'); cv.width = w; cv.height = ht;
      var x = cv.getContext('2d');
      if (!png && !webp) { x.fillStyle = '#fff'; x.fillRect(0, 0, w, ht); }
      x.drawImage(bmp, 0, 0, w, ht); if (bmp.close) bmp.close();
      var b = await PS.canvasBlob(cv, ty[0], 0.92);
      res.push({ name: PS.uniq(res, PS.baseName(f.name) + '-' + w + 'x' + ht + extOf(b, ty)), blob: b });
      c.progress(5 + 90 * (i + 1) / c.files.length); await tick();
    }
    return res;
  };

  PS.tools['word-counter'] = function (root) {
    var ta = h('textarea', { rows: '9', placeholder: t('Type or paste your text here…', 'یہاں متن لکھیں یا پیسٹ کریں…') });
    var defs = [['words', 'Words', 'الفاظ'], ['chars', 'Characters', 'حروف'], ['nospace', 'No spaces', 'بغیر خالی جگہ'], ['sent', 'Sentences', 'جملے'], ['para', 'Paragraphs', 'پیراگراف'], ['read', 'Reading time (min)', 'پڑھنے کا وقت (منٹ)']];
    var vals = {}, grid = h('div', { class: 'stats' });
    defs.forEach(function (d) { var b = h('b', { text: '0' }); vals[d[0]] = b; grid.appendChild(h('div', { class: 'stat' }, b, h('span', { text: t(d[1], d[2]) }))); });
    ta.addEventListener('input', function () {
      var s = ta.value, tr = s.trim(), w = tr ? tr.split(/\s+/).length : 0;
      vals.words.textContent = w; vals.chars.textContent = s.length; vals.nospace.textContent = s.replace(/\s/g, '').length;
      vals.sent.textContent = tr ? tr.split(/[.!?۔؟]+/).filter(function (x) { return x.trim(); }).length : 0;
      vals.para.textContent = tr ? tr.split(/\n\s*\n/).filter(function (x) { return x.trim(); }).length : 0;
      vals.read.textContent = w ? Math.max(1, Math.round(w / 200)) : 0;
    });
    root.appendChild(h('div', { class: 'card' }, ta, grid));
  };

  PS.tools['case-converter'] = function (root) {
    var ta = h('textarea', { rows: '8', placeholder: t('Type or paste your English text here…', 'یہاں انگریزی متن لکھیں یا پیسٹ کریں…') });
    var ops = [
      ['UPPERCASE', function (s) { return s.toUpperCase(); }],
      ['lowercase', function (s) { return s.toLowerCase(); }],
      ['Title Case', function (s) { return s.toLowerCase().replace(/(^|\s)(\S)/g, function (m, a, b) { return a + b.toUpperCase(); }); }],
      ['Sentence case', function (s) { return s.toLowerCase().replace(/(^\s*|[.!?]\s+)(\S)/g, function (m, a, b) { return a + b.toUpperCase(); }); }]
    ];
    var row = h('div', { class: 'btnrow' });
    ops.forEach(function (o) { row.appendChild(h('button', { class: 'btn sm', type: 'button', text: o[0], onclick: function () { ta.value = o[1](ta.value); } })); });
    row.appendChild(h('button', { class: 'btn sm alt', type: 'button', text: t('Copy', 'کاپی'), onclick: function (e) { PS.copyText(ta.value, e.target); } }));
    row.appendChild(h('button', { class: 'btn sm alt', type: 'button', text: t('Clear', 'صاف کریں'), onclick: function () { ta.value = ''; } }));
    root.appendChild(h('div', { class: 'card' }, ta, row));
  };

  PS.tools['qr-code-generator'] = function (root) {
    PS.need('qrcode', 'QR library');
    var ta = h('textarea', { rows: '3', placeholder: 'https://example.com' });
    var size = h('select', {}, h('option', { value: '256', text: '256 px' }), h('option', { value: '512', text: '512 px' }), h('option', { value: '1024', text: '1024 px' }));
    size.value = '512';
    var cv = h('canvas'), box = h('div', { class: 'qrbox', hidden: '' }, cv), msg = h('p', { class: 'status bad' });
    var dl = h('button', { class: 'btn', type: 'button', hidden: '', text: t('Download PNG', 'PNG ڈاؤن لوڈ'), onclick: async function () { PS.download(await PS.canvasBlob(cv, 'image/png'), 'qr-code.png'); } });
    function draw() {
      var v = ta.value.trim(); msg.textContent = '';
      if (!v) { box.hidden = true; dl.hidden = true; return; }
      try {
        var bin = ''; new TextEncoder().encode(v).forEach(function (b) { bin += String.fromCharCode(b); });
        var q = qrcode(0, 'M'); q.addData(bin, 'Byte'); q.make();
        var n = q.getModuleCount(), m = 4, px = Math.max(1, Math.floor(parseInt(size.value, 10) / (n + 2 * m))), S = px * (n + 2 * m);
        cv.width = cv.height = S;
        var x = cv.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, S, S); x.fillStyle = '#000';
        for (var r = 0; r < n; r++) for (var k = 0; k < n; k++) if (q.isDark(r, k)) x.fillRect((k + m) * px, (r + m) * px, px, px);
        box.hidden = false; dl.hidden = false;
      } catch (e) { box.hidden = true; dl.hidden = true; msg.textContent = t('This text is too long for a QR code.', 'یہ متن QR کوڈ کے لیے بہت لمبا ہے۔'); }
    }
    ta.addEventListener('input', draw); size.addEventListener('change', draw);
    root.appendChild(h('div', { class: 'card' }, h('div', { class: 'opts' }, h('label', {}, t('Link, text or phone number', 'لنک، متن یا فون نمبر'), ta), h('label', {}, t('Size', 'سائز'), size)), box, msg, dl));
  };

  PS.tools['urdu-keyboard'] = function (root) {
    var ta = h('textarea', { rows: '7', dir: 'rtl', lang: 'ur', inputmode: 'none', placeholder: 'یہاں اردو لکھیں…', style: 'font-size:1.25rem;line-height:2' });
    function ins(s) { var a = ta.selectionStart, b = ta.selectionEnd; ta.value = ta.value.slice(0, a) + s + ta.value.slice(b); ta.selectionStart = ta.selectionEnd = a + s.length; ta.focus(); }
    function back() {
      var a = ta.selectionStart, b = ta.selectionEnd, from = a === b ? Math.max(0, a - 1) : a;
      ta.value = ta.value.slice(0, from) + ta.value.slice(b); ta.selectionStart = ta.selectionEnd = from; ta.focus();
    }
    var rows = ['ا ب پ ت ٹ ث ج چ ح خ', 'د ڈ ذ ر ڑ ز ژ س ش ص', 'ض ط ظ ع غ ف ق ک گ ل', 'م ن ں و ہ ھ ء ی ے ئ', 'آ ؤ ۃ ۔ ، ؟ ! ( ) :', 'َ ُ ِ ّ ْ ٰ'];
    var kb = h('div', { class: 'kbd', dir: 'rtl' });
    rows.forEach(function (r, ri) {
      var row = h('div', { class: 'row' });
      r.split(' ').forEach(function (ch) { row.appendChild(h('button', { type: 'button', text: ri === 5 ? '◌' + ch : ch, onclick: function () { ins(ch); } })); });
      kb.appendChild(row);
    });
    var ctl = h('div', { class: 'row' },
      h('button', { type: 'button', class: 'wide', text: t('Space', 'اسپیس'), onclick: function () { ins(' '); } }),
      h('button', { type: 'button', text: '⌫', onclick: back }),
      h('button', { type: 'button', text: '↵', onclick: function () { ins('\n'); } }));
    kb.appendChild(ctl);
    var acts = h('div', { class: 'btnrow' },
      h('button', { class: 'btn sm', type: 'button', text: t('Copy', 'کاپی'), onclick: function (e) { PS.copyText(ta.value, e.target); } }),
      h('button', { class: 'btn sm alt', type: 'button', text: t('Clear', 'صاف کریں'), onclick: function () { ta.value = ''; } }),
      h('button', { class: 'btn sm alt', type: 'button', text: t('Use phone keyboard', 'فون کا کی بورڈ استعمال کریں'), onclick: function () { ta.inputMode = ta.inputMode === 'none' ? 'text' : 'none'; ta.focus(); } }));
    root.appendChild(h('div', { class: 'card' }, ta, acts, kb));
  };
})();
