'use strict';
/**
 * طبقة التخزين: ملف JSON واحد في الذاكرة مع حفظ ذرّي.
 *  - الكتابة: ملف مؤقت ← fsync ← rename (لا يبقى ملف نصف مكتوب عند انقطاع العملية).
 *  - نسخ احتياطية دورية في data/backups مع تدوير، ونسخة إلزامية قبل أي ترحيل.
 *  - عند تلف db.json تُستعاد أحدث نسخة سليمة، ولا يُعاد البذر فوق بيانات تالفة أبداً.
 *  - نسخة واحدة من العملية فقط تكتب في هذا الملف (انظر docs/OPERATIONS.md).
 */
const fs = require('fs');
const path = require('path');
const config = require('./config');
const { migrate, checkIntegrity, CURRENT_VERSION } = require('./migrations');
const { buildInitialData } = require('./seed');
const { hashPasswordSync } = require('./passwords');

let db = null;
let lastBackupAt = 0;
const notices = [];

const dbFile = () => path.join(config.dataDir, 'db.json');
const stamp = () => new Date().toISOString().replace(/[:.]/g, '-');

function writeAtomic(file, content) {
  const tmp = `${file}.${process.pid}.tmp`;
  const fd = fs.openSync(tmp, 'w', 0o600);
  try {
    fs.writeSync(fd, content);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tmp, file);
  try {
    const dfd = fs.openSync(path.dirname(file), 'r');
    try { fs.fsyncSync(dfd); } finally { fs.closeSync(dfd); }
  } catch {
    /* بعض أنظمة الملفات (ومنصات مثل Windows) لا تدعم fsync للمجلد */
  }
}

function listBackups() {
  if (!fs.existsSync(config.backupDir)) return [];
  return fs.readdirSync(config.backupDir)
    .filter((f) => f.startsWith('db-') && f.endsWith('.json'))
    .sort()
    .reverse();
}

function pruneBackups() {
  listBackups().slice(config.backups.keep).forEach((f) => {
    try { fs.unlinkSync(path.join(config.backupDir, f)); } catch { /* تجاهل */ }
  });
}

function backupFile(reason) {
  const src = dbFile();
  if (!fs.existsSync(src)) return null;
  fs.mkdirSync(config.backupDir, { recursive: true, mode: 0o700 });
  const dest = path.join(config.backupDir, `db-${stamp()}-${reason}.json`);
  fs.copyFileSync(src, dest);
  fs.chmodSync(dest, 0o600);
  lastBackupAt = Date.now();
  pruneBackups();
  return dest;
}

function recoverFromBackup(corruptError) {
  for (const f of listBackups()) {
    const candidate = path.join(config.backupDir, f);
    try {
      const data = JSON.parse(fs.readFileSync(candidate, 'utf8'));
      const quarantine = `${dbFile()}.corrupt-${stamp()}`;
      fs.renameSync(dbFile(), quarantine);
      fs.copyFileSync(candidate, dbFile());
      notices.push(`⚠ db.json كان تالفاً (${corruptError.message}). استُعيدت النسخة ${f} وحُفظ التالف في ${path.basename(quarantine)}.`);
      return data;
    } catch {
      /* جرّب الأقدم */
    }
  }
  throw new Error(`ملف البيانات ${dbFile()} تالف ولا توجد نسخة احتياطية سليمة. لن يُعاد إنشاؤه تلقائياً حفاظاً على ما يمكن إنقاذه. السبب: ${corruptError.message}`);
}

function load() {
  if (db) return db;
  fs.mkdirSync(config.uploadDir, { recursive: true, mode: 0o700 });
  fs.mkdirSync(config.backupDir, { recursive: true, mode: 0o700 });
  const file = dbFile();

  const latest = listBackups()[0];
  if (latest) lastBackupAt = fs.statSync(path.join(config.backupDir, latest)).mtimeMs;

  if (fs.existsSync(file)) {
    let data;
    try {
      data = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (err) {
      data = recoverFromBackup(err);
    }
    db = data;
    if ((db.schemaVersion || 0) < CURRENT_VERSION) {
      const backup = backupFile(`pre-migration-v${db.schemaVersion || 0}`);
      const ctx = { hashSync: hashPasswordSync, isProd: config.isProd, warnings: [] };
      const applied = migrate(db, ctx);
      save();
      notices.push(`ترحيل البيانات: ${applied.join(' | ')}${backup ? ` (نسخة قبل الترحيل: ${path.basename(backup)})` : ''}`);
      ctx.warnings.forEach((w) => notices.push(w));
    }
  } else {
    const { data, notices: n } = buildInitialData({ hashSync: hashPasswordSync, config });
    db = data;
    save();
    notices.push(...n);
  }

  const problems = checkIntegrity(db);
  if (problems.length) {
    notices.push(`تحذيرات اتساق البيانات (${problems.length}):`);
    problems.slice(0, 20).forEach((p) => notices.push(` - ${p}`));
  }
  return db;
}

function save() {
  if (!db) throw new Error('store.load() لم يُستدعَ بعد');
  writeAtomic(dbFile(), JSON.stringify(db));
  if (Date.now() - lastBackupAt > config.backups.intervalMs) backupFile('auto');
}

/** رسائل بدء التشغيل (ترحيل، كلمات مرور مولّدة، تحذيرات). تُفرَّغ بعد القراءة. */
function takeNotices() {
  return notices.splice(0, notices.length);
}

/** لأغراض الاختبار فقط. */
function _resetForTests() {
  db = null;
  lastBackupAt = 0;
  notices.length = 0;
}

module.exports = {
  load, save, takeNotices, backupFile, listBackups, _resetForTests,
  get DB_FILE() { return dbFile(); },
  get UPLOAD_DIR() { return config.uploadDir; },
};
