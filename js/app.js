(function (global) {
  'use strict';

  var App = global.App = global.App || {};

  /* ===================== State Aplikasi ===================== */
  var state = {
    entitas: 'pt',
    jenis: 'invoice',
    isDirty: false,
    hasDownloaded: false,
    undoSnapshot: null,
    nomorRequestSeq: 0,
    driveNumbers: {},
    pendingPdfAfterAccess: false,
    draftTimer: null,
    activeSuggestionIndex: -1,
    currentSuggestions: [],
  };

  /* ===================== Referensi DOM ===================== */
  var el = {};

  function cacheElements() {
    var ids = [
      'pageTitle',
      'btnEntitasPt', 'btnEntitasCv', 'btnJenisInvoice', 'btnJenisPenawaran', 'entityFullName',
      'btnDrive', 'driveDot', 'driveBtnLabel', 'btnRiwayat', 'riwayatCount', 'btnDokumenBaru', 'btnTema',
      'confirmNewBar', 'btnConfirmNewYes', 'btnConfirmNewNo', 'driveStatusBar',
      'gemPanel', 'btnCopyGemPrompt', 'btnUndoGem', 'btnToggleGem', 'gemBody',
      'btnPasteClipboard', 'gemTextarea', 'btnParseGem', 'gemStatus', 'gemFailedBox', 'gemFailedList',
      'nomor', 'btnRefreshNomor', 'nomorHint', 'tanggal',
      'poFieldsRow', 'poDateLabel', 'poDate', 'poNoLabel', 'poNo',
      'penawaranFieldsRow', 'perihalField', 'perihal', 'lampiranField', 'lampiran',
      'namaClientLabel', 'namaClient', 'clientSuggestions', 'alamatField', 'alamatClient',
      'itemNameHeader', 'itemHargaHeader', 'itemsBody', 'btnAddItem',
      'diskon', 'diskonType', 'ppn',
      'extraDetails', 'extraSummaryInfo', 'keteranganChips', 'keterangan', 'namaTtd', 'kontakTtdField', 'kontakTtd', 'denganTtd',
      'summaryPanel', 'sumTotal', 'sumTerbilang', 'rowSubtotal', 'sumSubtotal', 'rowDiskon', 'sumDiskon',
      'rowPpn', 'sumPpnLabel', 'sumPpn', 'checkSection', 'checkList',
      'btnDownloadDocx', 'btnDownloadPdf', 'downloadStatus', 'filenamePreview',
      'riwayatModal', 'btnCloseRiwayat', 'riwayatSearch', 'btnExportJson', 'btnImportJson', 'importJsonInput', 'riwayatStatus', 'riwayatList',
      'accessModal', 'btnCloseAccess', 'accessForm', 'accessCodeInput', 'accessCodeMsg', 'btnCancelAccess', 'btnSubmitAccess',
    ];
    for (var i = 0; i < ids.length; i++) {
      el[ids[i]] = document.getElementById(ids[i]);
    }
  }

  /* ===================== Helper Umum ===================== */

  function todayIsoLocal() {
    var d = new Date();
    var y = d.getFullYear();
    var m = String(d.getMonth() + 1).padStart(2, '0');
    var day = String(d.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  }

  function parseIsoParts(iso) {
    var fallback = todayIsoLocal();
    var raw = /^\d{4}-\d{2}-\d{2}$/.test(String(iso || '')) ? String(iso) : fallback;
    var parts = raw.split('-').map(Number);
    return {
      year: parts[0],
      monthIndex: parts[1] - 1,
      day: parts[2],
    };
  }

  function getRomawiYear(iso) {
    var p = parseIsoParts(iso);
    return {
      romawi: App.config.ROMAWI[p.monthIndex] || 'I',
      tahun: String(p.year),
    };
  }

  function currentMode() {
    return App.config.getMode(state.entitas, state.jenis);
  }

  function formatNomor(numberVal, mode, isoDate, romawiOverride) {
    var ry = getRomawiYear(isoDate);
    var romawi = romawiOverride || ry.romawi;
    var numStr;
    if (typeof numberVal === 'number' && Number.isFinite(numberVal) && numberVal >= 0) {
      numStr = String(Math.floor(numberVal)).padStart(mode.nomorWidth, '0');
    } else {
      var digits = String(numberVal == null ? '' : numberVal).replace(/\D/g, '');
      numStr = digits
        ? String(parseInt(digits, 10)).padStart(mode.nomorWidth, '0')
        : mode.defaultNomorNumber;
    }
    return numStr + '/' + mode.nomorPrefix + '/' + romawi + '/' + ry.tahun;
  }

  function digitsOnlyStripLeadingZero(raw) {
    var digits = String(raw == null ? '' : raw).replace(/\D/g, '');
    return digits.replace(/^0+(?=\d)/, '');
  }

  function formatRibuanDigits(digits) {
    if (!digits) return '';
    return String(digits).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  }

  function applyThousandsMask(inputEl) {
    var val = inputEl.value;
    var selStart = typeof inputEl.selectionStart === 'number' ? inputEl.selectionStart : val.length;
    var cursorFromEnd = val.length - selStart;
    var digits = digitsOnlyStripLeadingZero(val);
    var formatted = formatRibuanDigits(digits);
    inputEl.value = formatted;
    if (document.activeElement === inputEl && typeof inputEl.setSelectionRange === 'function') {
      var pos = Math.max(0, formatted.length - cursorFromEnd);
      inputEl.setSelectionRange(pos, pos);
    }
  }

  function sanitizeDecimalInput(inputEl) {
    var raw = inputEl.value;
    var cleaned = raw.replace(/[^0-9.,]/g, '');
    if (cleaned !== raw) {
      inputEl.value = cleaned;
    }
  }

  function setStatusEl(target, text, kind) {
    if (!target) return;
    target.textContent = text || '';
    target.className = target.className
      .replace(/\bis-danger\b|\bis-warning\b|\bis-ok\b/g, '')
      .trim();
    if (kind) {
      target.classList.add('is-' + kind);
    }
  }

  function isEditableElement(node) {
    if (!node) return false;
    var tag = node.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    return Boolean(node.isContentEditable);
  }

  function downloadBlob(blob, fileName) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    global.setTimeout(function () {
      URL.revokeObjectURL(url);
    }, 1000);
  }

  function blobToBase64(blob) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () {
        var res = String(reader.result || '');
        var idx = res.indexOf(',');
        resolve(idx !== -1 ? res.slice(idx + 1) : res);
      };
      reader.onerror = function () {
        reject(new Error('Gagal membaca dokumen untuk dikonversi ke PDF.'));
      };
      reader.readAsDataURL(blob);
    });
  }

  /* ===================== Tema ===================== */

  function getEffectiveTheme() {
    var saved = App.storage.ambilTema();
    if (saved === 'light' || saved === 'dark') return saved;
    if (global.matchMedia && global.matchMedia('(prefers-color-scheme: dark)').matches) {
      return 'dark';
    }
    return 'light';
  }

  function applyTheme(theme) {
    if (theme === 'light' || theme === 'dark') {
      document.documentElement.setAttribute('data-theme', theme);
    } else {
      document.documentElement.removeAttribute('data-theme');
    }
    var active = getEffectiveTheme();
    el.btnTema.textContent = active === 'dark' ? 'Terang' : 'Gelap';
    el.btnTema.setAttribute('aria-label', active === 'dark' ? 'Ubah ke tema terang' : 'Ubah ke tema gelap');
  }

  function toggleTheme() {
    var next = getEffectiveTheme() === 'dark' ? 'light' : 'dark';
    App.storage.simpanTema(next);
    applyTheme(next);
  }

  /* ===================== Pengumpulan & Pembacaan Form ===================== */

  function readRawItemRows() {
    var rows = el.itemsBody.querySelectorAll('tr');
    var result = [];
    for (var i = 0; i < rows.length; i++) {
      var tr = rows[i];
      var namaRaw = tr.querySelector('.f-nama').value;
      var qtyRaw = tr.querySelector('.f-qty').value;
      var hargaRaw = tr.querySelector('.f-harga').value;

      var nama = namaRaw.trim();
      var qtyParsed = qtyRaw.trim() === '' ? null : App.parser.desimal(qtyRaw);
      var hargaParsed = hargaRaw.trim() === '' ? 0 : App.parser.uang(hargaRaw);

      var isBlank = !nama && hargaRaw.trim() === '' && (qtyRaw.trim() === '' || qtyRaw.trim() === '1');
      result.push({
        tr: tr,
        index: i + 1,
        nama: nama,
        qtyRaw: qtyRaw.trim(),
        qty: qtyParsed,
        hargaRaw: hargaRaw.trim(),
        harga: hargaParsed,
        isBlank: isBlank,
      });
    }
    return result;
  }

  function readDiskonInput() {
    var tipe = el.diskonType.value === 'percent' ? 'percent' : 'nominal';
    var raw = el.diskon.value.trim();
    if (!raw) {
      return { tipe: tipe, nilai: 0, valid: true };
    }
    var parsed = tipe === 'percent' ? App.parser.desimal(raw) : App.parser.uang(raw);
    if (parsed === null) {
      return { tipe: tipe, nilai: 0, valid: false };
    }
    return { tipe: tipe, nilai: parsed, valid: true };
  }

  function readPpnInput() {
    var raw = el.ppn.value.trim();
    if (!raw) return { nilai: 0, valid: true };
    var parsed = App.parser.desimal(raw);
    if (parsed === null || parsed < 0) {
      return { nilai: 0, valid: false };
    }
    return { nilai: parsed, valid: true };
  }

  function collectFormData(options) {
    var includeBlankRows = options && options.includeBlankRows;
    var rawRows = readRawItemRows();
    var items = [];

    for (var i = 0; i < rawRows.length; i++) {
      var r = rawRows[i];
      if (!includeBlankRows && r.isBlank) continue;
      items.push({
        nama: r.nama,
        qty: r.qty !== null ? r.qty : 0,
        harga: r.harga !== null ? r.harga : 0,
      });
    }

    if (includeBlankRows && items.length === 0) {
      items.push({ nama: '', qty: 1, harga: 0 });
    }

    var disk = readDiskonInput();
    var ppnInfo = readPpnInput();

    return {
      entitas: state.entitas,
      jenis: state.jenis,
      nomor: el.nomor.value.trim(),
      tanggal: el.tanggal.value || todayIsoLocal(),
      poNo: el.poNo.value.trim(),
      poDate: el.poDate.value.trim(),
      perihal: el.perihal.value.trim(),
      lampiran: el.lampiran.value.trim(),
      namaClient: el.namaClient.value.trim(),
      alamatClient: el.alamatClient.value.trim(),
      items: items,
      diskon: { tipe: disk.tipe, nilai: disk.nilai },
      ppnPersen: ppnInfo.nilai,
      keterangan: el.keterangan.value,
      namaTtd: el.namaTtd.value.trim(),
      kontakTtd: el.kontakTtd.value.trim(),
      denganTtd: el.denganTtd.value !== '0',
    };
  }

  /* ===================== Render Tabel Item ===================== */

  function createItemRow(item) {
    var mode = currentMode();
    var tr = document.createElement('tr');

    var tdNo = document.createElement('td');
    tdNo.className = 'col-no';
    tdNo.setAttribute('data-label', 'Item');

    var tdNama = document.createElement('td');
    tdNama.className = 'col-nama';
    tdNama.setAttribute('data-label', mode.itemNameHeader);
    var inNama = document.createElement('input');
    inNama.type = 'text';
    inNama.className = 'f-nama';
    inNama.placeholder = 'Nama barang / jasa';
    inNama.autocomplete = 'off';
    inNama.setAttribute('aria-label', mode.itemNameHeader);
    inNama.value = item && item.nama ? item.nama : '';
    tdNama.appendChild(inNama);

    var tdQty = document.createElement('td');
    tdQty.className = 'col-qty';
    tdQty.setAttribute('data-label', 'Qty');
    var inQty = document.createElement('input');
    inQty.type = 'text';
    inQty.className = 'f-qty num-input';
    inQty.setAttribute('inputmode', 'decimal');
    inQty.autocomplete = 'off';
    inQty.setAttribute('aria-label', 'Qty');
    if (item && item.qty != null && item.qty !== '') {
      inQty.value = typeof item.qty === 'number' ? App.hitung.formatQty(item.qty) : String(item.qty);
    } else {
      inQty.value = '1';
    }
    tdQty.appendChild(inQty);

    var tdHarga = document.createElement('td');
    tdHarga.className = 'col-harga';
    tdHarga.setAttribute('data-label', mode.itemHargaHeader);
    var inHarga = document.createElement('input');
    inHarga.type = 'text';
    inHarga.className = 'f-harga num-input';
    inHarga.setAttribute('inputmode', 'numeric');
    inHarga.autocomplete = 'off';
    inHarga.placeholder = '0';
    inHarga.setAttribute('aria-label', mode.itemHargaHeader);
    if (item && item.harga != null && Number(item.harga) > 0) {
      inHarga.value = App.hitung.formatAngka(item.harga);
    } else {
      inHarga.value = '';
    }
    tdHarga.appendChild(inHarga);

    var tdJumlah = document.createElement('td');
    tdJumlah.className = 'col-jumlah f-jumlah';
    tdJumlah.setAttribute('data-label', 'Jumlah');
    tdJumlah.textContent = '0';

    var tdAksi = document.createElement('td');
    tdAksi.className = 'col-aksi';
    var btnDel = document.createElement('button');
    btnDel.type = 'button';
    btnDel.className = 'btn-del-row';
    btnDel.setAttribute('aria-label', 'Hapus baris');
    btnDel.title = 'Hapus baris';
    btnDel.innerHTML = '&times;';
    tdAksi.appendChild(btnDel);

    tr.appendChild(tdNo);
    tr.appendChild(tdNama);
    tr.appendChild(tdQty);
    tr.appendChild(tdHarga);
    tr.appendChild(tdJumlah);
    tr.appendChild(tdAksi);

    inNama.addEventListener('input', function () {
      markDirty();
      recalcAndSave();
    });

    inQty.addEventListener('input', function () {
      sanitizeDecimalInput(inQty);
      markDirty();
      recalcAndSave();
    });

    inHarga.addEventListener('input', function () {
      applyThousandsMask(inHarga);
      markDirty();
      recalcAndSave();
    });

    // Enter di kolom harga menambah baris dan fokus ke nama item baru
    inHarga.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        var nextRow = addItemRow({ nama: '', qty: 1, harga: 0 });
        var nextInput = nextRow.querySelector('.f-nama');
        if (nextInput) nextInput.focus();
      }
    });

    btnDel.addEventListener('click', function () {
      if (el.itemsBody.children.length <= 1) {
        inNama.value = '';
        inQty.value = '1';
        inHarga.value = '';
        markDirty();
        recalcAndSave();
        inNama.focus();
        return;
      }
      tr.remove();
      renumberItemRows();
      markDirty();
      recalcAndSave();
    });

    return tr;
  }

  function addItemRow(item) {
    var tr = createItemRow(item);
    el.itemsBody.appendChild(tr);
    renumberItemRows();
    recalc();
    return tr;
  }

  function setItemRows(items) {
    el.itemsBody.innerHTML = '';
    var list = Array.isArray(items) && items.length > 0
      ? items
      : [{ nama: '', qty: 1, harga: 0 }];
    for (var i = 0; i < list.length; i++) {
      el.itemsBody.appendChild(createItemRow(list[i]));
    }
    renumberItemRows();
  }

  function renumberItemRows() {
    var mode = currentMode();
    var rows = el.itemsBody.querySelectorAll('tr');
    for (var i = 0; i < rows.length; i++) {
      rows[i].querySelector('.col-no').textContent = String(i + 1);
      rows[i].querySelector('.col-nama').setAttribute('data-label', mode.itemNameHeader);
      rows[i].querySelector('.col-harga').setAttribute('data-label', mode.itemHargaHeader);
    }
  }

  /* ===================== Validasi Sebelum Unduh ===================== */

  function validateForm(data, rawRows, hasil, diskInfo, ppnInfo) {
    var blockers = [];
    var warnings = [];

    if (!data.namaClient) {
      blockers.push('Nama klien masih kosong.');
    }

    var validItemCount = 0;
    var hasZeroPrice = false;
    var hasMissingName = false;
    var hasInvalidQty = false;
    var hasInvalidPrice = false;

    for (var i = 0; i < rawRows.length; i++) {
      var r = rawRows[i];
      if (r.isBlank) continue;

      if (!r.nama) {
        hasMissingName = true;
      }
      if (r.qty === null || r.qty <= 0) {
        hasInvalidQty = true;
      }
      if (r.harga === null) {
        hasInvalidPrice = true;
      }

      if (r.nama && r.qty !== null && r.qty > 0 && r.harga !== null) {
        validItemCount++;
        if (r.harga === 0) {
          hasZeroPrice = true;
        }
      }
    }

    if (hasMissingName) {
      blockers.push('Ada baris item tanpa nama.');
    }
    if (hasInvalidQty) {
      blockers.push('Ada baris item dengan qty 0 atau tidak valid.');
    }
    if (hasInvalidPrice) {
      blockers.push('Ada baris item dengan format harga tidak valid.');
    }
    if (validItemCount === 0) {
      blockers.push('Belum ada item yang terisi.');
    }

    if (!diskInfo.valid) {
      blockers.push('Format nilai diskon tidak valid.');
    }
    if (!ppnInfo.valid) {
      blockers.push('Format nilai PPN tidak valid.');
    }
    if (hasil.diskon > hasil.subtotal && validItemCount > 0) {
      blockers.push('Diskon melebihi subtotal.');
    }

    // Peringatan (tidak memblokir unduhan)
    var nomorPrefixPart = (data.nomor.split('/')[0] || '').trim();
    var nomorAngka = /^\d+$/.test(nomorPrefixPart) ? parseInt(nomorPrefixPart, 10) : null;

    if (nomorAngka === null || nomorAngka === 0) {
      warnings.push(
        App.drive.isConnected()
          ? 'Nomor surat masih 000/default. Klik Ambil ulang atau isi nomor secara manual.'
          : 'Nomor surat masih 000/default (belum login Google Drive).'
      );
    } else {
      var modeKey = currentMode().key;
      var existingNums = state.driveNumbers[modeKey];
      if (Array.isArray(existingNums) && existingNums.indexOf(nomorAngka) !== -1) {
        warnings.push('Nomor ' + nomorPrefixPart + ' sudah ada di folder Google Drive.');
      }
    }

    var dobel = cariPoDobel(data.poNo, nomorAngka);
    if (dobel) {
      warnings.unshift('PO ini kemungkinan SUDAH dibuatkan invoice: ' + dobel);
    }

    if (hasZeroPrice) {
      warnings.push('Ada item dengan harga 0.');
    }

    if (data.ppnPersen > 0 && /belum\s+termasuk\s+ppn/i.test(data.keterangan || '')) {
      warnings.push('Keterangan menyebut "belum termasuk PPN", padahal PPN aktif (' + App.hitung.formatDesimal(data.ppnPersen) + '%).');
    }

    return {
      blockers: blockers,
      warnings: warnings,
    };
  }

  /* ===================== Recalculate & Render Ringkasan ===================== */

  function updateExtraSummaryMeta() {
    var lines = el.keterangan.value
      .split('\n')
      .map(function (s) { return s.trim(); })
      .filter(Boolean);
    var ketText = lines.length > 0 ? lines.length + ' poin keterangan' : 'Tanpa keterangan';
    var ttdText = el.denganTtd.value === '0' ? 'Tanpa tanda tangan' : 'Dengan tanda tangan';
    el.extraSummaryInfo.textContent = ketText + ' · ' + ttdText;
  }

  function syncKeteranganChips() {
    var lines = el.keterangan.value
      .split('\n')
      .map(function (s) { return s.trim().toLowerCase(); })
      .filter(Boolean);
    var btns = el.keteranganChips.querySelectorAll('.chip-btn');
    for (var i = 0; i < btns.length; i++) {
      var chipText = btns[i].dataset.chip.toLowerCase();
      var active = lines.indexOf(chipText) !== -1;
      btns[i].classList.toggle('is-active', active);
      btns[i].setAttribute('aria-pressed', String(active));
    }
  }

  function recalc() {
    var mode = currentMode();
    var rawRows = readRawItemRows();
    var diskInfo = readDiskonInput();
    var ppnInfo = readPpnInput();

    var calcItems = [];
    for (var i = 0; i < rawRows.length; i++) {
      var r = rawRows[i];
      var qty = r.qty !== null ? r.qty : 0;
      var harga = r.harga !== null ? r.harga : 0;
      var lineTotal = Math.round(qty * harga);
      r.tr.querySelector('.f-jumlah').textContent = App.hitung.formatAngka(lineTotal);
      if (!r.isBlank && r.nama && qty > 0 && r.harga !== null) {
        calcItems.push({ nama: r.nama, qty: qty, harga: harga });
      }
    }

    var hasil = App.hitung.total(calcItems, { tipe: diskInfo.tipe, nilai: diskInfo.nilai }, ppnInfo.nilai);

    el.sumSubtotal.textContent = App.hitung.formatAngka(hasil.subtotal);
    el.sumDiskon.textContent = App.hitung.formatAngka(hasil.diskon);
    el.sumPpn.textContent = App.hitung.formatAngka(hasil.ppn);
    el.sumTotal.textContent = App.hitung.formatAngka(hasil.total);
    el.sumPpnLabel.textContent = ppnInfo.nilai > 0 ? mode.ppnLabelFormat(ppnInfo.nilai) : 'PPN';

    el.rowDiskon.hidden = hasil.diskon <= 0;
    el.rowSubtotal.hidden = ppnInfo.nilai <= 0 && hasil.diskon <= 0;
    el.rowPpn.hidden = ppnInfo.nilai <= 0;

    el.sumTerbilang.textContent = App.hitung.terbilang(hasil.total);

    var data = collectFormData({ includeBlankRows: false });
    el.filenamePreview.textContent = 'Nama file: ' + App.docx.namaFile(data);

    var check = validateForm(data, rawRows, hasil, diskInfo, ppnInfo);
    renderCheckList(check);

    var blocked = check.blockers.length > 0;
    el.btnDownloadDocx.disabled = blocked;
    el.btnDownloadPdf.disabled = blocked;

    updateExtraSummaryMeta();
    syncKeteranganChips();

    return { data: data, hasil: hasil, check: check };
  }

  function renderCheckList(check) {
    el.checkList.innerHTML = '';
    var totalItems = check.blockers.length + check.warnings.length;
    el.checkSection.hidden = totalItems === 0;
    if (totalItems === 0) return;

    for (var i = 0; i < check.blockers.length; i++) {
      var liB = document.createElement('li');
      liB.className = 'is-blocker';
      liB.textContent = check.blockers[i];
      el.checkList.appendChild(liB);
    }

    for (var j = 0; j < check.warnings.length; j++) {
      var liW = document.createElement('li');
      liW.className = 'is-warning';
      liW.textContent = check.warnings[j];
      el.checkList.appendChild(liW);
    }
  }

  function markDirty() {
    state.isDirty = true;
    state.hasDownloaded = false;
  }

  function scheduleDraftSave() {
    if (state.draftTimer) {
      global.clearTimeout(state.draftTimer);
    }
    state.draftTimer = global.setTimeout(function () {
      var draftData = collectFormData({ includeBlankRows: true });
      App.storage.simpanDraft(draftData);
    }, 250);
  }

  function recalcAndSave() {
    recalc();
    scheduleDraftSave();
  }

  /* ===================== Mode & Pengambilan Nomor Drive ===================== */

  function syncModeUI() {
    var mode = currentMode();

    document.body.setAttribute('data-entity', mode.entitas);
    el.pageTitle.textContent = mode.pageTitle;
    el.entityFullName.textContent = mode.namaEntitas;

    el.btnEntitasPt.classList.toggle('is-active', mode.entitas === 'pt');
    el.btnEntitasPt.setAttribute('aria-pressed', String(mode.entitas === 'pt'));
    el.btnEntitasCv.classList.toggle('is-active', mode.entitas === 'cv');
    el.btnEntitasCv.setAttribute('aria-pressed', String(mode.entitas === 'cv'));

    el.btnJenisInvoice.classList.toggle('is-active', mode.jenis === 'invoice');
    el.btnJenisInvoice.setAttribute('aria-pressed', String(mode.jenis === 'invoice'));
    el.btnJenisPenawaran.classList.toggle('is-active', mode.jenis === 'penawaran');
    el.btnJenisPenawaran.setAttribute('aria-pressed', String(mode.jenis === 'penawaran'));

    el.poFieldsRow.hidden = !mode.showPoFields;
    el.penawaranFieldsRow.hidden = !mode.showPerihal && !mode.showLampiran;
    el.perihalField.hidden = !mode.showPerihal;
    el.lampiranField.hidden = !mode.showLampiran;
    el.alamatField.hidden = !mode.hasAlamat;
    el.kontakTtdField.hidden = !mode.hasKontakTtd;

    el.namaClientLabel.textContent = mode.namaClientLabel;
    el.namaClient.placeholder = mode.namaClientPlaceholder || '';

    if (mode.showPoFields) {
      el.poDateLabel.textContent = mode.poDateLabel;
      el.poDate.placeholder = mode.poDatePlaceholder || '';
      el.poNoLabel.textContent = mode.poNoLabel;
      el.poNo.placeholder = mode.poNoPlaceholder || '';
    }

    el.itemNameHeader.textContent = mode.itemNameHeader;
    el.itemHargaHeader.textContent = mode.itemHargaHeader;
    renumberItemRows();
  }

  function applyModeDefaults(options) {
    var opts = options || {};
    var mode = currentMode();

    if (!opts.keepPpn) {
      el.ppn.value = App.hitung.formatDesimal(mode.defaultPpn);
    }
    if (!opts.keepTtd) {
      el.namaTtd.value = mode.defaultNamaTtd;
      el.kontakTtd.value = mode.hasKontakTtd ? mode.defaultKontakTtd : '';
    }
    if (mode.showPerihal && !el.perihal.value.trim()) {
      el.perihal.value = App.config.DEFAULT_PERIHAL;
    }
    if (mode.showLampiran && !el.lampiran.value.trim()) {
      el.lampiran.value = App.config.DEFAULT_LAMPIRAN;
    }
    if (mode.showPoFields && opts.resetPoDefaults) {
      el.poDate.value = mode.poDateDefault || '';
      el.poNo.value = mode.poNoDefault || '';
    }
  }

  async function fetchNomorFromDrive(options) {
    var opts = options || {};
    var reqId = ++state.nomorRequestSeq;
    var targetEntitas = state.entitas;
    var targetJenis = state.jenis;
    var mode = App.config.getMode(targetEntitas, targetJenis);
    var romawiOverride = opts.romawiOverride || null;
    var setFallbackFirst = opts.setFallbackFirst !== false;
    var nomorEditedBefore = false;

    if (setFallbackFirst) {
      el.nomor.value = formatNomor(mode.defaultNomorNumber, mode, el.tanggal.value, romawiOverride);
    }

    if (!App.drive.isConnected()) {
      el.nomorHint.textContent = 'Belum login Google Drive — nomor memakai ' + mode.defaultNomorNumber + '.';
      recalc();
      return;
    }

    el.btnRefreshNomor.disabled = true;
    el.nomorHint.textContent = 'Mengambil nomor dari Google Drive...';

    var onManualEdit = function () {
      nomorEditedBefore = true;
    };
    el.nomor.addEventListener('input', onManualEdit, { once: true });

    try {
      var numbers = await App.drive.daftarNomor(targetEntitas, targetJenis);

      // Lindungi dari race condition saat pengguna berpindah entitas/jenis
      if (reqId !== state.nomorRequestSeq || state.entitas !== targetEntitas || state.jenis !== targetJenis) {
        return;
      }

      state.driveNumbers[mode.key] = numbers;
      var maxNum = numbers.length > 0 ? Math.max.apply(null, numbers) : 0;
      var nextNum = maxNum + 1;

      if (!nomorEditedBefore && !opts.onlyCache) {
        el.nomor.value = formatNomor(nextNum, mode, el.tanggal.value, romawiOverride);
        el.nomorHint.textContent = 'Nomor terakhir di Drive: ' +
          String(maxNum).padStart(mode.nomorWidth, '0') + ' (' + numbers.length + ' file).';
      } else if (opts.onlyCache) {
        el.nomorHint.textContent = 'Daftar nomor Drive diperbarui (' + numbers.length + ' file).';
      }
    } catch (err) {
      if (reqId !== state.nomorRequestSeq || state.entitas !== targetEntitas || state.jenis !== targetJenis) {
        return;
      }
      el.nomorHint.textContent = err && err.message ? err.message : 'Gagal mengambil nomor dari Drive.';
    } finally {
      el.nomor.removeEventListener('input', onManualEdit);
      if (reqId === state.nomorRequestSeq) {
        el.btnRefreshNomor.disabled = false;
        recalcAndSave();
      }
    }
  }

  function switchMode(newEntitas, newJenis) {
    if (newEntitas === state.entitas && newJenis === state.jenis) return;

    state.entitas = newEntitas;
    state.jenis = newJenis;

    syncModeUI();
    // Bug #5: saat ganti entitas/jenis, klien & item tetap;
    // nomor, penandatangan, kontak, PPN kembali ke default mode baru.
    applyModeDefaults({ keepPpn: false, keepTtd: false, resetPoDefaults: false });
    markDirty();
    fetchNomorFromDrive({ setFallbackFirst: true });
    recalcAndSave();
  }

  function updateNomorFromTanggal() {
    var mode = currentMode();
    var ry = getRomawiYear(el.tanggal.value);
    var parts = el.nomor.value.trim().split('/');
    if (parts.length >= 4) {
      parts[parts.length - 2] = ry.romawi;
      parts[parts.length - 1] = ry.tahun;
      el.nomor.value = parts.join('/');
    } else if (!el.nomor.value.trim()) {
      el.nomor.value = formatNomor(mode.defaultNomorNumber, mode, el.tanggal.value);
    }
  }

  /* ===================== Dokumen Baru ===================== */

  function formHasContent() {
    if (el.namaClient.value.trim()) return true;
    if (el.alamatClient.value.trim()) return true;
    if (el.keterangan.value.trim()) return true;
    var rows = readRawItemRows();
    for (var i = 0; i < rows.length; i++) {
      if (!rows[i].isBlank) return true;
    }
    return false;
  }

  function resetToNewDocument() {
    var mode = currentMode();
    el.confirmNewBar.hidden = true;
    el.tanggal.value = todayIsoLocal();
    el.poNo.value = mode.poNoDefault || '';
    el.poDate.value = mode.poDateDefault || '';
    el.perihal.value = App.config.DEFAULT_PERIHAL;
    el.lampiran.value = App.config.DEFAULT_LAMPIRAN;
    el.namaClient.value = '';
    el.alamatClient.value = '';
    setItemRows([{ nama: '', qty: 1, harga: 0 }]);
    el.diskonType.value = 'nominal';
    el.diskon.value = '0';
    el.ppn.value = App.hitung.formatDesimal(mode.defaultPpn);
    el.keterangan.value = '';
    el.namaTtd.value = mode.defaultNamaTtd;
    el.kontakTtd.value = mode.hasKontakTtd ? mode.defaultKontakTtd : '';
    el.denganTtd.value = '1';

    state.undoSnapshot = null;
    el.btnUndoGem.hidden = true;
    el.gemTextarea.value = '';
    el.gemFailedBox.hidden = true;
    el.gemFailedList.innerHTML = '';
    setStatusEl(el.gemStatus, '', '');
    setStatusEl(el.downloadStatus, '', '');

    state.isDirty = false;
    state.hasDownloaded = false;
    App.storage.hapusDraft();

    fetchNomorFromDrive({ setFallbackFirst: true });
    recalc();
    el.namaClient.focus();
  }

  function handleNewDocumentClick() {
    if (state.isDirty && !state.hasDownloaded && formHasContent()) {
      el.confirmNewBar.hidden = false;
      el.btnConfirmNewYes.focus();
      return;
    }
    resetToNewDocument();
  }

  /* ===================== Tempel dari Gemini ===================== */

  function setGemCollapsed(collapsed) {
    el.gemBody.hidden = collapsed;
    el.btnToggleGem.textContent = collapsed ? 'Buka' : 'Tutup';
    el.btnToggleGem.setAttribute('aria-expanded', String(!collapsed));
  }

  function renderFailedLines(barisGagal) {
    el.gemFailedList.innerHTML = '';
    if (!Array.isArray(barisGagal) || barisGagal.length === 0) {
      el.gemFailedBox.hidden = true;
      return;
    }
    for (var i = 0; i < barisGagal.length; i++) {
      var li = document.createElement('li');
      li.textContent = barisGagal[i];
      el.gemFailedList.appendChild(li);
    }
    el.gemFailedBox.hidden = false;
  }

  function applyGemText(rawText) {
    var result = App.parser.gem(rawText);

    if (result.error || !result.data) {
      // Tanpa NAMA_CLIENT atau tanpa item valid: form tidak disentuh
      setGemCollapsed(false);
      renderFailedLines(result.barisGagal);
      setStatusEl(el.gemStatus, result.error || 'Format teks tidak dapat dibaca.', 'danger');
      return false;
    }

    var parsed = result.data;
    state.undoSnapshot = collectFormData({ includeBlankRows: true });
    el.btnUndoGem.hidden = false;

    var targetEntitas = parsed.entitas || state.entitas;
    var targetJenis = parsed.jenis || state.jenis;
    state.entitas = targetEntitas;
    state.jenis = targetJenis;

    var mode = currentMode();
    syncModeUI();

    // Form bersih sesuai mode terdeteksi (tidak ada sisa data/keterangan klien lama)
    el.tanggal.value = parsed.tanggal || todayIsoLocal();
    el.poNo.value = mode.showPoFields ? (parsed.poNo || mode.poNoDefault || '') : '';
    if (mode.showPoFields) {
      if (parsed.poDate) {
        var formattedPoDate = /^\d{4}-\d{2}-\d{2}$/.test(parsed.poDate)
          ? App.docx.formatTanggalIndo(parsed.poDate)
          : parsed.poDate;
        el.poDate.value = formattedPoDate;
      } else {
        el.poDate.value = mode.poDateDefault || '';
      }
    } else {
      el.poDate.value = '';
    }

    el.perihal.value = parsed.perihal || App.config.DEFAULT_PERIHAL;
    el.lampiran.value = parsed.lampiran || App.config.DEFAULT_LAMPIRAN;
    el.namaClient.value = parsed.namaClient;
    el.alamatClient.value = mode.hasAlamat ? (parsed.alamatClient || '') : '';

    setItemRows(parsed.items);

    if (parsed.diskon) {
      el.diskonType.value = parsed.diskon.tipe;
      el.diskon.value = parsed.diskon.tipe === 'percent'
        ? App.hitung.formatDesimal(parsed.diskon.nilai)
        : App.hitung.formatAngka(parsed.diskon.nilai);
    } else {
      el.diskonType.value = 'nominal';
      el.diskon.value = '0';
    }

    el.ppn.value = App.hitung.formatDesimal(mode.defaultPpn);
    el.keterangan.value = parsed.keterangan || '';
    el.namaTtd.value = mode.defaultNamaTtd;
    el.kontakTtd.value = mode.hasKontakTtd ? mode.defaultKontakTtd : '';
    el.denganTtd.value = '1';

    if (parsed.keterangan) {
      el.extraDetails.open = true;
    }

    // Penomoran: terapkan NOMOR_URUT_SURAT / ROMAWI_SURAT bila diminta eksplisit
    if (parsed.nomorUrutSurat) {
      state.nomorRequestSeq++;
      el.nomor.value = formatNomor(parsed.nomorUrutSurat, mode, el.tanggal.value, parsed.romawiSurat || null);
      el.nomorHint.textContent = 'Nomor mengikuti instruksi tempelan.';
      if (App.drive.isConnected() && !state.driveNumbers[mode.key]) {
        fetchNomorFromDrive({ setFallbackFirst: false, onlyCache: true });
      }
    } else {
      fetchNomorFromDrive({
        setFallbackFirst: true,
        romawiOverride: parsed.romawiSurat || null,
      });
    }

    renderFailedLines(result.barisGagal);
    markDirty();
    recalcAndSave();

    var msg = parsed.items.length + ' item diterapkan ke form ' + mode.brandMark + ' ' + mode.labelJenis + '.';
    if (result.barisGagal.length > 0) {
      msg += ' ' + result.barisGagal.length + ' baris belum masuk.';
      setStatusEl(el.gemStatus, msg, 'warning');
      setGemCollapsed(false);
    } else {
      setStatusEl(el.gemStatus, msg, 'ok');
      setGemCollapsed(true);
    }
    return true;
  }

  function restoreSnapshot(snapshot, options) {
    if (!snapshot) return;
    var opts = options || {};

    state.entitas = snapshot.entitas === 'cv' ? 'cv' : 'pt';
    state.jenis = snapshot.jenis === 'penawaran' ? 'penawaran' : 'invoice';
    var mode = currentMode();
    syncModeUI();

    el.nomor.value = snapshot.nomor || formatNomor(mode.defaultNomorNumber, mode, snapshot.tanggal || todayIsoLocal());
    el.tanggal.value = snapshot.tanggal || todayIsoLocal();
    el.poNo.value = snapshot.poNo || '';
    el.poDate.value = snapshot.poDate || '';
    el.perihal.value = snapshot.perihal || App.config.DEFAULT_PERIHAL;
    el.lampiran.value = snapshot.lampiran || App.config.DEFAULT_LAMPIRAN;
    el.namaClient.value = snapshot.namaClient || '';
    el.alamatClient.value = snapshot.alamatClient || '';
    setItemRows(snapshot.items);

    var disk = snapshot.diskon || { tipe: 'nominal', nilai: 0 };
    el.diskonType.value = disk.tipe === 'percent' ? 'percent' : 'nominal';
    el.diskon.value = disk.tipe === 'percent'
      ? App.hitung.formatDesimal(disk.nilai || 0)
      : (disk.nilai ? App.hitung.formatAngka(disk.nilai) : '0');

    var ppnVal = typeof snapshot.ppnPersen === 'number' ? snapshot.ppnPersen : mode.defaultPpn;
    el.ppn.value = App.hitung.formatDesimal(ppnVal);
    el.keterangan.value = snapshot.keterangan || '';
    el.namaTtd.value = snapshot.namaTtd || mode.defaultNamaTtd;
    el.kontakTtd.value = snapshot.kontakTtd || (mode.hasKontakTtd ? mode.defaultKontakTtd : '');
    el.denganTtd.value = snapshot.denganTtd === false ? '0' : '1';

    if (opts.refreshNomor) {
      fetchNomorFromDrive({ setFallbackFirst: true });
    } else if (App.drive.isConnected() && !state.driveNumbers[mode.key]) {
      fetchNomorFromDrive({ setFallbackFirst: false, onlyCache: true });
    }

    recalcAndSave();
  }

  async function handlePasteFromClipboard() {
    if (!navigator.clipboard || typeof navigator.clipboard.readText !== 'function') {
      setGemCollapsed(false);
      el.gemTextarea.focus();
      setStatusEl(el.gemStatus, 'Browser tidak mengizinkan baca clipboard. Tempel di kotak teks di bawah.', 'warning');
      return;
    }
    try {
      var text = await navigator.clipboard.readText();
      if (!text || !text.trim()) {
        setStatusEl(el.gemStatus, 'Clipboard kosong.', 'warning');
        return;
      }
      el.gemTextarea.value = text;
      applyGemText(text);
    } catch (err) {
      setGemCollapsed(false);
      el.gemTextarea.focus();
      setStatusEl(el.gemStatus, 'Izin clipboard ditolak. Tekan Ctrl+V di kotak teks di bawah.', 'warning');
    }
  }

  async function handleCopyGemPrompt() {
    var teks = App.config.INSTRUKSI_GEM;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(teks);
      } else {
        var ta = document.createElement('textarea');
        ta.value = teks;
        ta.style.position = 'fixed';
        ta.style.left = '-9999px';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setStatusEl(el.gemStatus, 'Instruksi format Gem disalin ke clipboard.', 'ok');
    } catch (err) {
      setStatusEl(el.gemStatus, 'Gagal menyalin instruksi Gem.', 'danger');
    }
  }

  /* ===================== Chips Keterangan ===================== */

  function renderKeteranganChips() {
    el.keteranganChips.innerHTML = '';
    var chips = App.config.KETERANGAN_CHIPS || [];
    for (var i = 0; i < chips.length; i++) {
      (function (chipText) {
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'chip-btn';
        btn.dataset.chip = chipText;
        btn.setAttribute('aria-pressed', 'false');
        btn.textContent = chipText;
        btn.addEventListener('click', function () {
          toggleKeteranganChip(chipText);
        });
        el.keteranganChips.appendChild(btn);
      })(chips[i]);
    }
  }

  function toggleKeteranganChip(chipText) {
    var lines = el.keterangan.value
      .replace(/\r\n?/g, '\n')
      .split('\n')
      .map(function (s) { return s.trim(); })
      .filter(Boolean);

    var targetLow = chipText.toLowerCase();
    var idx = -1;
    for (var i = 0; i < lines.length; i++) {
      if (lines[i].toLowerCase() === targetLow) {
        idx = i;
        break;
      }
    }

    if (idx !== -1) {
      lines.splice(idx, 1);
    } else {
      lines.push(chipText);
    }

    el.keterangan.value = lines.join('\n');
    markDirty();
    recalcAndSave();
  }

  /* ===================== Buku Klien (Saran) ===================== */

  function hideClientSuggestions() {
    el.clientSuggestions.hidden = true;
    el.clientSuggestions.innerHTML = '';
    el.namaClient.setAttribute('aria-expanded', 'false');
    state.activeSuggestionIndex = -1;
    state.currentSuggestions = [];
  }

  function applyClientSuggestion(client) {
    if (!client) return;
    el.namaClient.value = client.nama || '';
    if (currentMode().hasAlamat && client.alamat) {
      el.alamatClient.value = client.alamat;
    }
    hideClientSuggestions();
    markDirty();
    recalcAndSave();
  }

  function renderClientSuggestions(query) {
    var matches = App.storage.cariKlien(query);
    state.currentSuggestions = matches;
    state.activeSuggestionIndex = -1;

    if (!matches.length) {
      hideClientSuggestions();
      return;
    }

    el.clientSuggestions.innerHTML = '';
    for (var i = 0; i < matches.length; i++) {
      (function (client, index) {
        var li = document.createElement('li');
        li.setAttribute('role', 'option');

        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'suggestion-item';
        btn.dataset.index = String(index);

        var nameSpan = document.createElement('span');
        nameSpan.className = 'suggestion-name';
        nameSpan.textContent = client.nama;
        btn.appendChild(nameSpan);

        if (client.alamat) {
          var addrSpan = document.createElement('span');
          addrSpan.className = 'suggestion-address';
          addrSpan.textContent = client.alamat.replace(/\n+/g, ', ');
          btn.appendChild(addrSpan);
        }

        btn.addEventListener('mousedown', function (e) {
          e.preventDefault();
          applyClientSuggestion(client);
        });

        li.appendChild(btn);
        el.clientSuggestions.appendChild(li);
      })(matches[i], i);
    }

    el.clientSuggestions.hidden = false;
    el.namaClient.setAttribute('aria-expanded', 'true');
  }

  function highlightSuggestion(index) {
    var items = el.clientSuggestions.querySelectorAll('.suggestion-item');
    for (var i = 0; i < items.length; i++) {
      items[i].classList.toggle('is-selected', i === index);
    }
    if (index >= 0 && items[index]) {
      items[index].scrollIntoView({ block: 'nearest' });
    }
  }

  /* ===================== Unduh Word & PDF ===================== */

  function recordSuccessfulDownload(data, hasil, fileName) {
    state.hasDownloaded = true;
    state.isDirty = false;
    state.warnAckKey = '';
    el.confirmNewBar.hidden = true;

    App.storage.tambahRiwayat(data, {
      fileName: fileName,
      total: hasil.total,
    });
    App.storage.simpanKlien(data.namaClient, data.alamatClient);
    updateRiwayatBadge();
  }

  function perluKonfirmasiPeringatan(snap, tombolLanjut) {
    var w = snap.check.warnings;
    if (w.length === 0) {
      state.warnAckKey = '';
      return false;
    }
    var key = w.join('|');
    if (state.warnAckKey === key) return false;
    state.warnAckKey = key;
    setStatusEl(
      el.downloadStatus,
      'Ada ' + w.length + ' peringatan di "Perlu dicek". Klik ' + (tombolLanjut || 'unduh') + ' sekali lagi kalau tetap mau lanjut.',
      'warning'
    );
    return true;
  }

  function rapikanPo(s) {
    return String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  }

  // Cari PO yang sama di folder Drive dan Riwayat. Nomor surat yang sama = dokumen ini sendiri.
  function cariPoDobel(poNo, nomorSekarang) {
    var po = rapikanPo(poNo);
    if (state.jenis !== 'invoice' || po.length < 3 || !/\d/.test(po)) return '';

    var nama = App.drive.fileTersimpan(state.entitas, 'invoice').map(function (f) { return f.name; });
    App.storage.daftarRiwayat('').forEach(function (r) {
      if (r.data && r.data.entitas === state.entitas && r.data.jenis === 'invoice') nama.push(r.fileName);
    });

    for (var i = 0; i < nama.length; i++) {
      var bagian = String(nama[i]).replace(/\.(docx|pdf)$/i, '').split(' - ');
      // Dokumen yang sama = nomor DAN klien sama
      if (parseInt(bagian[0], 10) === nomorSekarang &&
          rapikanPo(bagian[2]) === rapikanPo(el.namaClient.value)) continue;
      for (var j = 2; j < bagian.length; j++) {
        if (rapikanPo(bagian.slice(j).join(' - ')) === po) return nama[i];
      }
    }
    return '';
  }

  var pdfTerakhir = { kunci: '', blob: null };

  async function konversiPdf(docx, kode, data) {
    var kunci = JSON.stringify(data);
    if (pdfTerakhir.kunci === kunci) return pdfTerakhir.blob;
    if (docx.blob.size > App.config.PDF_MAX_BYTES) {
      throw new Error('Ukuran dokumen melebihi batas 3 MB untuk konversi PDF.');
    }
    var res = await fetch('/api/convert-pdf', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Access-Code': kode },
      body: JSON.stringify({ fileName: docx.fileName, fileBase64: await blobToBase64(docx.blob) }),
    });
    if (res.ok) {
      var pdf = await res.blob();
      pdfTerakhir = { kunci: kunci, blob: pdf };
      return pdf;
    }
    var info = await res.json().catch(function () { return null; });
    var err = new Error((info && info.error) || 'Gagal convert PDF (HTTP ' + res.status + ').');
    err.aksesDitolak = res.status === 401 || res.status === 403;
    throw err;
  }

  function mintaKodeDrive(pesan) {
    state.pendingDrive = true;
    openAccessModal(pesan);
  }

  async function simpanKeDrive() {
    var tombol = document.getElementById('btnSimpanDrive');
    var format = document.getElementById('formatDrive').value;
    var snap = recalc();
    if (snap.check.blockers.length > 0) {
      setStatusEl(el.downloadStatus, snap.check.blockers[0], 'danger');
      return;
    }
    if (!App.drive.isConnected()) {
      setStatusEl(el.downloadStatus, 'Login dulu lewat tombol Drive di atas, lalu klik simpan lagi.', 'warning');
      App.drive.login();
      return;
    }

    var entitas = state.entitas;
    var jenis = state.jenis;
    var kode = App.storage.ambilKodeAkses();
    if (format !== 'docx' && !kode) return mintaKodeDrive('');

    tombol.disabled = true;
    try {
      setStatusEl(el.downloadStatus, 'Mengecek isi folder Drive...', '');
      await App.drive.daftarNomor(entitas, jenis);
      snap = recalc();
      if (perluKonfirmasiPeringatan(snap, 'Simpan ke Drive')) return;

      setStatusEl(el.downloadStatus, 'Membuat dokumen...', '');
      var docx = await App.docx.buat(snap.data);
      var antrean = [];
      if (format !== 'pdf') antrean.push({ nama: docx.fileName, blob: docx.blob });
      if (format !== 'docx') {
        antrean.push({ nama: docx.fileName.replace(/\.docx$/i, '.pdf'), blob: await konversiPdf(docx, kode, snap.data) });
      }

      var ada = App.drive.fileTersimpan(entitas, jenis);
      antrean.forEach(function (item) {
        item.lama = ada.filter(function (f) { return f.name === item.nama; })[0];
      });
      var bentrok = antrean.filter(function (item) { return item.lama; });
      if (bentrok.length && !global.confirm('File ini sudah ada di Drive:\n' +
          bentrok.map(function (i) { return i.nama; }).join('\n') + '\n\nTimpa?')) {
        setStatusEl(el.downloadStatus, 'Dibatalkan, tidak ada yang diubah.', '');
        return;
      }

      for (var i = 0; i < antrean.length; i++) {
        var item = antrean[i];
        setStatusEl(el.downloadStatus, 'Mengunggah ' + item.nama + '...', '');
        await App.drive.upload(entitas, jenis, item.nama, item.blob, item.lama && item.lama.id);
        recordSuccessfulDownload(snap.data, snap.hasil, item.nama);
      }
      await App.drive.daftarNomor(entitas, jenis).catch(function () {});
      setStatusEl(el.downloadStatus, 'Tersimpan di Drive: ' +
        antrean.map(function (i) { return i.nama; }).join(', '), 'ok');
    } catch (err) {
      if (err.aksesDitolak) {
        App.storage.hapusKodeAkses();
        mintaKodeDrive(err.message);
      }
      setStatusEl(el.downloadStatus, err.message || 'Gagal menyimpan ke Drive.', 'danger');
    } finally {
      tombol.disabled = false;
    }
  }

  async function handleDownloadDocx() {
    var snap = recalc();
    if (snap.check.blockers.length > 0) {
      setStatusEl(el.downloadStatus, snap.check.blockers[0], 'danger');
      return;
    }
    if (perluKonfirmasiPeringatan(snap)) return;

    el.btnDownloadDocx.disabled = true;
    el.btnDownloadPdf.disabled = true;
    setStatusEl(el.downloadStatus, 'Membuat dokumen Word...', '');

    try {
      var res = await App.docx.buat(snap.data);
      downloadBlob(res.blob, res.fileName);
      recordSuccessfulDownload(snap.data, snap.hasil, res.fileName);
      setStatusEl(el.downloadStatus, 'Berhasil mengunduh ' + res.fileName, 'ok');
    } catch (err) {
      setStatusEl(el.downloadStatus, err && err.message ? err.message : 'Gagal membuat dokumen.', 'danger');
    } finally {
      recalc();
    }
  }

  function openAccessModal(errorMsg) {
    el.accessCodeInput.value = '';
    el.accessCodeMsg.textContent = errorMsg || '';
    el.accessModal.hidden = false;
    el.accessCodeInput.focus();
  }

  function closeAccessModal() {
    el.accessModal.hidden = true;
    state.pendingPdfAfterAccess = false;
    state.pendingDrive = false;
  }

  async function handleDownloadPdf(kodeOverride) {
    var snap = recalc();
    if (snap.check.blockers.length > 0) {
      setStatusEl(el.downloadStatus, snap.check.blockers[0], 'danger');
      return;
    }
    if (perluKonfirmasiPeringatan(snap)) return;

    var accessCode = kodeOverride || App.storage.ambilKodeAkses();
    if (!accessCode) {
      state.pendingPdfAfterAccess = true;
      openAccessModal('');
      return;
    }

    el.btnDownloadDocx.disabled = true;
    el.btnDownloadPdf.disabled = true;
    setStatusEl(el.downloadStatus, 'Membuat dokumen dan mengonversi ke PDF...', '');

    try {
      var res = await App.docx.buat(snap.data);
      var pdfBlob;
      try {
        pdfBlob = await konversiPdf(res, accessCode, snap.data);
      } catch (err) {
        if (!err.aksesDitolak) throw err;
        App.storage.hapusKodeAkses();
        state.pendingPdfAfterAccess = true;
        setStatusEl(el.downloadStatus, '', '');
        openAccessModal(err.message);
        return;
      }
      var pdfName = res.fileName.replace(/\.docx$/i, '.pdf');
      downloadBlob(pdfBlob, pdfName);
      recordSuccessfulDownload(snap.data, snap.hasil, pdfName);
      setStatusEl(el.downloadStatus, 'Berhasil mengunduh ' + pdfName, 'ok');
    } catch (err) {
      setStatusEl(el.downloadStatus, err && err.message ? err.message : 'Gagal membuat PDF.', 'danger');
    } finally {
      recalc();
    }
  }

  /* ===================== Riwayat & Ekspor/Impor JSON ===================== */

  function updateRiwayatBadge() {
    var list = App.storage.daftarRiwayat('');
    el.riwayatCount.textContent = String(list.length);
  }

  function formatSavedAt(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    var tgl = String(d.getDate()).padStart(2, '0') + '/' +
      String(d.getMonth() + 1).padStart(2, '0') + '/' +
      d.getFullYear();
    var jam = String(d.getHours()).padStart(2, '0') + ':' +
      String(d.getMinutes()).padStart(2, '0');
    return tgl + ' ' + jam;
  }

  function openRiwayatModal() {
    el.riwayatModal.hidden = false;
    setStatusEl(el.riwayatStatus, '', '');
    renderRiwayatList(el.riwayatSearch.value);
    el.riwayatSearch.focus();
  }

  function closeRiwayatModal() {
    el.riwayatModal.hidden = true;
  }

  function openFromHistory(entry, action) {
    var src = entry && entry.data ? JSON.parse(JSON.stringify(entry.data)) : null;
    if (!src) return;

    if (action === 'buka') {
      restoreSnapshot(src, { refreshNomor: false });
      state.isDirty = false;
      state.hasDownloaded = true;
      setStatusEl(el.downloadStatus, 'Dokumen dibuka dari riwayat.', '');
    } else if (action === 'duplikat') {
      src.tanggal = todayIsoLocal();
      restoreSnapshot(src, { refreshNomor: true });
      markDirty();
      setStatusEl(el.downloadStatus, 'Dokumen diduplikat dengan nomor baru.', '');
    } else if (action === 'invoice') {
      // Dari penawaran ke invoice: klien, item, diskon, PPN, entitas ikut;
      // nomor baru, tanggal hari ini, PO kosong.
      var invMode = App.config.getMode(src.entitas, 'invoice');
      src.jenis = 'invoice';
      src.tanggal = todayIsoLocal();
      src.poNo = invMode.poNoDefault || '';
      src.poDate = invMode.poDateDefault || '';
      src.namaTtd = invMode.defaultNamaTtd;
      src.kontakTtd = invMode.hasKontakTtd ? invMode.defaultKontakTtd : '';
      if (!src.alamatClient) {
        var klienCocok = App.storage.cariKlien(src.namaClient);
        for (var i = 0; i < klienCocok.length; i++) {
          if (klienCocok[i].nama.toLowerCase() === String(src.namaClient || '').toLowerCase() && klienCocok[i].alamat) {
            src.alamatClient = klienCocok[i].alamat;
            break;
          }
        }
      }
      restoreSnapshot(src, { refreshNomor: true });
      markDirty();
      setStatusEl(el.downloadStatus, 'Penawaran diubah menjadi draft Invoice dengan nomor baru.', '');
    }

    closeRiwayatModal();
  }

  function renderRiwayatList(query) {
    var items = App.storage.daftarRiwayat(query);
    el.riwayatList.innerHTML = '';

    if (items.length === 0) {
      var empty = document.createElement('div');
      empty.className = 'riwayat-empty';
      empty.textContent = query && query.trim()
        ? 'Tidak ada riwayat yang cocok dengan pencarian.'
        : 'Belum ada dokumen yang diunduh.';
      el.riwayatList.appendChild(empty);
      return;
    }

    for (var i = 0; i < items.length; i++) {
      (function (entry) {
        var d = entry.data || {};
        var card = document.createElement('div');
        card.className = 'riwayat-item';

        var info = document.createElement('div');
        info.className = 'riwayat-info';

        var top = document.createElement('div');
        top.className = 'riwayat-top';

        var tag = document.createElement('span');
        tag.className = 'riwayat-tag';
        tag.textContent = (d.entitas === 'cv' ? 'CV' : 'PT') + ' ' + (d.jenis === 'penawaran' ? 'Penawaran' : 'Invoice');

        var client = document.createElement('span');
        client.className = 'riwayat-client';
        client.textContent = d.namaClient || '-';

        top.appendChild(tag);
        top.appendChild(client);

        var meta = document.createElement('div');
        meta.className = 'riwayat-meta';
        meta.textContent = (d.nomor || '-') + ' · Rp ' + App.hitung.formatAngka(entry.total || 0) + ' · ' + formatSavedAt(entry.savedAt);

        info.appendChild(top);
        info.appendChild(meta);

        var actions = document.createElement('div');
        actions.className = 'riwayat-actions';

        var btnBuka = document.createElement('button');
        btnBuka.type = 'button';
        btnBuka.className = 'btn-secondary btn-compact';
        btnBuka.textContent = 'Buka';
        btnBuka.addEventListener('click', function () {
          openFromHistory(entry, 'buka');
        });
        actions.appendChild(btnBuka);

        var btnDup = document.createElement('button');
        btnDup.type = 'button';
        btnDup.className = 'btn-secondary btn-compact';
        btnDup.textContent = 'Duplikat';
        btnDup.addEventListener('click', function () {
          openFromHistory(entry, 'duplikat');
        });
        actions.appendChild(btnDup);

        if (d.jenis === 'penawaran') {
          var btnInv = document.createElement('button');
          btnInv.type = 'button';
          btnInv.className = 'btn-secondary btn-compact';
          btnInv.textContent = 'Jadikan Invoice';
          btnInv.addEventListener('click', function () {
            openFromHistory(entry, 'invoice');
          });
          actions.appendChild(btnInv);
        }

        var btnHapus = document.createElement('button');
        btnHapus.type = 'button';
        btnHapus.className = 'btn-danger-outline btn-compact';
        btnHapus.textContent = 'Hapus';
        btnHapus.addEventListener('click', function () {
          if (!global.confirm('Hapus dari Riwayat? File di Drive tidak ikut terhapus.')) return;
          App.storage.hapusRiwayat(entry.id);
          updateRiwayatBadge();
          renderRiwayatList(query);
          recalc();
        });
        actions.appendChild(btnHapus);

        card.appendChild(info);
        card.appendChild(actions);
        el.riwayatList.appendChild(card);
      })(items[i]);
    }
  }

  function handleExportJson() {
    var content = App.storage.ekspor();
    var blob = new Blob([content], { type: 'application/json' });
    var fileName = 'cadangan-generator-dokumen-' + todayIsoLocal() + '.json';
    downloadBlob(blob, fileName);
    setStatusEl(el.riwayatStatus, 'Cadangan JSON berhasil diunduh.', 'ok');
  }

  function handleImportJsonFile(file) {
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var hasil = App.storage.impor(String(reader.result || ''));
        updateRiwayatBadge();
        renderRiwayatList(el.riwayatSearch.value);
        setStatusEl(
          el.riwayatStatus,
          'Impor berhasil: ' + hasil.riwayatBaru + ' riwayat baru, ' + hasil.klienBaru + ' klien baru.',
          'ok'
        );
      } catch (err) {
        setStatusEl(el.riwayatStatus, err && err.message ? err.message : 'File JSON rusak atau tidak valid.', 'danger');
      }
    };
    reader.onerror = function () {
      setStatusEl(el.riwayatStatus, 'Gagal membaca file cadangan.', 'danger');
    };
    reader.readAsText(file);
  }

  /* ===================== Status Google Drive ===================== */

  function handleDriveStatus(info) {
    if (!info) return;
    el.driveDot.classList.toggle('is-connected', Boolean(info.connected));
    el.driveDot.classList.toggle('is-loading', Boolean(info.loading));
    el.driveBtnLabel.textContent = info.connected ? 'Drive' : 'Login Drive';

    if (info.text) {
      el.driveStatusBar.textContent = info.text;
      el.driveStatusBar.hidden = Boolean(info.connected && !info.justLoggedIn);
    }

    if (info.connected) {
      var nomorPrefix = (el.nomor.value.split('/')[0] || '').trim();
      var isDefaultNomor = !nomorPrefix || /^0+$/.test(nomorPrefix);
      if (isDefaultNomor) {
        fetchNomorFromDrive({ setFallbackFirst: false });
      } else if (!state.driveNumbers[currentMode().key]) {
        fetchNomorFromDrive({ setFallbackFirst: false, onlyCache: true });
      }
    }
    recalc();
  }

  /* ===================== Binding Event ===================== */

  function bindEvents() {
    el.btnEntitasPt.addEventListener('click', function () { switchMode('pt', state.jenis); });
    el.btnEntitasCv.addEventListener('click', function () { switchMode('cv', state.jenis); });
    el.btnJenisInvoice.addEventListener('click', function () { switchMode(state.entitas, 'invoice'); });
    el.btnJenisPenawaran.addEventListener('click', function () { switchMode(state.entitas, 'penawaran'); });

    el.btnDrive.addEventListener('click', function () { App.drive.login(); });
    el.btnTema.addEventListener('click', toggleTheme);
    el.btnDokumenBaru.addEventListener('click', handleNewDocumentClick);
    el.btnConfirmNewYes.addEventListener('click', resetToNewDocument);
    el.btnConfirmNewNo.addEventListener('click', function () { el.confirmNewBar.hidden = true; });

    // Tempel dari Gemini
    el.btnToggleGem.addEventListener('click', function () {
      setGemCollapsed(!el.gemBody.hidden);
    });
    el.btnCopyGemPrompt.addEventListener('click', handleCopyGemPrompt);
    el.btnPasteClipboard.addEventListener('click', handlePasteFromClipboard);
    el.btnParseGem.addEventListener('click', function () {
      applyGemText(el.gemTextarea.value);
    });
    el.btnUndoGem.addEventListener('click', function () {
      if (!state.undoSnapshot) return;
      restoreSnapshot(state.undoSnapshot, { refreshNomor: false });
      state.undoSnapshot = null;
      el.btnUndoGem.hidden = true;
      setStatusEl(el.gemStatus, 'Tempelan dibatalkan. Form dikembalikan ke kondisi sebelumnya.', '');
    });

    // Ctrl+V di luar kolom isian memicu parse otomatis
    document.addEventListener('paste', function (e) {
      if (!el.riwayatModal.hidden || !el.accessModal.hidden) return;
      if (isEditableElement(document.activeElement)) return;
      var text = e.clipboardData && e.clipboardData.getData('text/plain');
      if (!text || !text.trim()) return;
      e.preventDefault();
      el.gemTextarea.value = text;
      applyGemText(text);
    });

    // Pintasan keyboard global: Ctrl+Enter unduh Word, Escape tutup modal
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        if (!el.accessModal.hidden) closeAccessModal();
        else if (!el.riwayatModal.hidden) closeRiwayatModal();
        else if (!el.clientSuggestions.hidden) hideClientSuggestions();
        else if (!el.confirmNewBar.hidden) el.confirmNewBar.hidden = true;
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        if (!el.riwayatModal.hidden || !el.accessModal.hidden) return;
        e.preventDefault();
        handleDownloadDocx();
      }
    });

    // Data dokumen
    el.btnRefreshNomor.addEventListener('click', function () {
      fetchNomorFromDrive({ setFallbackFirst: false });
    });
    el.nomor.addEventListener('input', function () {
      markDirty();
      recalcAndSave();
    });
    el.tanggal.addEventListener('change', function () {
      updateNomorFromTanggal();
      markDirty();
      recalcAndSave();
    });

    var plainInputs = [el.poNo, el.poDate, el.perihal, el.lampiran, el.alamatClient, el.keterangan, el.namaTtd, el.kontakTtd];
    for (var i = 0; i < plainInputs.length; i++) {
      plainInputs[i].addEventListener('input', function () {
        markDirty();
        recalcAndSave();
      });
    }
    el.denganTtd.addEventListener('change', function () {
      markDirty();
      recalcAndSave();
    });

    // Saran buku klien pada namaClient
    el.namaClient.addEventListener('input', function () {
      markDirty();
      renderClientSuggestions(el.namaClient.value);
      recalcAndSave();
    });
    el.namaClient.addEventListener('focus', function () {
      if (el.namaClient.value.trim()) {
        renderClientSuggestions(el.namaClient.value);
      }
    });
    el.namaClient.addEventListener('blur', function () {
      global.setTimeout(hideClientSuggestions, 120);
    });
    el.namaClient.addEventListener('keydown', function (e) {
      if (el.clientSuggestions.hidden || state.currentSuggestions.length === 0) return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        state.activeSuggestionIndex = (state.activeSuggestionIndex + 1) % state.currentSuggestions.length;
        highlightSuggestion(state.activeSuggestionIndex);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        state.activeSuggestionIndex = state.activeSuggestionIndex <= 0
          ? state.currentSuggestions.length - 1
          : state.activeSuggestionIndex - 1;
        highlightSuggestion(state.activeSuggestionIndex);
      } else if (e.key === 'Enter' && state.activeSuggestionIndex >= 0) {
        e.preventDefault();
        applyClientSuggestion(state.currentSuggestions[state.activeSuggestionIndex]);
      }
    });

    // Item
    el.btnAddItem.addEventListener('click', function () {
      var tr = addItemRow({ nama: '', qty: 1, harga: 0 });
      markDirty();
      scheduleDraftSave();
      var input = tr.querySelector('.f-nama');
      if (input) input.focus();
    });

    // Diskon & PPN
    el.diskon.addEventListener('input', function () {
      if (el.diskonType.value === 'nominal') {
        applyThousandsMask(el.diskon);
      } else {
        sanitizeDecimalInput(el.diskon);
      }
      markDirty();
      recalcAndSave();
    });

    el.diskonType.addEventListener('change', function () {
      var tipe = el.diskonType.value;
      if (tipe === 'nominal') {
        el.diskon.setAttribute('inputmode', 'numeric');
        var nomVal = App.parser.uang(el.diskon.value);
        el.diskon.value = nomVal ? App.hitung.formatAngka(nomVal) : '0';
      } else {
        el.diskon.setAttribute('inputmode', 'decimal');
        var pctVal = App.parser.desimal(el.diskon.value);
        el.diskon.value = pctVal ? App.hitung.formatDesimal(pctVal) : '0';
      }
      markDirty();
      recalcAndSave();
    });

    el.ppn.addEventListener('input', function () {
      sanitizeDecimalInput(el.ppn);
      markDirty();
      recalcAndSave();
    });

    // Unduh
    el.btnDownloadDocx.addEventListener('click', handleDownloadDocx);
    el.btnDownloadPdf.addEventListener('click', function () { handleDownloadPdf(''); });

    // Riwayat modal
    document.getElementById('btnSimpanDrive').addEventListener('click', simpanKeDrive);
    el.btnRiwayat.addEventListener('click', openRiwayatModal);
    el.btnCloseRiwayat.addEventListener('click', closeRiwayatModal);
    el.riwayatModal.addEventListener('click', function (e) {
      if (e.target === el.riwayatModal) closeRiwayatModal();
    });
    el.riwayatSearch.addEventListener('input', function () {
      renderRiwayatList(el.riwayatSearch.value);
    });
    el.btnExportJson.addEventListener('click', handleExportJson);
    el.btnImportJson.addEventListener('click', function () {
      el.importJsonInput.value = '';
      el.importJsonInput.click();
    });
    el.importJsonInput.addEventListener('change', function () {
      var file = el.importJsonInput.files && el.importJsonInput.files[0];
      handleImportJsonFile(file);
    });

    // Kode akses PDF modal
    el.btnCloseAccess.addEventListener('click', closeAccessModal);
    el.btnCancelAccess.addEventListener('click', closeAccessModal);
    el.accessModal.addEventListener('click', function (e) {
      if (e.target === el.accessModal) closeAccessModal();
    });
    el.accessForm.addEventListener('submit', function (e) {
      e.preventDefault();
      var kode = el.accessCodeInput.value.trim();
      if (!kode) {
        el.accessCodeMsg.textContent = 'Kode akses wajib diisi.';
        return;
      }
      App.storage.simpanKodeAkses(kode);
      var lanjutPdf = state.pendingPdfAfterAccess;
      var lanjutDrive = state.pendingDrive;
      closeAccessModal();
      if (lanjutDrive) {
        simpanKeDrive();
      } else if (lanjutPdf) {
        handleDownloadPdf(kode);
      }
    });
  }

  /* ===================== Inisialisasi ===================== */

  function init() {
    cacheElements();
    App.docx.siapkanTemplate();
    applyTheme(App.storage.ambilTema());
    renderKeteranganChips();
    updateRiwayatBadge();
    bindEvents();

    var draft = App.storage.ambilDraft();
    if (draft) {
      restoreSnapshot(draft, { refreshNomor: false });
      state.isDirty = formHasContent();
    } else {
      syncModeUI();
      el.tanggal.value = todayIsoLocal();
      applyModeDefaults({ keepPpn: false, keepTtd: false, resetPoDefaults: true });
      el.nomor.value = formatNomor(currentMode().defaultNomorNumber, currentMode(), el.tanggal.value);
      setItemRows([{ nama: '', qty: 1, harga: 0 }]);
      recalc();
    }

    App.drive.init(handleDriveStatus);
  }

  document.addEventListener('DOMContentLoaded', init);
})(window);