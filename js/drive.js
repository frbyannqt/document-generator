(function (global) {
  'use strict';

  var App = global.App = global.App || {};

  var CONSENT_FLAG_KEY = 'gdrive_consented_v2';
  var TOKEN_CACHE_KEY = 'gdrive_token_v2';
  var TOKEN_SAFETY_MARGIN_MS = 2 * 60 * 1000;
  var NUMBER_PATTERN = /^(\d+)/;
  var MAX_GIS_RETRIES = 50;
  var MAX_DRIVE_PAGES = 50;

  var accessToken = null;
  var tokenExpiresAt = 0;
  var tokenClient = null;
  var statusCallback = null;
  var initialized = false;
  var cacheFile = {};

  function safeSessionGet(key) {
    try {
      return global.sessionStorage.getItem(key);
    } catch (e) {
      return null;
    }
  }

  function safeSessionSet(key, value) {
    try {
      global.sessionStorage.setItem(key, value);
    } catch (e) {
      // Abaikan jika penyimpanan diblokir browser
    }
  }

  function safeSessionRemove(key) {
    try {
      global.sessionStorage.removeItem(key);
    } catch (e) {
      // Abaikan
    }
  }

  function safeLocalGet(key) {
    try {
      return global.localStorage.getItem(key);
    } catch (e) {
      return null;
    }
  }

  function safeLocalSet(key, value) {
    try {
      global.localStorage.setItem(key, value);
    } catch (e) {
      // Abaikan
    }
  }

  function emitStatus(info) {
    if (typeof statusCallback === 'function') {
      statusCallback(info);
    }
  }

  function saveToken(token, expiresInSeconds) {
    var ttlSec = Number(expiresInSeconds) > 0 ? Number(expiresInSeconds) : 3600;
    accessToken = token;
    tokenExpiresAt = Date.now() + (ttlSec * 1000);
    safeSessionSet(TOKEN_CACHE_KEY, JSON.stringify({
      accessToken: accessToken,
      expiresAt: tokenExpiresAt,
    }));
  }

  function clearToken() {
    accessToken = null;
    tokenExpiresAt = 0;
    safeSessionRemove(TOKEN_CACHE_KEY);
  }

  function loadCachedToken() {
    var raw = safeSessionGet(TOKEN_CACHE_KEY);
    if (!raw) return null;
    try {
      var parsed = JSON.parse(raw);
      if (!parsed || !parsed.accessToken || !parsed.expiresAt) return null;
      if (Date.now() >= parsed.expiresAt - TOKEN_SAFETY_MARGIN_MS) {
        safeSessionRemove(TOKEN_CACHE_KEY);
        return null;
      }
      return parsed;
    } catch (e) {
      return null;
    }
  }

  function getActiveToken() {
    if (accessToken && Date.now() < tokenExpiresAt - TOKEN_SAFETY_MARGIN_MS) {
      return accessToken;
    }
    var cached = loadCachedToken();
    if (cached) {
      accessToken = cached.accessToken;
      tokenExpiresAt = cached.expiresAt;
      return accessToken;
    }
    if (accessToken) {
      clearToken();
    }
    return null;
  }

  function isConnected() {
    return Boolean(getActiveToken());
  }

  function setupGisClient(attempt) {
    if (!global.google || !global.google.accounts || !global.google.accounts.oauth2) {
      if (attempt < MAX_GIS_RETRIES) {
        global.setTimeout(function () {
          setupGisClient(attempt + 1);
        }, 300);
      } else if (!isConnected()) {
        emitStatus({
          connected: false,
          loading: false,
          text: 'Google Drive tidak tersedia. Periksa koneksi internet.',
        });
      }
      return;
    }

    tokenClient = global.google.accounts.oauth2.initTokenClient({
      client_id: App.config.GOOGLE_CLIENT_ID,
      scope: App.config.DRIVE_SCOPE,
      callback: function (response) {
        if (response && response.access_token) {
          saveToken(response.access_token, response.expires_in);
          safeLocalSet(CONSENT_FLAG_KEY, '1');
          emitStatus({
            connected: true,
            loading: false,
            justLoggedIn: true,
            text: 'Terhubung ke Google Drive.',
          });
        } else {
          emitStatus({
            connected: isConnected(),
            loading: false,
            text: 'Login Google Drive dibatalkan atau gagal.',
          });
        }
      },
      error_callback: function () {
        emitStatus({
          connected: isConnected(),
          loading: false,
          text: 'Sesi Google berakhir. Klik Drive untuk login ulang.',
        });
      },
    });

    if (isConnected()) {
      return;
    }

    if (safeLocalGet(CONSENT_FLAG_KEY) === '1') {
      emitStatus({
        connected: false,
        loading: true,
        text: 'Menghubungkan ke Google Drive...',
      });
      try {
        tokenClient.requestAccessToken({ prompt: '' });
      } catch (e) {
        emitStatus({
          connected: false,
          loading: false,
          text: 'Belum login Google Drive.',
        });
      }
    }
  }

  function init(onStatus) {
    statusCallback = typeof onStatus === 'function' ? onStatus : null;

    var cached = loadCachedToken();
    if (cached) {
      accessToken = cached.accessToken;
      tokenExpiresAt = cached.expiresAt;
      emitStatus({
        connected: true,
        loading: false,
        justLoggedIn: false,
        text: 'Terhubung ke Google Drive.',
      });
    } else {
      emitStatus({
        connected: false,
        loading: false,
        justLoggedIn: false,
        text: 'Belum login Google Drive.',
      });
    }

    if (!initialized) {
      initialized = true;
      setupGisClient(0);
    }
  }

  function login() {
    if (!tokenClient) {
      emitStatus({
        connected: isConnected(),
        loading: false,
        text: 'Layanan Google belum siap. Tunggu sebentar lalu coba lagi.',
      });
      return;
    }
    emitStatus({
      connected: isConnected(),
      loading: true,
      text: 'Membuka login Google Drive...',
    });
    tokenClient.requestAccessToken({
      prompt: isConnected() ? '' : 'consent',
    });
  }

  async function daftarNomor(entitas, jenis) {
    var token = getActiveToken();
    if (!token) {
      throw new Error('Belum login Google Drive.');
    }

    var eKey = String(entitas || '').toLowerCase();
    var jKey = String(jenis || '').toLowerCase();
    var folderId = App.config.FOLDER_IDS[eKey] && App.config.FOLDER_IDS[eKey][jKey];
    if (!folderId) {
      throw new Error('Folder Drive tidak ditemukan untuk mode ini.');
    }

    var validExts = App.config.DRIVE_VALID_EXTENSIONS || ['docx', 'pdf'];
    var query = encodeURIComponent("'" + folderId + "' in parents and trashed = false");
    var baseUrl = 'https://www.googleapis.com/drive/v3/files?q=' + query +
      '&fields=nextPageToken,files(id,name,webViewLink)&pageSize=1000';

    var numbers = [];
    var daftar = [];
    var pageToken = null;
    var pageCount = 0;

    do {
      var url = pageToken
        ? baseUrl + '&pageToken=' + encodeURIComponent(pageToken)
        : baseUrl;

      var res = await fetch(url, {
        headers: { Authorization: 'Bearer ' + token },
      });

      if (res.status === 401) {
        clearToken();
        emitStatus({
          connected: false,
          loading: false,
          text: 'Sesi Google Drive kedaluwarsa. Klik Drive untuk login lagi.',
        });
        throw new Error('Login Google Drive kedaluwarsa. Silakan login ulang.');
      }

      if (!res.ok) {
        throw new Error('Gagal membaca folder Drive (HTTP ' + res.status + ').');
      }

      var payload = await res.json();
      var files = Array.isArray(payload.files) ? payload.files : [];

      for (var i = 0; i < files.length; i++) {
        var name = files[i] && files[i].name ? String(files[i].name).trim() : '';
        if (!name || name.indexOf('~$') === 0) continue;
        var dotIdx = name.lastIndexOf('.');
        var ext = dotIdx !== -1 ? name.slice(dotIdx + 1).toLowerCase() : '';
        if (validExts.indexOf(ext) === -1) continue;

        daftar.push({ id: files[i].id, name: name, link: files[i].webViewLink });
        var match = NUMBER_PATTERN.exec(name);
        if (match) {
          var num = parseInt(match[1], 10);
          if (Number.isFinite(num)) {
            numbers.push(num);
          }
        }
      }

      pageToken = payload.nextPageToken || null;
      pageCount++;
    } while (pageToken && pageCount < MAX_DRIVE_PAGES);

    cacheFile[eKey + '/' + jKey] = daftar;
    return numbers;
  }

  function fileTersimpan(entitas, jenis) {
    return cacheFile[entitas + '/' + jenis] || [];
  }

  // Buat file baru di folder mode ini, atau timpa isinya kalau idLama diisi
  async function upload(entitas, jenis, nama, blob, idLama) {
    var token = getActiveToken();
    if (!token) throw new Error('Login Google Drive dulu (tombol Drive).');

    var url = 'https://www.googleapis.com/upload/drive/v3/files';
    var opsi = { method: 'PATCH', headers: { Authorization: 'Bearer ' + token }, body: blob };
    if (idLama) {
      url += '/' + encodeURIComponent(idLama) + '?uploadType=media&fields=webViewLink';
    } else {
      var form = new FormData();
      var meta = { name: nama, parents: [App.config.FOLDER_IDS[entitas][jenis]] };
      form.append('metadata', new Blob([JSON.stringify(meta)], { type: 'application/json' }));
      form.append('file', blob);
      url += '?uploadType=multipart&fields=webViewLink';
      opsi.method = 'POST';
      opsi.body = form;
    }
    var res = await fetch(url, opsi);
    if (res.status === 401) {
      clearToken();
      throw new Error('Sesi Drive habis. Klik tombol Drive lalu coba lagi.');
    }
    if (!res.ok) throw new Error('Gagal upload ke Drive (HTTP ' + res.status + ').');
    return res.json();
  }

  App.drive = {
    init: init,
    login: login,
    daftarNomor: daftarNomor,
    fileTersimpan: fileTersimpan,
    upload: upload,
    isConnected: isConnected,
  };
})(window);