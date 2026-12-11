/**
 * سكريبت Google Apps Script لرفع فواتير وجرد "المتخصص" تلقائياً على Google Drive
 * التنظيم: فواتير / YYYY-MM-DD / فاتورة-46-اسم-العميل-2026-12-09.pdf
 *
 * خطوات التفعيل (مرة واحدة فقط - دقيقتين):
 * 1. افتح https://script.google.com واضغط "مشروع جديد" (New Project).
 * 2. امسح الكود الموجود والصق هذا الكود بالكامل ثم اضغط حفظ (Ctrl+S).
 * 3. اضغط "نشر" (Deploy) -> "عملية نشر جديدة" (New deployment).
 * 4. اختار النوع: "تطبيق ويب" (Web app).
 *    - التنفيذ كـ (Execute as): "أنا" (Me)
 *    - من لديه حق الوصول (Who has access): "أي شخص" (Anyone)
 * 5. اضغط "نشر" (Deploy) واسمح بالصلاحيات لـ Google Drive.
 * 6. انسخ رابط Web app URL والصقه داخل برنامج المتخصص في: الإعدادات -> النسخ الاحتياطي و Google Drive.
 */

function getOrCreateFolder_(parent, name) {
  var it = parent.getFoldersByName(name);
  if (it.hasNext()) return it.next();
  return parent.createFolder(name);
}

function sanitizeName_(s) {
  return String(s || 'file')
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

function doGet() {
  return ContentService
    .createTextOutput(JSON.stringify({ ok: true, service: 'AlMotakhasses Drive Uploader' }))
    .setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  try {
    var raw = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    var data = JSON.parse(raw);

    if (data.ping) {
      var rootPing = getOrCreateFolder_(DriveApp.getRootFolder(), sanitizeName_(data.folderRoot || 'فواتير'));
      return ContentService
        .createTextOutput(JSON.stringify({ ok: true, pong: true, folderId: rootPing.getId(), folderUrl: rootPing.getUrl() }))
        .setMimeType(ContentService.MimeType.JSON);
    }

    var rootName = sanitizeName_(data.folderRoot || 'فواتير');
    var dayName = sanitizeName_(data.dateKey || Utilities.formatDate(new Date(), 'Africa/Cairo', 'yyyy-MM-dd'));
    var fileName = sanitizeName_(data.fileName || ('فاتورة-' + Date.now() + '.pdf'));
    if (!/\.pdf$/i.test(fileName)) fileName += '.pdf';

    var rootFolder = getOrCreateFolder_(DriveApp.getRootFolder(), rootName);
    var dayFolder = getOrCreateFolder_(rootFolder, dayName);

    var pdfBlob;
    if (data.pdfBase64) {
      var bytes = Utilities.base64Decode(data.pdfBase64);
      pdfBlob = Utilities.newBlob(bytes, 'application/pdf', fileName);
    } else if (data.html) {
      var htmlStr = String(data.html);
      var htmlBlob = Utilities.newBlob(htmlStr, 'text/html; charset=utf-8', fileName.replace(/\.pdf$/i, '.html'));
      pdfBlob = htmlBlob.getAs('application/pdf').setName(fileName);
    } else {
      throw new Error('missing_pdf_or_html');
    }

    // استبدال الملف القديم لو بنفس الاسم في نفس اليوم لتجنب التكرار
    var existing = dayFolder.getFilesByName(fileName);
    while (existing.hasNext()) {
      existing.next().setTrashed(true);
    }

    var saved = dayFolder.createFile(pdfBlob);
    return ContentService
      .createTextOutput(JSON.stringify({
        ok: true,
        fileId: saved.getId(),
        fileName: saved.getName(),
        fileUrl: saved.getUrl(),
        folder: rootName + '/' + dayName
      }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService
      .createTextOutput(JSON.stringify({ ok: false, error: String(err && err.message ? err.message : err) }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}
