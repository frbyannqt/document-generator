(function (global) {
  'use strict';

  var App = global.App = global.App || {};

  var templateLoadCache = {};

  function escapeXml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  }

  function formatTanggalIndo(iso) {
    if (!iso) return '';
    var parts = String(iso).trim().split('-').map(Number);
    if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) return String(iso);
    var bulan = App.config.BULAN_INDO[parts[1] - 1];
    if (!bulan) return String(iso);
    return parts[2] + ' ' + bulan + ' ' + parts[0];
  }

  function loadTemplate(mode) {
    if (templateLoadCache[mode.key]) {
      return templateLoadCache[mode.key];
    }
    var promise = fetch(mode.templateUrl, { cache: 'no-cache' })
      .then(function (res) {
        if (!res.ok) {
          throw new Error('File template ' + mode.templateUrl + ' tidak ditemukan (HTTP ' + res.status + ').');
        }
        return res.arrayBuffer();
      })
      .catch(function (err) {
        delete templateLoadCache[mode.key];
        if (err instanceof TypeError) {
          throw new Error(
            'Gagal memuat ' + mode.templateUrl +
            '. Buka web lewat server (Live Server / Vercel), bukan klik dua kali file index.html.'
          );
        }
        throw err;
      });
    templateLoadCache[mode.key] = promise;
    return promise;
  }

  /* Word sering memecah satu placeholder menjadi beberapa <w:t> saat template diedit.
     Fungsi ini menyatukan kembali placeholder yang terpecah dalam satu paragraf. */
  function repairSplitPlaceholders(xml) {
    return xml.replace(/<w:p[ >][\s\S]*?<\/w:p>/g, function (para) {
      if (para.indexOf('{') === -1 && para.indexOf('}') === -1) return para;

      var tRe = /<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g;
      var nodes = [];
      var m;
      while ((m = tRe.exec(para)) !== null) {
        nodes.push({ index: m.index, length: m[0].length, text: m[1], open: m[0].slice(0, m[0].indexOf('>') + 1) });
      }
      if (nodes.length < 2) return para;

      var joined = '';
      var owners = [];
      for (var i = 0; i < nodes.length; i++) {
        for (var j = 0; j < nodes[i].text.length; j++) owners.push(i);
        joined += nodes[i].text;
      }

      var phRe = /\{\{[A-Za-z_]+\}\}/g;
      var changed = false;
      while ((m = phRe.exec(joined)) !== null) {
        var first = owners[m.index];
        var last = owners[m.index + m[0].length - 1];
        if (first !== last) {
          changed = true;
          for (var k = m.index; k < m.index + m[0].length; k++) owners[k] = first;
        }
      }
      if (!changed) return para;

      var newTexts = nodes.map(function () { return ''; });
      for (var p = 0; p < joined.length; p++) newTexts[owners[p]] += joined.charAt(p);

      var out = '';
      var cursor = 0;
      for (var n = 0; n < nodes.length; n++) {
        out += para.slice(cursor, nodes[n].index);
        out += '<w:t xml:space="preserve">' + newTexts[n] + '</w:t>';
        cursor = nodes[n].index + nodes[n].length;
      }
      out += para.slice(cursor);
      return out;
    });
  }

  /* ===================== Helper XML Word (dipertahankan dari app.js lama) ===================== */

  function findRow(xml, anchorToken) {
    var idx = xml.indexOf(anchorToken);
    if (idx === -1) return null;
    var trStart = xml.lastIndexOf('<w:tr ', idx);
    var trStartBare = xml.lastIndexOf('<w:tr>', idx);
    if (trStartBare > trStart) trStart = trStartBare;
    var trEndIdx = xml.indexOf('</w:tr>', idx);
    if (trStart === -1 || trEndIdx === -1) return null;
    var trEnd = trEndIdx + '</w:tr>'.length;
    return { trStart: trStart, trEnd: trEnd, template: xml.slice(trStart, trEnd) };
  }

  function removeRowByAnchor(xml, anchorToken) {
    var row = findRow(xml, anchorToken);
    if (!row) return xml;
    return xml.slice(0, row.trStart) + xml.slice(row.trEnd);
  }

  function findParagraph(xml, anchorToken) {
    var idx = xml.indexOf(anchorToken);
    if (idx === -1) return null;
    var pStart = xml.lastIndexOf('<w:p ', idx);
    var pStartBare = xml.lastIndexOf('<w:p>', idx);
    if (pStartBare > pStart) pStart = pStartBare;
    var pEndIdx = xml.indexOf('</w:p>', idx);
    if (pStart === -1 || pEndIdx === -1) return null;
    var pEnd = pEndIdx + '</w:p>'.length;
    return { pStart: pStart, pEnd: pEnd, template: xml.slice(pStart, pEnd) };
  }

  function removeParagraphByAnchor(xml, anchorToken) {
    var p = findParagraph(xml, anchorToken);
    if (!p) return xml;
    return xml.slice(0, p.pStart) + xml.slice(p.pEnd);
  }

  function findEnclosingRun(xml, pos) {
    var tagRe = /<w:r\b[^>]*>|<\/w:r>/g;
    var stack = [];
    var m;
    var enclosing = null;
    while ((m = tagRe.exec(xml))) {
      if (m[0] === '</w:r>') {
        var start = stack.pop();
        if (start !== undefined) {
          var end = m.index + m[0].length;
          if (start <= pos && pos <= end) {
            enclosing = { start: start, end: end };
          }
        }
      } else {
        stack.push(m.index);
      }
    }
    return enclosing;
  }

  function removeEnclosingRun(xml, anchorToken) {
    var idx = xml.indexOf(anchorToken);
    if (idx === -1) return xml;
    var run = findEnclosingRun(xml, idx);
    if (!run) return xml;
    return xml.slice(0, run.start) + xml.slice(run.end);
  }

  function removeSignatureImage(xml) {
    var idxNama = xml.indexOf('{{NAMA_TTD}}');
    if (idxNama === -1) return xml;
    var drawIdx = xml.lastIndexOf('<w:drawing>', idxNama);
    if (drawIdx === -1) return xml;
    var run = findEnclosingRun(xml, drawIdx);
    if (!run) return xml;
    return xml.slice(0, run.start) + xml.slice(run.end);
  }

  function findRemainingPlaceholders(xml) {
    var found = [];
    var seen = {};
    var re = /\{\{[^}<]*\}\}|\{\{[^\s<]*/g;
    var m;
    while ((m = re.exec(xml)) !== null) {
      if (!seen[m[0]]) {
        seen[m[0]] = true;
        found.push(m[0]);
      }
    }
    return found;
  }

  /* ===================== Nama file ===================== */

  function sanitizeFilePart(s) {
    return String(s == null ? '' : s).replace(/[\\/:*?"<>|]/g, '').trim();
  }

  function namaFile(data) {
    var d = data || {};
    var mode = App.config.getMode(d.entitas || 'pt', d.jenis || 'invoice');
    var nomor = String(d.nomor || '');
    var prefix = (nomor.split('/')[0] || '').trim() || 'XXX';
    var namaClient = String(d.namaClient || '').trim() || 'Client';
    var perihal = String(d.perihal || '').trim() || 'Penawaran';
    perihal = perihal.replace(/\bsurat\b/gi, '').replace(/\s+/g, ' ').trim() || 'Penawaran';
    var poNo = String(d.poNo || '').trim() || mode.poNoDefault || '-';

    return mode.buildFileName({
      prefix: sanitizeFilePart(prefix),
      namaClientUpper: sanitizeFilePart(namaClient.toUpperCase()),
      perihalUpper: sanitizeFilePart(perihal.toUpperCase()),
      poNoUpper: sanitizeFilePart(poNo.toUpperCase()),
    });
  }

  /* ===================== Pembuatan DOCX ===================== */

  function filterValidItems(rawItems) {
    var list = Array.isArray(rawItems) ? rawItems : [];
    var result = [];
    for (var i = 0; i < list.length; i++) {
      var item = list[i];
      if (!item) continue;
      var nama = String(item.nama || '').trim();
      var qty = Number(item.qty);
      var harga = Number(item.harga);
      if (!nama) continue;
      if (!Number.isFinite(qty) || qty <= 0) continue;
      result.push({
        nama: nama,
        qty: qty,
        harga: Number.isFinite(harga) && harga >= 0 ? harga : 0,
      });
    }
    return result;
  }

  async function buat(data) {
    if (!data) {
      throw new Error('Data dokumen kosong.');
    }

    if (typeof global.JSZip === 'undefined') {
      throw new Error('Library JSZip belum termuat. Periksa koneksi lalu muat ulang halaman.');
    }

    var mode = App.config.getMode(data.entitas, data.jenis);
    var items = filterValidItems(data.items);
    if (items.length === 0) {
      throw new Error('Tambahkan minimal 1 item dengan nama dan qty lebih dari 0.');
    }

    var ppnPersen = Number(data.ppnPersen);
    if (!Number.isFinite(ppnPersen) || ppnPersen < 0) ppnPersen = 0;

    var hasil = App.hitung.total(items, data.diskon, ppnPersen);
    if (hasil.diskon > hasil.subtotal) {
      throw new Error('Diskon melebihi subtotal.');
    }

    var templateBuf = await loadTemplate(mode);
    var zip = await global.JSZip.loadAsync(templateBuf);
    var docFile = zip.file('word/document.xml');
    if (!docFile) {
      throw new Error('Template Word rusak: word/document.xml tidak ditemukan.');
    }
    var xml = repairSplitPlaceholders(await docFile.async('string'));

    /* ---- 1. Clone baris item, anchor {{NO}} ---- */
    var itemRow = findRow(xml, '{{NO}}');
    if (!itemRow) {
      throw new Error('Placeholder baris item {{NO}} tidak ditemukan di template.');
    }

    var rowsXml = '';
    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      var row = itemRow.template;
      row = row.split('{{NO}}').join(String(i + 1));
      row = row.split('{{NAMA_ITEM}}').join(escapeXml(item.nama));
      row = row.split('{{QTY}}').join(escapeXml(App.hitung.formatQty(item.qty)));
      row = row.split('{{HARGA}}').join(escapeXml(App.hitung.formatAngka(item.harga)));
      row = row.split('{{JUMLAH}}').join(escapeXml(App.hitung.formatAngka(hasil.jumlah[i])));
      rowsXml += row;
    }
    xml = xml.slice(0, itemRow.trStart) + rowsXml + xml.slice(itemRow.trEnd);

    /* ---- 2. Baris DISKON (hanya tampil bila ada diskon) ---- */
    if (hasil.diskon > 0) {
      xml = xml.split('{{DISKON}}').join(escapeXml(App.hitung.formatAngka(hasil.diskon)));
    } else {
      xml = removeRowByAnchor(xml, '{{DISKON}}');
    }

    /* ---- 3. Baris SUBTOTAL (tampil bila ada diskon atau PPN) & PPN ---- */
    if (hasil.diskon > 0 || ppnPersen > 0) {
      xml = xml.split('{{SUBTOTAL}}').join(escapeXml(App.hitung.formatAngka(hasil.subtotal)));
    } else {
      xml = removeRowByAnchor(xml, '{{SUBTOTAL}}');
    }
    if (ppnPersen > 0) {
      xml = xml.split('{{PPN_LABEL}}').join(escapeXml(mode.ppnLabelFormat(ppnPersen)));
      xml = xml.split('{{PPN}}').join(escapeXml(App.hitung.formatAngka(hasil.ppn)));
    } else {
      xml = removeRowByAnchor(xml, '{{PPN_LABEL}}');
    }

    xml = xml.split('{{GRANDTOTAL}}').join(escapeXml(App.hitung.formatAngka(hasil.total)));

    /* ---- 4. Keterangan & gambar tanda tangan (SEBELUM {{NAMA_TTD}} diganti) ---- */
    xml = removeParagraphByAnchor(xml, '{{TTD_IMG}}');

    var keteranganLines = String(data.keterangan || '')
      .replace(/\r\n?/g, '\n')
      .split('\n')
      .map(function (s) { return s.trim(); })
      .filter(function (s) { return s.length > 0; });

    if (keteranganLines.length === 0) {
      while (xml.indexOf('{{KETERANGAN_ITEM}}') !== -1) {
        var beforeRemove = xml;
        xml = removeEnclosingRun(xml, '{{KETERANGAN_ITEM}}');
        if (xml === beforeRemove) break;
      }
    } else {
      while (xml.indexOf('{{KETERANGAN_ITEM}}') !== -1) {
        var para = findParagraph(xml, '{{KETERANGAN_ITEM}}');
        if (!para) break;
        var ketXml = '';
        for (var k = 0; k < keteranganLines.length; k++) {
          var p = para.template.replace(/<w:vanish\/>/g, '');
          p = p.split('{{KETERANGAN_ITEM}}').join(escapeXml(keteranganLines[k]));
          ketXml += p;
        }
        xml = xml.slice(0, para.pStart) + ketXml + xml.slice(para.pEnd);
      }
    }

    if (data.denganTtd === false) {
      xml = removeSignatureImage(xml);
    }

    /* ---- 5. Replacement skalar ---- */
    var nomor = String(data.nomor || '').trim() || '-';
    var namaClient = String(data.namaClient || '').trim() || '-';
    var tanggalIndo = formatTanggalIndo(data.tanggal) || '-';
    var namaTtd = String(data.namaTtd || '').trim() || mode.defaultNamaTtd;
    var terbilangText = App.hitung.terbilang(hasil.total);

    xml = xml.split('{{NOMOR}}').join(escapeXml(nomor));
    xml = xml.split('{{TANGGAL}}').join(escapeXml(tanggalIndo));
    xml = xml.split('{{NAMA_CLIENT}}').join(escapeXml(namaClient));
    xml = xml.split('{{TERBILANG}}').join(escapeXml(terbilangText));
    xml = xml.split('{{NAMA_TTD}}').join(escapeXml(namaTtd));

    if (mode.hasKontakTtd) {
      var kontakTtd = String(data.kontakTtd || '').trim() || mode.defaultKontakTtd;
      // Tanda kurung sudah tertulis di template; buang kalau ikut terketik.
      kontakTtd = kontakTtd.replace(/^\(\s*/, '').replace(/\s*\)$/, '');
      xml = xml.split('{{KONTAK_TTD}}').join(escapeXml(kontakTtd));
    }

    if (mode.showPoFields) {
      var poDate = String(data.poDate || '').trim() || mode.poDateDefault || '-';
      var poNo = String(data.poNo || '').trim() || mode.poNoDefault || '-';
      xml = xml.split('{{PO_DATE}}').join(escapeXml(poDate));
      xml = xml.split('{{PO_NO}}').join(escapeXml(poNo));
    }

    if (mode.showPerihal) {
      var perihal = String(data.perihal || '').trim() || App.config.DEFAULT_PERIHAL;
      xml = xml.split('{{PERIHAL}}').join(escapeXml(perihal));
    }

    if (mode.showLampiran) {
      var lampiran = String(data.lampiran || '').trim() || App.config.DEFAULT_LAMPIRAN;
      xml = xml.split('{{LAMPIRAN}}').join(escapeXml(lampiran));
    }

    if (mode.hasAlamat) {
      var alamatClient = String(data.alamatClient || '').replace(/\r\n?/g, '\n').trim() || '-';
      if (mode.alamatMultiline) {
        var alamatRuns = alamatClient
          .split('\n')
          .map(function (line) {
            return '<w:t xml:space="preserve">' + escapeXml(line) + '</w:t>';
          })
          .join('<w:br/>');
        xml = xml.split('<w:t>{{ALAMAT_CLIENT}}</w:t>').join(alamatRuns);
        xml = xml.split('{{ALAMAT_CLIENT}}').join(escapeXml(alamatClient));
      } else {
        var alamatSatuBaris = alamatClient.replace(/\n+/g, ' ');
        xml = xml.split('{{ALAMAT_CLIENT}}').join(escapeXml(alamatSatuBaris));
      }
    }

    /* ---- 6. Validasi tidak ada placeholder tersisa ---- */
    if (xml.indexOf('{{') !== -1) {
      var sisa = findRemainingPlaceholders(xml);
      throw new Error(
        'Unduhan dibatalkan. Placeholder belum terisi: ' +
        (sisa.length > 0 ? sisa.join(', ') : '{{')
      );
    }

    zip.file('word/document.xml', xml);
    var blob = await zip.generateAsync({
      type: 'blob',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    });

    return {
      blob: blob,
      fileName: namaFile(data),
    };
  }

  function siapkanTemplate() {
    ['pt', 'cv'].forEach(function (e) {
      ['invoice', 'penawaran'].forEach(function (j) {
        loadTemplate(App.config.getMode(e, j)).catch(function () {});
      });
    });
  }

  App.docx = {
    siapkanTemplate: siapkanTemplate,
    buat: buat,
    namaFile: namaFile,
    formatTanggalIndo: formatTanggalIndo,
    repairSplitPlaceholders: repairSplitPlaceholders,
  };
})(window);