(function (global) {
  'use strict';

  var App = global.App = global.App || {};

  var ROMAWI_LIST = (App.config && App.config.ROMAWI)
    ? App.config.ROMAWI
    : ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];

  var HEADER_KEYS = {
    ENTITAS: 'entitas',
    JENIS_SURAT: 'jenis',
    NAMA_CLIENT: 'namaClient',
    ALAMAT_CLIENT: 'alamatClient',
    NOMOR_PO: 'poNo',
    TANGGAL_PO: 'poDate',
    TANGGAL_SURAT: 'tanggal',
    ROMAWI_SURAT: 'romawiSurat',
    NOMOR_URUT_SURAT: 'nomorUrutSurat',
    DISKON: 'diskon',
    KETERANGAN: 'keterangan',
    PERIHAL: 'perihal',
    LAMPIRAN: 'lampiran',
  };

  function stripMarkdown(teks) {
    var s = String(teks == null ? '' : teks).trim();
    s = s.replace(/^[`]+|[`]+$/g, '').trim();
    s = s.replace(/^\*\*|\*\*$/g, '').replace(/^__|__$/g, '').trim();
    s = s.replace(/^\*|\*$/g, '').replace(/^_|_$/g, '').trim();
    return s;
  }

  function stripLeadingBullet(line) {
    return line.replace(/^\s*(?:[-*•]+)\s+/, '').trim();
  }

  function uang(teks) {
    if (typeof teks === 'number') {
      if (!Number.isFinite(teks) || teks < 0) return null;
      return Math.round(teks);
    }
    if (teks == null) return null;

    var s = String(teks).trim();
    if (!s) return null;

    // Buang awalan Rp / Rp. dan akhiran ,- / .-
    s = s.replace(/^rp\.?\s*/i, '');
    s = s.replace(/\s*[.,]-$/, '');
    s = s.replace(/\s+/g, '');

    if (!s || !/^[0-9.,]+$/.test(s)) return null;

    // Angka polos
    if (/^\d+$/.test(s)) {
      return parseInt(s, 10);
    }

    var hasDot = s.indexOf('.') !== -1;
    var hasComma = s.indexOf(',') !== -1;

    // Kombinasi titik dan koma
    if (hasDot && hasComma) {
      // Gaya Indonesia: 150.000,00 atau 1.250.000,5
      if (/^\d{1,3}(\.\d{3})+,\d{1,2}$/.test(s)) {
        var idVal = parseFloat(s.replace(/\./g, '').replace(',', '.'));
        return Number.isFinite(idVal) ? Math.round(idVal) : null;
      }
      // Gaya internasional: 150,000.00 atau 1,250,000.5
      if (/^\d{1,3}(,\d{3})+\.\d{1,2}$/.test(s)) {
        var usVal = parseFloat(s.replace(/,/g, ''));
        return Number.isFinite(usVal) ? Math.round(usVal) : null;
      }
      return null;
    }

    // Hanya titik
    if (hasDot) {
      // Titik diikuti tepat 3 digit sebagai pemisah ribuan: 150.000 atau 1.250.000
      if (/^\d{1,3}(\.\d{3})+$/.test(s)) {
        return parseInt(s.replace(/\./g, ''), 10);
      }
      // Desimal 1-2 digit: 150000.00 atau 150000.5
      if (/^\d+\.\d{1,2}$/.test(s)) {
        var dotDec = parseFloat(s);
        return Number.isFinite(dotDec) ? Math.round(dotDec) : null;
      }
      return null;
    }

    // Hanya koma
    if (hasComma) {
      // Koma diikuti tepat 3 digit sebagai pemisah ribuan: 150,000 atau 1,250,000
      if (/^\d{1,3}(,\d{3})+$/.test(s)) {
        return parseInt(s.replace(/,/g, ''), 10);
      }
      // Desimal 1-2 digit: 150000,00 atau 150000,5
      if (/^\d+,\d{1,2}$/.test(s)) {
        var comDec = parseFloat(s.replace(',', '.'));
        return Number.isFinite(comDec) ? Math.round(comDec) : null;
      }
      return null;
    }

    return null;
  }

  function desimal(teks) {
    if (typeof teks === 'number') {
      if (!Number.isFinite(teks) || teks < 0) return null;
      return teks;
    }
    if (teks == null) return null;

    var s = String(teks).trim();
    if (!s) return null;

    // Buang awalan Rp / akhiran ,- jika terbawa, lalu buang spasi pinggir
    s = s.replace(/^rp\.?\s*/i, '');
    s = s.replace(/\s*[.,]-$/, '').trim();

    if (!s || !/^[0-9.,]+$/.test(s)) return null;

    // Angka polos
    if (/^\d+$/.test(s)) {
      return parseInt(s, 10);
    }

    var hasDot = s.indexOf('.') !== -1;
    var hasComma = s.indexOf(',') !== -1;

    // Ribuan titik + desimal koma: 1.000,5 atau 1.000.000,25
    if (hasDot && hasComma) {
      if (/^[1-9]\d{0,2}(\.\d{3})+,\d+$/.test(s)) {
        var mixedVal = parseFloat(s.replace(/\./g, '').replace(',', '.'));
        return Number.isFinite(mixedVal) ? mixedVal : null;
      }
      return null;
    }

    // Koma selalu desimal pada qty dan persen
    if (hasComma) {
      if (/^\d+,\d+$/.test(s)) {
        var comVal = parseFloat(s.replace(',', '.'));
        return Number.isFinite(comVal) ? comVal : null;
      }
      return null;
    }

    // Titik adalah ribuan hanya untuk pola 1.000 / 1.000.000 (bukan 0.500)
    if (hasDot) {
      if (/^[1-9]\d{0,2}(\.\d{3})+$/.test(s)) {
        return parseInt(s.replace(/\./g, ''), 10);
      }
      if (/^\d+\.\d+$/.test(s)) {
        var dotVal = parseFloat(s);
        return Number.isFinite(dotVal) ? dotVal : null;
      }
      return null;
    }

    return null;
  }

  function isValidIsoDate(s) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    var parts = s.split('-').map(Number);
    var d = new Date(parts[0], parts[1] - 1, parts[2]);
    return d.getFullYear() === parts[0] &&
      d.getMonth() === parts[1] - 1 &&
      d.getDate() === parts[2];
  }

  function isMarkdownSeparatorRow(line) {
    var stripped = line.replace(/^\||\|$/g, '').trim();
    if (!stripped || stripped.indexOf('-') === -1) return false;
    return /^[\s|:\-]+$/.test(stripped);
  }

  function isItemTableHeader(cells) {
    if (cells.length < 4) return false;
    var c0 = cells[0].toLowerCase();
    var c1 = cells[1].toLowerCase();
    var c2 = cells[2].toLowerCase();
    var c3 = cells[3].toLowerCase();
    var noHeader = /^(no\.?|#)$/.test(c0);
    var nameHeader = /(nama|uraian|item|deskripsi|barang|jasa)/.test(c1);
    var qtyHeader = /(qty|banyak|jumlah|vol)/.test(c2);
    var priceHeader = /(harga|price|tarif|satuan)/.test(c3);
    return (noHeader && nameHeader) || (nameHeader && qtyHeader && priceHeader);
  }

  function matchHeaderLine(cleanedLine) {
    var colonIdx = cleanedLine.indexOf(':');
    if (colonIdx === -1) return null;
    var rawKey = stripMarkdown(cleanedLine.slice(0, colonIdx)).toUpperCase().replace(/\s+/g, '_');
    var rawVal = stripMarkdown(cleanedLine.slice(colonIdx + 1));
    if (rawKey === 'ITEM' || rawKey === 'ITEMS') {
      return { isItemMarker: true };
    }
    if (Object.prototype.hasOwnProperty.call(HEADER_KEYS, rawKey)) {
      return {
        isItemMarker: false,
        key: rawKey,
        field: HEADER_KEYS[rawKey],
        value: rawVal,
      };
    }
    return null;
  }

  function parseDiskonValue(rawVal) {
    var trimmed = rawVal.trim();
    if (!trimmed || trimmed === '-') return { empty: true };

    // Bentuk persentase: "2,5%", "10 %", "2,5 persen"
    var pctMatch = trimmed.match(/^(.+?)\s*(%|persen)$/i);
    if (pctMatch) {
      var pctVal = desimal(pctMatch[1]);
      if (pctVal === null) return { invalid: true };
      return { value: { tipe: 'percent', nilai: pctVal } };
    }

    // Bentuk nominal rupiah
    var nomVal = uang(trimmed);
    if (nomVal === null) return { invalid: true };
    return { value: { tipe: 'nominal', nilai: nomVal } };
  }

  function gem(teks) {
    if (!teks || !String(teks).trim()) {
      return { data: null, barisGagal: [], error: 'Teks tempelan masih kosong.' };
    }

    var lines = String(teks).replace(/\r\n?/g, '\n').split('\n');
    var data = {};
    var items = [];
    var barisGagal = [];
    var inItems = false;

    for (var i = 0; i < lines.length; i++) {
      var rawLine = lines[i].trim();
      if (!rawLine) continue;

      // Abaikan pagar kode markdown (``` atau ~~~)
      if (/^(```|~~~)/.test(rawLine)) continue;

      var noBullet = stripLeadingBullet(rawLine);
      if (!noBullet) continue;

      // Cek apakah baris adalah header field atau penanda ITEM:
      var header = matchHeaderLine(noBullet);
      if (header) {
        if (header.isItemMarker) {
          inItems = true;
          continue;
        }

        var val = header.value;
        var isEmpty = !val || val === '-';

        if (header.key === 'ENTITAS') {
          if (!isEmpty) {
            var entUp = val.toUpperCase();
            if (entUp === 'PT' || entUp === 'CV') {
              data.entitas = entUp.toLowerCase();
            } else {
              barisGagal.push(rawLine);
            }
          }
        } else if (header.key === 'JENIS_SURAT') {
          if (!isEmpty) {
            var jenUp = val.toUpperCase();
            if (jenUp === 'INVOICE' || jenUp === 'PENAWARAN') {
              data.jenis = jenUp.toLowerCase();
            } else {
              barisGagal.push(rawLine);
            }
          }
        } else if (header.key === 'TANGGAL_SURAT') {
          if (!isEmpty) {
            if (isValidIsoDate(val)) {
              data.tanggal = val;
            } else {
              barisGagal.push(rawLine);
            }
          }
        } else if (header.key === 'ROMAWI_SURAT') {
          if (!isEmpty) {
            var romUp = val.toUpperCase();
            if (ROMAWI_LIST.indexOf(romUp) !== -1) {
              data.romawiSurat = romUp;
            } else {
              barisGagal.push(rawLine);
            }
          }
        } else if (header.key === 'NOMOR_URUT_SURAT') {
          if (!isEmpty) {
            var digits = val.replace(/\D/g, '');
            if (digits) {
              data.nomorUrutSurat = digits;
            } else {
              barisGagal.push(rawLine);
            }
          }
        } else if (header.key === 'DISKON') {
          var parsedDiskon = parseDiskonValue(val);
          if (parsedDiskon.invalid) {
            barisGagal.push(rawLine);
          } else if (!parsedDiskon.empty) {
            data.diskon = parsedDiskon.value;
          }
        } else if (header.key === 'KETERANGAN') {
          if (!isEmpty) {
            var poin = val
              .split('||')
              .map(function (p) { return stripMarkdown(p); })
              .filter(function (p) { return p.length > 0 && p !== '-'; });
            if (poin.length > 0) {
              data.keterangan = poin.join('\n');
            }
          }
        } else {
          if (!isEmpty) {
            data[header.field] = val;
          }
        }
        continue;
      }

      if (!inItems) {
        continue;
      }

      // Di bagian ITEM: abaikan garis pemisah tabel markdown
      if (isMarkdownSeparatorRow(noBullet)) continue;

      if (noBullet.indexOf('|') === -1) {
        barisGagal.push(rawLine);
        continue;
      }

      var tableLine = noBullet.replace(/^\|/, '').replace(/\|$/, '');
      var cells = tableLine.split('|').map(function (c) {
        return stripMarkdown(c);
      });

      if (isItemTableHeader(cells)) continue;

      if (cells.length < 4) {
        barisGagal.push(rawLine);
        continue;
      }

      var namaItem = cells[1].trim();
      var qtyVal = desimal(cells[2]);
      var hargaVal = uang(cells[3]);

      // Jika ada kolom ke-5 (misal kolom Jumlah dari tabel markdown), abaikan selama valid
      if (cells.length > 5) {
        barisGagal.push(rawLine);
        continue;
      }
      if (cells.length === 5 && cells[4] && uang(cells[4]) === null) {
        barisGagal.push(rawLine);
        continue;
      }

      if (!namaItem || qtyVal === null || hargaVal === null) {
        barisGagal.push(rawLine);
        continue;
      }

      items.push({
        nama: namaItem,
        qty: qtyVal,
        harga: hargaVal,
      });
    }

    if (!data.namaClient) {
      return {
        data: null,
        barisGagal: barisGagal,
        error: 'NAMA_CLIENT tidak ditemukan atau kosong.',
      };
    }

    if (items.length === 0) {
      return {
        data: null,
        barisGagal: barisGagal,
        error: 'Tidak ada baris item yang valid setelah ITEM:.',
      };
    }

    data.items = items;

    return {
      data: data,
      barisGagal: barisGagal,
      error: null,
    };
  }

  App.parser = {
    uang: uang,
    desimal: desimal,
    gem: gem,
  };
})(window);