(function (global) {
  'use strict';

  var App = global.App = global.App || {};

  var SATUAN = [
    '', 'Satu', 'Dua', 'Tiga', 'Empat', 'Lima',
    'Enam', 'Tujuh', 'Delapan', 'Sembilan', 'Sepuluh', 'Sebelas',
  ];

  function toNonNegativeNumber(v) {
    var n = Number(v);
    if (!Number.isFinite(n) || n < 0) return 0;
    return n;
  }

  function total(items, diskon, ppnPersen) {
    var list = Array.isArray(items) ? items : [];
    var jumlah = [];
    var subtotal = 0;

    for (var i = 0; i < list.length; i++) {
      var item = list[i] || {};
      var qty = toNonNegativeNumber(item.qty);
      var harga = toNonNegativeNumber(item.harga);
      var lineTotal = Math.round(qty * harga);
      jumlah.push(lineTotal);
      subtotal += lineTotal;
    }

    var diskObj = diskon || { tipe: 'nominal', nilai: 0 };
    var diskNilai = toNonNegativeNumber(diskObj.nilai);
    var diskonNominal = diskObj.tipe === 'percent'
      ? Math.round((subtotal * diskNilai) / 100)
      : Math.round(diskNilai);

    // Pastikan total tidak negatif bila diskon melebihi subtotal;
    // nilai diskon tetap dikembalikan apa adanya agar validasi bisa memblokir.
    var dasarPpn = Math.max(0, subtotal - diskonNominal);
    var ppnRate = toNonNegativeNumber(ppnPersen);
    var ppnNominal = ppnRate > 0 ? Math.round((dasarPpn * ppnRate) / 100) : 0;
    var grandTotal = dasarPpn + ppnNominal;

    return {
      jumlah: jumlah,
      subtotal: subtotal,
      diskon: diskonNominal,
      ppn: ppnNominal,
      total: grandTotal,
    };
  }

  function terbilangAngka(n) {
    var num = Math.floor(Math.abs(Number(n) || 0));
    if (num === 0) return 'Nol';

    function rec(x) {
      if (x < 12) return SATUAN[x];
      if (x < 20) return (rec(x - 10) + ' Belas').trim();
      if (x < 100) {
        var sisaPuluh = x % 10;
        return (rec(Math.floor(x / 10)) + ' Puluh' + (sisaPuluh !== 0 ? ' ' + rec(sisaPuluh) : '')).trim();
      }
      if (x < 200) {
        var sisaSeratus = x % 100;
        return ('Seratus' + (sisaSeratus !== 0 ? ' ' + rec(sisaSeratus) : '')).trim();
      }
      if (x < 1000) {
        var sisaRatus = x % 100;
        return (rec(Math.floor(x / 100)) + ' Ratus' + (sisaRatus !== 0 ? ' ' + rec(sisaRatus) : '')).trim();
      }
      if (x < 2000) {
        var sisaSeribu = x % 1000;
        return ('Seribu' + (sisaSeribu !== 0 ? ' ' + rec(sisaSeribu) : '')).trim();
      }
      if (x < 1000000) {
        var sisaRibu = x % 1000;
        return (rec(Math.floor(x / 1000)) + ' Ribu' + (sisaRibu !== 0 ? ' ' + rec(sisaRibu) : '')).trim();
      }
      if (x < 1000000000) {
        var sisaJuta = x % 1000000;
        return (rec(Math.floor(x / 1000000)) + ' Juta' + (sisaJuta !== 0 ? ' ' + rec(sisaJuta) : '')).trim();
      }
      if (x < 1000000000000) {
        var sisaMiliar = x % 1000000000;
        return (rec(Math.floor(x / 1000000000)) + ' Miliar' + (sisaMiliar !== 0 ? ' ' + rec(sisaMiliar) : '')).trim();
      }
      if (x < 1000000000000000) {
        var sisaTriliun = x % 1000000000000;
        return (rec(Math.floor(x / 1000000000000)) + ' Triliun' + (sisaTriliun !== 0 ? ' ' + rec(sisaTriliun) : '')).trim();
      }
      return 'Angka Terlalu Besar';
    }

    return rec(num).replace(/\s+/g, ' ').trim();
  }

  function terbilang(angka) {
    var bulat = Math.round(Number(angka) || 0);
    if (bulat < 0) bulat = 0;
    return terbilangAngka(bulat) + ' Rupiah';
  }

  function formatAngka(n) {
    var bulat = Math.round(Number(n) || 0);
    var neg = bulat < 0 ? '-' : '';
    var absStr = String(Math.abs(bulat));
    return neg + absStr.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  }

  function formatQty(qty) {
    var n = Number(qty);
    if (!Number.isFinite(n)) return '0';
    var cleaned = Number(n.toFixed(6));
    return String(cleaned).replace('.', ',');
  }

  function formatDesimal(n) {
    var num = Number(n);
    if (!Number.isFinite(num)) return '0';
    var cleaned = Number(num.toFixed(4));
    return String(cleaned).replace('.', ',');
  }

  App.hitung = {
    total: total,
    terbilang: terbilang,
    terbilangAngka: terbilangAngka,
    formatAngka: formatAngka,
    formatQty: formatQty,
    formatDesimal: formatDesimal,
  };
})(window);