(function (global) {
  'use strict';

  var App = global.App = global.App || {};

  var KEY_DRAFT = 'gd_draft_v2';
  var KEY_RIWAYAT = 'gd_riwayat_v2';
  var KEY_KLIEN = 'gd_klien_v2';
  var KEY_TEMA = 'gd_tema_v2';
  var KEY_ACCESS_CODE = 'gd_pdf_access_code_v2';

  var MAX_KLIEN = 500;

  function maxRiwayat() {
    return (App.config && App.config.MAX_RIWAYAT) ? App.config.MAX_RIWAYAT : 200;
  }

  function cloneData(obj) {
    try {
      return JSON.parse(JSON.stringify(obj));
    } catch (e) {
      return null;
    }
  }

  function readJson(key, fallback) {
    try {
      var raw = global.localStorage.getItem(key);
      if (!raw) return fallback;
      var parsed = JSON.parse(raw);
      return parsed == null ? fallback : parsed;
    } catch (e) {
      return fallback;
    }
  }

  function writeJson(key, value) {
    try {
      global.localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (e) {
      return false;
    }
  }

  function removeKey(key) {
    try {
      global.localStorage.removeItem(key);
      return true;
    } catch (e) {
      return false;
    }
  }

  function normalizeClientKey(nama) {
    return String(nama || '').trim().toLowerCase().replace(/\s+/g, ' ');
  }

  function cleanAlamat(alamat) {
    var s = String(alamat == null ? '' : alamat).replace(/\r\n?/g, '\n').trim();
    return s === '-' ? '' : s;
  }

  function generateId() {
    return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  }

  function isValidDocData(d) {
    if (!d || typeof d !== 'object' || Array.isArray(d)) return false;
    if (d.entitas !== 'pt' && d.entitas !== 'cv') return false;
    if (d.jenis !== 'invoice' && d.jenis !== 'penawaran') return false;
    if (!Array.isArray(d.items)) return false;
    return true;
  }

  /* ===================== Draft ===================== */

  function simpanDraft(data) {
    if (!isValidDocData(data)) return false;
    var salinan = cloneData(data);
    if (!salinan) return false;
    return writeJson(KEY_DRAFT, {
      updatedAt: new Date().toISOString(),
      data: salinan,
    });
  }

  function ambilDraft() {
    var stored = readJson(KEY_DRAFT, null);
    if (!stored || typeof stored !== 'object') return null;
    var doc = stored.data || stored;
    return isValidDocData(doc) ? cloneData(doc) : null;
  }

  function hapusDraft() {
    return removeKey(KEY_DRAFT);
  }

  /* ===================== Riwayat ===================== */

  function readRiwayatRaw() {
    var list = readJson(KEY_RIWAYAT, []);
    return Array.isArray(list) ? list : [];
  }

  function writeRiwayatSafe(list) {
    var limit = maxRiwayat();
    var trimmed = list.slice(0, limit);
    if (writeJson(KEY_RIWAYAT, trimmed)) return true;

    // Jika kapasitas localStorage penuh, kurangi riwayat terlama lalu coba lagi
    while (trimmed.length > 10) {
      trimmed = trimmed.slice(0, Math.floor(trimmed.length * 0.75));
      if (writeJson(KEY_RIWAYAT, trimmed)) return true;
    }
    return false;
  }

  function kunciDokumen(d) {
    return [d.entitas, d.jenis, d.nomor, normalizeClientKey(d.namaClient)].join('|');
  }

  function hapusRiwayat(id) {
    writeRiwayatSafe(readRiwayatRaw().filter(function (e) { return e && e.id !== id; }));
  }

  function tambahRiwayat(data, meta) {
    if (!isValidDocData(data)) return null;
    var salinan = cloneData(data);
    if (!salinan) return null;

    var info = meta && typeof meta === 'object' ? meta : {};
    var totalVal = typeof info.total === 'number' ? info.total : null;
    if (totalVal === null && App.hitung && typeof App.hitung.total === 'function') {
      totalVal = App.hitung.total(salinan.items, salinan.diskon, salinan.ppnPersen).total;
    }

    var fileName = info.fileName || '';
    if (!fileName && App.docx && typeof App.docx.namaFile === 'function') {
      fileName = App.docx.namaFile(salinan);
    }

    var entry = {
      id: generateId(),
      savedAt: new Date().toISOString(),
      fileName: fileName,
      total: Number.isFinite(totalVal) ? totalVal : 0,
      data: salinan,
    };

    // Satu dokumen (entitas, jenis, nomor, klien) cukup satu entri
    var kunci = kunciDokumen(salinan);
    var list = readRiwayatRaw().filter(function (e) {
      return !(e && e.data && kunciDokumen(e.data) === kunci);
    });
    list.unshift(entry);
    writeRiwayatSafe(list);
    return cloneData(entry);
  }

  function daftarRiwayat(query) {
    var list = readRiwayatRaw();
    var q = String(query == null ? '' : query).trim().toLowerCase();
    if (!q) return cloneData(list) || [];

    var filtered = list.filter(function (entry) {
      if (!entry || !entry.data) return false;
      var d = entry.data;
      var hay = [
        entry.fileName || '',
        d.nomor || '',
        d.namaClient || '',
        d.poNo || '',
        d.perihal || '',
        d.entitas || '',
        d.jenis || '',
      ].join(' ').toLowerCase();

      if (hay.indexOf(q) !== -1) return true;

      if (Array.isArray(d.items)) {
        for (var i = 0; i < d.items.length; i++) {
          var namaItem = d.items[i] && d.items[i].nama ? String(d.items[i].nama).toLowerCase() : '';
          if (namaItem.indexOf(q) !== -1) return true;
        }
      }
      return false;
    });

    return cloneData(filtered) || [];
  }

  /* ===================== Buku Klien ===================== */

  function readKlienRaw() {
    var list = readJson(KEY_KLIEN, []);
    return Array.isArray(list) ? list : [];
  }

  function simpanKlien(nama, alamat) {
    var cleanNama = String(nama == null ? '' : nama).trim();
    if (!cleanNama || cleanNama === '-') return false;

    var key = normalizeClientKey(cleanNama);
    var alamatBaru = cleanAlamat(alamat);
    var now = new Date().toISOString();
    var list = readKlienRaw();
    var foundIndex = -1;

    for (var i = 0; i < list.length; i++) {
      if (list[i] && normalizeClientKey(list[i].nama) === key) {
        foundIndex = i;
        break;
      }
    }

    if (foundIndex !== -1) {
      var existing = list[foundIndex];
      list.splice(foundIndex, 1);
      list.unshift({
        nama: cleanNama,
        alamat: alamatBaru || cleanAlamat(existing.alamat),
        updatedAt: now,
      });
    } else {
      list.unshift({
        nama: cleanNama,
        alamat: alamatBaru,
        updatedAt: now,
      });
    }

    if (list.length > MAX_KLIEN) {
      list = list.slice(0, MAX_KLIEN);
    }

    return writeJson(KEY_KLIEN, list);
  }

  function cariKlien(query) {
    var list = readKlienRaw();
    var q = String(query == null ? '' : query).trim().toLowerCase();
    if (!q) {
      return cloneData(list.slice(0, 20)) || [];
    }

    var starts = [];
    var contains = [];

    for (var i = 0; i < list.length; i++) {
      var item = list[i];
      if (!item || !item.nama) continue;
      var namaLow = String(item.nama).toLowerCase();
      var alamatLow = String(item.alamat || '').toLowerCase();
      if (namaLow.indexOf(q) === 0) {
        starts.push(item);
      } else if (namaLow.indexOf(q) !== -1 || alamatLow.indexOf(q) !== -1) {
        contains.push(item);
      }
    }

    return cloneData(starts.concat(contains).slice(0, 15)) || [];
  }

  /* ===================== Ekspor & Impor JSON ===================== */

  function ekspor() {
    var payload = {
      app: 'generator-dokumen',
      version: 1,
      exportedAt: new Date().toISOString(),
      riwayat: readRiwayatRaw(),
      klien: readKlienRaw(),
    };
    return JSON.stringify(payload, null, 2);
  }

  function normalizeHistoryEntry(raw) {
    if (!raw || typeof raw !== 'object' || !isValidDocData(raw.data)) return null;
    var salinan = cloneData(raw.data);
    if (!salinan) return null;
    var savedAt = typeof raw.savedAt === 'string' && !Number.isNaN(Date.parse(raw.savedAt))
      ? raw.savedAt
      : new Date().toISOString();
    var totalVal = Number(raw.total);
    if (!Number.isFinite(totalVal) && App.hitung && typeof App.hitung.total === 'function') {
      totalVal = App.hitung.total(salinan.items, salinan.diskon, salinan.ppnPersen).total;
    }
    var fileName = typeof raw.fileName === 'string' ? raw.fileName : '';
    if (!fileName && App.docx && typeof App.docx.namaFile === 'function') {
      fileName = App.docx.namaFile(salinan);
    }
    return {
      id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : generateId(),
      savedAt: savedAt,
      fileName: fileName,
      total: Number.isFinite(totalVal) ? totalVal : 0,
      data: salinan,
    };
  }

  function historySignature(entry) {
    var d = entry.data || {};
    return [
      entry.savedAt || '',
      d.entitas || '',
      d.jenis || '',
      d.nomor || '',
      d.namaClient || '',
      String(entry.total || 0),
    ].join('|');
  }

  function impor(jsonInput) {
    var parsed;
    if (typeof jsonInput === 'string') {
      if (!jsonInput.trim()) {
        throw new Error('File cadangan kosong.');
      }
      try {
        parsed = JSON.parse(jsonInput);
      } catch (e) {
        throw new Error('File rusak atau bukan format JSON yang valid.');
      }
    } else if (jsonInput && typeof jsonInput === 'object') {
      parsed = jsonInput;
    } else {
      throw new Error('Format data impor tidak dikenal.');
    }

    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('Struktur file cadangan tidak valid.');
    }

    var hasRiwayat = Object.prototype.hasOwnProperty.call(parsed, 'riwayat');
    var hasKlien = Object.prototype.hasOwnProperty.call(parsed, 'klien');
    if (!hasRiwayat && !hasKlien) {
      throw new Error('File tidak berisi data riwayat maupun buku klien.');
    }
    if (hasRiwayat && !Array.isArray(parsed.riwayat)) {
      throw new Error('Bagian riwayat pada file rusak.');
    }
    if (hasKlien && !Array.isArray(parsed.klien)) {
      throw new Error('Bagian buku klien pada file rusak.');
    }

    // Validasi & gabung riwayat
    var incomingRiwayat = hasRiwayat ? parsed.riwayat : [];
    var validIncomingRiwayat = [];
    for (var i = 0; i < incomingRiwayat.length; i++) {
      var norm = normalizeHistoryEntry(incomingRiwayat[i]);
      if (!norm) {
        throw new Error('Terdapat entri riwayat yang rusak di dalam file.');
      }
      validIncomingRiwayat.push(norm);
    }

    var existingRiwayat = readRiwayatRaw();
    var seenId = {};
    var seenSig = {};
    var mergedRiwayat = [];

    for (var r = 0; r < existingRiwayat.length; r++) {
      var ex = normalizeHistoryEntry(existingRiwayat[r]);
      if (!ex) continue;
      seenId[ex.id] = true;
      seenSig[historySignature(ex)] = true;
      mergedRiwayat.push(ex);
    }

    var riwayatBaru = 0;
    for (var n = 0; n < validIncomingRiwayat.length; n++) {
      var inc = validIncomingRiwayat[n];
      var sig = historySignature(inc);
      if (seenId[inc.id] || seenSig[sig]) continue;
      seenId[inc.id] = true;
      seenSig[sig] = true;
      mergedRiwayat.push(inc);
      riwayatBaru++;
    }

    mergedRiwayat.sort(function (a, b) {
      return Date.parse(b.savedAt) - Date.parse(a.savedAt);
    });
    mergedRiwayat = mergedRiwayat.slice(0, maxRiwayat());

    // Validasi & gabung buku klien
    var incomingKlien = hasKlien ? parsed.klien : [];
    var validIncomingKlien = [];
    for (var k = 0; k < incomingKlien.length; k++) {
      var kl = incomingKlien[k];
      if (!kl || typeof kl !== 'object' || typeof kl.nama !== 'string' || !kl.nama.trim()) {
        throw new Error('Terdapat entri buku klien yang rusak di dalam file.');
      }
      validIncomingKlien.push({
        nama: kl.nama.trim(),
        alamat: cleanAlamat(kl.alamat),
        updatedAt: typeof kl.updatedAt === 'string' && !Number.isNaN(Date.parse(kl.updatedAt))
          ? kl.updatedAt
          : new Date().toISOString(),
      });
    }

    var existingKlien = readKlienRaw();
    var clientMap = {};
    for (var c = 0; c < existingKlien.length; c++) {
      var ec = existingKlien[c];
      if (!ec || !ec.nama) continue;
      clientMap[normalizeClientKey(ec.nama)] = {
        nama: String(ec.nama).trim(),
        alamat: cleanAlamat(ec.alamat),
        updatedAt: ec.updatedAt || '',
      };
    }

    var klienBaru = 0;
    for (var m = 0; m < validIncomingKlien.length; m++) {
      var ic = validIncomingKlien[m];
      var cKey = normalizeClientKey(ic.nama);
      if (!clientMap[cKey]) {
        clientMap[cKey] = ic;
        klienBaru++;
      } else {
        var cur = clientMap[cKey];
        var incTime = Date.parse(ic.updatedAt) || 0;
        var curTime = Date.parse(cur.updatedAt) || 0;
        if (incTime > curTime) {
          clientMap[cKey] = {
            nama: ic.nama,
            alamat: ic.alamat || cur.alamat,
            updatedAt: ic.updatedAt,
          };
        } else if (!cur.alamat && ic.alamat) {
          cur.alamat = ic.alamat;
        }
      }
    }

    var mergedKlien = Object.keys(clientMap).map(function (key) {
      return clientMap[key];
    });
    mergedKlien.sort(function (a, b) {
      return (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0);
    });
    mergedKlien = mergedKlien.slice(0, MAX_KLIEN);

    writeRiwayatSafe(mergedRiwayat);
    writeJson(KEY_KLIEN, mergedKlien);

    return {
      riwayatBaru: riwayatBaru,
      klienBaru: klienBaru,
      totalRiwayat: mergedRiwayat.length,
      totalKlien: mergedKlien.length,
    };
  }

  /* ===================== Preferensi Tema & Kode Akses PDF ===================== */

  function ambilTema() {
    try {
      var t = global.localStorage.getItem(KEY_TEMA);
      return t === 'light' || t === 'dark' ? t : '';
    } catch (e) {
      return '';
    }
  }

  function simpanTema(tema) {
    if (tema !== 'light' && tema !== 'dark') {
      return removeKey(KEY_TEMA);
    }
    try {
      global.localStorage.setItem(KEY_TEMA, tema);
      return true;
    } catch (e) {
      return false;
    }
  }

  function ambilKodeAkses() {
    try {
      return global.localStorage.getItem(KEY_ACCESS_CODE) || '';
    } catch (e) {
      return '';
    }
  }

  function simpanKodeAkses(kode) {
    try {
      global.localStorage.setItem(KEY_ACCESS_CODE, String(kode || '').trim());
      return true;
    } catch (e) {
      return false;
    }
  }

  function hapusKodeAkses() {
    return removeKey(KEY_ACCESS_CODE);
  }

  App.storage = {
    simpanDraft: simpanDraft,
    ambilDraft: ambilDraft,
    hapusDraft: hapusDraft,
    tambahRiwayat: tambahRiwayat,
    daftarRiwayat: daftarRiwayat,
    hapusRiwayat: hapusRiwayat,
    simpanKlien: simpanKlien,
    cariKlien: cariKlien,
    ekspor: ekspor,
    impor: impor,
    ambilTema: ambilTema,
    simpanTema: simpanTema,
    ambilKodeAkses: ambilKodeAkses,
    simpanKodeAkses: simpanKodeAkses,
    hapusKodeAkses: hapusKodeAkses,
  };
})(window);