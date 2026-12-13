// Vercel Serverless Function — proxy konversi .docx -> PDF lewat iLovePDF API.
// Environment Variables wajib di Vercel:
//   - APP_ACCESS_CODE
//   - ILOVEPDF_PUBLIC_KEY
//   - ILOVEPDF_SECRET_KEY
//
// Endpoint: POST /api/convert-pdf
// Header wajib: X-Access-Code: <APP_ACCESS_CODE>
// Body (JSON): { "fileName": "001 - INV - ....docx", "fileBase64": "<base64 isi docx>" }
// Response: bytes PDF (Content-Type: application/pdf)

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const ILovePDFApi = require('@ilovepdf/ilovepdf-nodejs');
const ILovePDFFile = require('@ilovepdf/ilovepdf-nodejs/ILovePDFFile');

const MAX_BYTES = 3 * 1024 * 1024; // 3 MB
const MAX_BASE64_LENGTH = Math.ceil(MAX_BYTES / 3) * 4 + 16;

function safeCompareCode(provided, expected) {
  const hashProvided = crypto.createHash('sha256').update(String(provided), 'utf8').digest();
  const hashExpected = crypto.createHash('sha256').update(String(expected), 'utf8').digest();
  return crypto.timingSafeEqual(hashProvided, hashExpected);
}

function isDocxZipBuffer(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 4) return false;
  // Magic bytes local file header ZIP: PK\x03\x04
  const isZipHeader = buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04;
  if (!isZipHeader) return false;
  // Pastikan arsip ZIP memiliki struktur dokumen Word (.docx)
  return buf.includes(Buffer.from('word/document.xml', 'utf8'));
}

module.exports = async (req, res) => {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method tidak diizinkan, gunakan POST.' });
    return;
  }

  const expectedCode = (process.env.APP_ACCESS_CODE || '').trim();
  if (!expectedCode) {
    res.status(500).json({
      error: 'Server belum dikonfigurasi: APP_ACCESS_CODE belum diset di Environment Variables Vercel.',
    });
    return;
  }

  const rawHeader = req.headers['x-access-code'];
  const providedCode = Array.isArray(rawHeader)
    ? String(rawHeader[0] || '').trim()
    : String(rawHeader || '').trim();

  if (!providedCode) {
    res.status(401).json({ error: 'Kode akses belum diisi (header X-Access-Code wajib ada).' });
    return;
  }

  if (!safeCompareCode(providedCode, expectedCode)) {
    res.status(403).json({ error: 'Kode akses ditolak. Periksa kembali kode akses Anda.' });
    return;
  }

  const publicKey = process.env.ILOVEPDF_PUBLIC_KEY;
  const secretKey = process.env.ILOVEPDF_SECRET_KEY;
  if (!publicKey || !secretKey) {
    res.status(500).json({
      error: 'Server belum dikonfigurasi: ILOVEPDF_PUBLIC_KEY / ILOVEPDF_SECRET_KEY belum diset di Environment Variables Vercel.',
    });
    return;
  }

  const { fileName, fileBase64 } = req.body || {};
  if (typeof fileName !== 'string' || typeof fileBase64 !== 'string' || !fileName.trim() || !fileBase64.trim()) {
    res.status(400).json({ error: 'fileName dan fileBase64 wajib diisi di body.' });
    return;
  }

  const trimmedName = fileName.trim();
  if (!/\.docx$/i.test(trimmedName)) {
    res.status(400).json({ error: 'Format file tidak didukung. Hanya file .docx yang diizinkan.' });
    return;
  }

  const cleanBase64 = fileBase64.replace(/\s+/g, '');
  if (cleanBase64.length > MAX_BASE64_LENGTH) {
    res.status(413).json({ error: 'Ukuran file melebihi batas maksimal 3 MB.' });
    return;
  }

  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(cleanBase64) || cleanBase64.length % 4 !== 0) {
    res.status(400).json({ error: 'Data fileBase64 tidak valid.' });
    return;
  }

  const buffer = Buffer.from(cleanBase64, 'base64');
  if (buffer.length === 0) {
    res.status(400).json({ error: 'Isi file kosong.' });
    return;
  }

  if (buffer.length > MAX_BYTES) {
    res.status(413).json({ error: 'Ukuran file melebihi batas maksimal 3 MB.' });
    return;
  }

  if (!isDocxZipBuffer(buffer)) {
    res.status(400).json({ error: 'File bukan dokumen .docx berformat ZIP yang valid.' });
    return;
  }

  const safeBaseName = path.basename(trimmedName).replace(/[^a-zA-Z0-9._-]/g, '_');
  const uniqueSuffix = crypto.randomBytes(6).toString('hex');
  const tempPath = path.join(os.tmpdir(), `upload-${Date.now()}-${uniqueSuffix}-${safeBaseName}`);

  try {
    fs.writeFileSync(tempPath, buffer);

    const instance = new ILovePDFApi(publicKey, secretKey);
    const task = instance.newTask('officepdf');

    await task.start();
    const file = new ILovePDFFile(tempPath);
    await task.addFile(file);
    await task.process();
    const pdfData = await task.download();

    res.setHeader('Content-Type', 'application/pdf');
    res.status(200).send(pdfData);
  } catch (err) {
    console.error('convert-pdf error:', err);
    res.status(500).json({ error: err.message || 'Gagal convert ke PDF lewat iLovePDF.' });
  } finally {
    fs.unlink(tempPath, () => {});
  }
};