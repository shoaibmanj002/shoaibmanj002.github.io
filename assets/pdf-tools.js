/* PDF Sathi - PDF tools. Uses pdf-lib (edit), pdf.js (read/render), JSZip and mammoth, all in the browser. */
(function () {
  'use strict';
  var PS = window.PS, PDF = 'application/pdf';
  var pdfBlob = function (bytes) { return new Blob([bytes], { type: PDF }); };
  var tick = function () { return new Promise(function (r) { setTimeout(r, 0); }); };
  /* standard PDF fonts only cover Latin text */
  function safe(s) {
    return String(s).replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-')
      .replace(/…/g, '...').replace(/•/g, '*').replace(/[  -​ ]/g, ' ')
      .replace(/\t/g, '    ').replace(/[^\x20-\x7E\xA1-\xFF]/g, '?');
  }
  function printHtml(html) {
    var fr = document.createElement('iframe');
    fr.setAttribute('sandbox', 'allow-same-origin allow-modals');
    fr.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
    document.body.appendChild(fr);
    var d = fr.contentWindow.document; d.open();
    d.write('<!doctype html><meta charset="utf-8"><style>body{font:12pt/1.5 system-ui,Arial,sans-serif;margin:24px}img{max-width:100%}table{border-collapse:collapse}td,th{border:1px solid #999;padding:4px}</style>' + html);
    d.close();
    setTimeout(function () { fr.contentWindow.focus(); fr.contentWindow.print(); setTimeout(function () { fr.remove(); }, 60000); }, 400);
  }
  /* returns an array (one per page) of text lines */
  PS.pdfText = async function (pdf, progress) {
    var pages = [];
    for (var i = 1; i <= pdf.numPages; i++) {
      var pg = await pdf.getPage(i), tc = await pg.getTextContent(), lines = [], cur = '', lastY = null, prevEnd = null;
      tc.items.forEach(function (it) {
        if (!('str' in it)) return;
        var y = Math.round(it.transform[5]), x = it.transform[4], ht = it.height || 10;
        if (lastY !== null && Math.abs(y - lastY) > Math.max(3, ht * 0.5)) { lines.push(cur); cur = ''; prevEnd = null; }
        else if (prevEnd !== null && x - prevEnd > ht * 0.15 && cur && !/\s$/.test(cur) && !/^\s/.test(it.str)) cur += ' ';
        cur += it.str; prevEnd = x + (it.width || 0); lastY = y;
      });
      if (cur) lines.push(cur);
      pages.push(lines);
      if (progress) progress(i / pdf.numPages);
      await tick();
    }
    return pages;
  };

  PS.tools['merge-pdf'] = async function (c) {
    PS.need('PDFLib', 'PDF library');
    var out = await PDFLib.PDFDocument.create();
    for (var i = 0; i < c.files.length; i++) {
      c.progress(5 + 85 * i / c.files.length);
      var src = await PDFLib.PDFDocument.load(await c.files[i].arrayBuffer());
      (await out.copyPages(src, src.getPageIndices())).forEach(function (p) { out.addPage(p); });
    }
    return [{ name: 'merged.pdf', blob: pdfBlob(await out.save()) }];
  };

  PS.tools['split-pdf'] = async function (c) {
    PS.need('PDFLib', 'PDF library');
    var f = c.files[0], base = PS.baseName(f.name), L = PDFLib, res = [];
    var src = await L.PDFDocument.load(await f.arrayBuffer()), n = src.getPageCount();
    if (c.opts.mode === 'each') {
      for (var i = 0; i < n; i++) {
        var d = await L.PDFDocument.create();
        d.addPage((await d.copyPages(src, [i]))[0]);
        res.push({ name: base + '-page-' + (i + 1) + '.pdf', blob: pdfBlob(await d.save()) });
        c.progress(5 + 90 * (i + 1) / n);
      }
    } else {
      var idx = PS.parseRanges(c.opts.ranges, n);
      if (!idx.length) throw new Error('Type the pages you want, for example 1-3, 5');
      var d2 = await L.PDFDocument.create();
      (await d2.copyPages(src, idx)).forEach(function (p) { d2.addPage(p); });
      res.push({ name: base + '-extracted.pdf', blob: pdfBlob(await d2.save()) });
    }
    return res;
  };

  PS.tools['compress-pdf'] = async function (c) {
    PS.need('PDFLib', 'PDF library');
    var f = c.files[0], L = PDFLib, lvl = c.opts.level, bytes;
    if (lvl === 'light') {
      var d = await L.PDFDocument.load(await f.arrayBuffer());
      bytes = await d.save({ useObjectStreams: true });
    } else {
      var pdf = await PS.openPdf(f), sc = lvl === 'strong' ? 2.08 : 1.39, q = lvl === 'strong' ? 0.7 : 0.5;
      var out = await L.PDFDocument.create();
      for (var i = 1; i <= pdf.numPages; i++) {
        var cv = await PS.renderPage(pdf, i, sc);
        var img = await out.embedJpg(await (await PS.canvasBlob(cv, 'image/jpeg', q)).arrayBuffer());
        var w = cv.width / sc, ht = cv.height / sc;
        out.addPage([w, ht]).drawImage(img, { x: 0, y: 0, width: w, height: ht });
        cv.width = cv.height = 0;
        c.progress(5 + 90 * i / pdf.numPages, i + ' / ' + pdf.numPages);
        await tick();
      }
      bytes = await out.save();
    }
    var blob = pdfBlob(bytes), saved = Math.round(100 - blob.size / f.size * 100);
    return [{ name: PS.baseName(f.name) + '-compressed.pdf', blob: blob, note: saved > 0 ? PS.t('Smaller by ', 'سائز کم: ') + saved + '%' : PS.t('Not smaller - try a stronger level', 'سائز کم نہیں ہوا - مضبوط لیول آزمائیں') }];
  };

  PS.tools['jpg-to-pdf'] = async function (c) {
    PS.need('PDFLib', 'PDF library');
    var out = await PDFLib.PDFDocument.create(), a4 = [595.28, 841.89];
    for (var i = 0; i < c.files.length; i++) {
      var cv = await PS.imgToCanvas(c.files[i], 3000, false);
      var img = await out.embedJpg(await (await PS.canvasBlob(cv, 'image/jpeg', 0.92)).arrayBuffer());
      var w = cv.width, ht = cv.height, pw, ph, dw, dh;
      if (c.opts.size === 'a4') {
        pw = w > ht ? a4[1] : a4[0]; ph = w > ht ? a4[0] : a4[1];
        var k = Math.min((pw - 48) / w, (ph - 48) / ht); dw = w * k; dh = ht * k;
      } else { pw = dw = w * 0.75; ph = dh = ht * 0.75; }
      out.addPage([pw, ph]).drawImage(img, { x: (pw - dw) / 2, y: (ph - dh) / 2, width: dw, height: dh });
      c.progress(5 + 90 * (i + 1) / c.files.length);
      await tick();
    }
    return [{ name: 'images.pdf', blob: pdfBlob(await out.save()) }];
  };

  PS.tools['pdf-to-jpg'] = async function (c) {
    var f = c.files[0], base = PS.baseName(f.name), pdf = await PS.openPdf(f);
    var sc = parseFloat(c.opts.scale), png = c.opts.format === 'png', res = [];
    for (var i = 1; i <= pdf.numPages; i++) {
      var cv = await PS.renderPage(pdf, i, sc);
      res.push({ name: base + '-page-' + i + (png ? '.png' : '.jpg'), blob: await PS.canvasBlob(cv, png ? 'image/png' : 'image/jpeg', 0.92) });
      cv.width = cv.height = 0;
      c.progress(5 + 90 * i / pdf.numPages, i + ' / ' + pdf.numPages);
      await tick();
    }
    return res;
  };

  PS.tools['pdf-to-text'] = async function (c) {
    var f = c.files[0], pdf = await PS.openPdf(f);
    var pages = await PS.pdfText(pdf, function (p) { c.progress(5 + 90 * p); });
    var text = pages.map(function (l) { return l.join('\n'); }).join('\n\n').trim();
    if (!text) throw new Error(PS.t('No text found. This looks like a scanned PDF - use the OCR tool instead.', 'کوئی ٹیکسٹ نہیں ملا۔ یہ اسکین شدہ پی ڈی ایف لگتی ہے - OCR ٹول استعمال کریں۔'));
    return [{ name: PS.baseName(f.name) + '.txt', text: text }];
  };

  PS.tools['pdf-to-word'] = async function (c) {
    PS.need('JSZip', 'ZIP library');
    var f = c.files[0], pdf = await PS.openPdf(f);
    var pages = await PS.pdfText(pdf, function (p) { c.progress(5 + 85 * p); });
    if (!pages.some(function (l) { return l.join('').trim(); })) throw new Error(PS.t('No text found. This looks like a scanned PDF - run OCR first.', 'کوئی ٹیکسٹ نہیں ملا۔ یہ اسکین شدہ پی ڈی ایف لگتی ہے - پہلے OCR کریں۔'));
    var esc = function (s) { return s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); };
    var body = '';
    pages.forEach(function (lines, pi) {
      lines.forEach(function (ln) { body += '<w:p><w:r><w:t xml:space="preserve">' + esc(ln) + '</w:t></w:r></w:p>'; });
      if (pi < pages.length - 1) body += '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';
    });
    var X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>', z = new JSZip();
    z.file('[Content_Types].xml', X + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
    z.file('_rels/.rels', X + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
    z.file('word/document.xml', X + '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' + body + '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>');
    var blob = await z.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
    return [{ name: PS.baseName(f.name) + '.docx', blob: blob, note: PS.t('Text only', 'صرف ٹیکسٹ') }];
  };

  PS.tools['word-to-pdf'] = async function (c) {
    PS.need('mammoth', 'Word reader library'); PS.need('PDFLib', 'PDF library');
    var L = PDFLib, f = c.files[0], buf = await f.arrayBuffer();
    var html = (await mammoth.convertToHtml({ arrayBuffer: buf })).value;
    var raw = (await mammoth.extractRawText({ arrayBuffer: buf })).value;
    c.progress(35);
    var doc = await L.PDFDocument.create(), font = await doc.embedFont(L.StandardFonts.Helvetica);
    var W = 595.28, H = 841.89, M = 56, size = 11, lh = 15, maxW = W - 2 * M, page = doc.addPage([W, H]), y = H - M;
    function line(t) {
      if (y < M + lh) { page = doc.addPage([W, H]); y = H - M; }
      if (t) page.drawText(t, { x: M, y: y - size, size: size, font: font });
      y -= lh;
    }
    raw.split(/\r?\n/).forEach(function (par) {
      par = safe(par);
      if (!par.trim()) { line(''); return; }
      var cur = '';
      par.split(' ').forEach(function (w) {
        var test = cur ? cur + ' ' + w : w;
        if (font.widthOfTextAtSize(test, size) <= maxW) { cur = test; return; }
        if (cur) line(cur);
        while (font.widthOfTextAtSize(w, size) > maxW) {
          var k = w.length; while (k > 1 && font.widthOfTextAtSize(w.slice(0, k), size) > maxW) k--;
          line(w.slice(0, k)); w = w.slice(k);
        }
        cur = w;
      });
      if (cur) line(cur);
    });
    return [
      { name: PS.baseName(f.name) + '.pdf', blob: pdfBlob(await doc.save()), note: PS.t('Plain text only', 'صرف سادہ ٹیکسٹ') },
      { label: PS.t('Print / Save as PDF (keeps formatting, images, Urdu)', 'پرنٹ / PDF محفوظ کریں (فارمیٹنگ، تصاویر، اردو کے ساتھ)'), fn: function () { printHtml(html); } }
    ];
  };

  PS.tools['extract-images'] = async function (c) {
    PS.need('PDFLib', 'PDF library');
    var L = PDFLib, f = c.files[0], base = PS.baseName(f.name), res = [], n = 0;
    var doc = await L.PDFDocument.load(await f.arrayBuffer()), objs = doc.context.enumerateIndirectObjects();
    for (var i = 0; i < objs.length; i++) {
      var o = objs[i][1];
      if (!(o instanceof L.PDFRawStream)) continue;
      var st = o.dict.get(L.PDFName.of('Subtype')), fl = o.dict.get(L.PDFName.of('Filter'));
      if (!st || st.toString() !== '/Image' || !fl || fl.toString() !== '/DCTDecode') continue;
      n++; res.push({ name: base + '-image-' + n + '.jpg', blob: new Blob([o.contents], { type: 'image/jpeg' }) });
    }
    if (!res.length) throw new Error(PS.t('No embedded JPEG images found. Use "PDF to JPG" to save whole pages as images.', 'کوئی JPEG تصویر نہیں ملی۔ پورے صفحات کے لیے "پی ڈی ایف سے تصویر" استعمال کریں۔'));
    return res;
  };

  async function edit(c, suffix, work) {
    PS.need('PDFLib', 'PDF library');
    var f = c.files[0], doc = await PDFLib.PDFDocument.load(await f.arrayBuffer());
    var result = await work(doc, doc.getPageCount()), d = result || doc;
    return [{ name: PS.baseName(f.name) + suffix + '.pdf', blob: pdfBlob(await d.save()) }];
  }
  PS.tools['rotate-pdf'] = function (c) {
    return edit(c, '-rotated', function (doc, n) {
      var idx = (c.opts.pages || '').trim() ? PS.parseRanges(c.opts.pages, n) : doc.getPageIndices(), a = parseInt(c.opts.angle, 10);
      idx.forEach(function (i) { var p = doc.getPage(i); p.setRotation(PDFLib.degrees((p.getRotation().angle + a) % 360)); });
    });
  };
  PS.tools['delete-pages'] = function (c) {
    return edit(c, '-edited', function (doc, n) {
      var del = PS.parseRanges(c.opts.pages, n), seen = {};
      del.forEach(function (i) { seen[i] = 1; });
      var list = Object.keys(seen).map(Number);
      if (!list.length) throw new Error(PS.t('Type the pages to delete, for example 2, 4-6', 'حذف کرنے والے صفحات لکھیں، مثلاً 2, 4-6'));
      if (list.length >= n) throw new Error(PS.t('You cannot delete every page.', 'تمام صفحات حذف نہیں کیے جا سکتے۔'));
      list.sort(function (a, b) { return b - a; }).forEach(function (i) { doc.removePage(i); });
    });
  };
  PS.tools['reorder-pages'] = function (c) {
    return edit(c, '-reordered', async function (doc, n) {
      var idx = PS.parseRanges(c.opts.order, n);
      if (!idx.length) throw new Error(PS.t('Type the new order, for example 3, 1, 2', 'نئی ترتیب لکھیں، مثلاً 3, 1, 2'));
      for (var i = 0; i < n; i++) if (idx.indexOf(i) < 0) idx.push(i);
      var out = await PDFLib.PDFDocument.create();
      (await out.copyPages(doc, idx)).forEach(function (p) { out.addPage(p); });
      return out;
    });
  };
  PS.tools['add-page-numbers'] = function (c) {
    return edit(c, '-numbered', async function (doc) {
      var font = await doc.embedFont(PDFLib.StandardFonts.Helvetica), start = parseInt(c.opts.start, 10) || 1;
      doc.getPages().forEach(function (p, i) {
        var s = String(start + i), w = font.widthOfTextAtSize(s, 11), W = p.getWidth();
        var x = c.opts.pos === 'center' ? (W - w) / 2 : c.opts.pos === 'right' ? W - w - 36 : 36;
        p.drawText(s, { x: x, y: 24, size: 11, font: font, color: PDFLib.rgb(0.2, 0.2, 0.2) });
      });
    });
  };
  PS.tools['add-watermark'] = function (c) {
    return edit(c, '-watermarked', async function (doc) {
      var text = safe(c.opts.text || '').trim();
      if (!text) throw new Error(PS.t('Type the watermark text (English letters).', 'واٹر مارک کا متن لکھیں (انگریزی حروف)۔'));
      var font = await doc.embedFont(PDFLib.StandardFonts.HelveticaBold), op = parseFloat(c.opts.opacity) || 0.3, k = Math.SQRT1_2;
      doc.getPages().forEach(function (p) {
        var W = p.getWidth(), H = p.getHeight(), w100 = font.widthOfTextAtSize(text, 100);
        var size = Math.min(160, 100 * Math.sqrt(W * W + H * H) * 0.6 / w100), tw = w100 * size / 100, sh = size * 0.7;
        p.drawText(text, { x: W / 2 - k * (tw / 2 - sh / 2), y: H / 2 - k * (tw / 2 + sh / 2), size: size, font: font, color: PDFLib.rgb(0.5, 0.5, 0.5), opacity: op, rotate: PDFLib.degrees(45) });
      });
    });
  };
})();
