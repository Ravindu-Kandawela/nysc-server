'use strict';
const fs = require('fs');
const path = require('path');
const db = require('../db');

const BACKUP_DIR = process.env.BACKUP_DIR || path.join(__dirname, '../../backups');
const DEFAULT_MAX_KEEP = 14;
const CHECK_INTERVAL_MS = 60 * 60 * 1000; // Check every 1 hour

let schedulerTimer = null;
let backupInProgress = false;

function ensureBackupDir() {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
}

function sqlEscape(val) {
  if (val === null || val === undefined) return 'NULL';
  if (typeof val === 'number' || typeof val === 'bigint') return String(val);
  if (typeof val === 'boolean') return val ? '1' : '0';
  if (val instanceof Date) {
    return `'${val.toISOString().slice(0, 19).replace('T', ' ')}'`;
  }
  if (typeof val === 'object') {
    val = JSON.stringify(val);
  }
  const s = String(val)
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r')
    .replace(/\0/g, '\\0');
  return `'${s}'`;
}

function formatStamp(d = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
}

async function getBackupSettings() {
  const [rows] = await db.query(
    "SELECT k, v FROM settings WHERE k IN ('auto_backup_enabled', 'auto_backup_interval_hours', 'auto_backup_max_keep', 'auto_backup_email', 'last_backup_at', 'last_backup_file', 'teacher_email')"
  );
  const map = {};
  rows.forEach(r => { map[r.k] = r.v; });
  return {
    enabled: map.auto_backup_enabled !== 'false',
    intervalHours: Math.max(1, Number(map.auto_backup_interval_hours) || 24),
    maxKeep: Math.max(3, Number(map.auto_backup_max_keep) || DEFAULT_MAX_KEEP),
    emailEnabled: map.auto_backup_email === 'true',
    lastBackupAt: map.last_backup_at || null,
    lastBackupFile: map.last_backup_file || null
  };
}

function listBackups() {
  ensureBackupDir();
  const files = fs.readdirSync(BACKUP_DIR)
    .filter(f => f.endsWith('.sql'))
    .map(f => {
      const full = path.join(BACKUP_DIR, f);
      const stat = fs.statSync(full);
      const trigger = f.includes('_auto.') ? 'auto' : 'manual';
      return {
        filename: f,
        sizeBytes: stat.size,
        sizeKB: Math.round((stat.size / 1024) * 10) / 10,
        createdAt: stat.mtime.toISOString(),
        trigger
      };
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return files;
}

function getBackupFilePath(filename) {
  const safe = path.basename(String(filename || ''));
  if (!safe || !safe.endsWith('.sql') || safe !== filename) {
    throw new Error('Invalid backup filename');
  }
  const full = path.join(BACKUP_DIR, safe);
  if (!fs.existsSync(full)) {
    throw new Error('Backup file not found');
  }
  return full;
}

function deleteBackup(filename) {
  const full = getBackupFilePath(filename);
  fs.unlinkSync(full);
  return { deleted: filename };
}

function pruneOldBackups(maxKeep = DEFAULT_MAX_KEEP) {
  const all = listBackups();
  if (all.length <= maxKeep) return;
  const toDelete = all.slice(maxKeep);
  for (const item of toDelete) {
    try {
      fs.unlinkSync(path.join(BACKUP_DIR, item.filename));
    } catch (_) {
      // ignore cleanup error
    }
  }
}

async function sendBackupEmailIfConfigured(filePath, filename, stats) {
  try {
    if (!process.env.SMTP_USER || !process.env.SMTP_PASS) return false;
    const nodemailer = require('nodemailer');
    const transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST || 'smtp.gmail.com',
      port: Number(process.env.SMTP_PORT) || 465,
      secure: (Number(process.env.SMTP_PORT) || 465) === 465,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
    });
    const toEmail = process.env.BACKUP_EMAIL_TO || process.env.SMTP_USER;
    await transporter.sendMail({
      from: `"NYSC System Backup" <${process.env.SMTP_USER}>`,
      to: toEmail,
      subject: `NYSC Database Backup - ${filename}`,
      text: `Automatic/manual NYSC database backup completed.\n\nFile: ${filename}\nTables: ${stats.tables}\nRows: ${stats.rows}\nSize: ${stats.sizeKB} KB\nTime: ${new Date().toISOString()}`,
      attachments: [{ filename, path: filePath }]
    });
    return true;
  } catch (err) {
    console.warn('[BACKUP] Email delivery failed:', err.message);
    return false;
  }
}

async function createDatabaseBackup({ trigger = 'manual', sendEmail = null } = {}) {
  if (backupInProgress) {
    throw new Error('A backup is already in progress. Please wait a moment.');
  }
  backupInProgress = true;
  try {
    ensureBackupDir();
    const cfg = await getBackupSettings();
    const tag = trigger === 'auto' ? 'auto' : 'manual';
    const filename = `nysc_backup_${formatStamp()}_${tag}.sql`;
    const filePath = path.join(BACKUP_DIR, filename);

    const stream = fs.createWriteStream(filePath, { encoding: 'utf8' });
    stream.write('-- NYSC Teacher Records & Lesson Planning System Backup\n');
    stream.write(`-- Generated: ${new Date().toISOString()} (${tag})\n`);
    stream.write('SET FOREIGN_KEY_CHECKS=0;\n\n');

    const [tablesRes] = await db.query('SHOW TABLES');
    const tables = tablesRes.map(row => Object.values(row)[0]);

    let totalRows = 0;
    for (const table of tables) {
      const [createRes] = await db.query(`SHOW CREATE TABLE \`${table}\``);
      const createSql = createRes[0]['Create Table'];
      stream.write(`-- Table: ${table}\n`);
      stream.write(`DROP TABLE IF EXISTS \`${table}\`;\n`);
      stream.write(`${createSql};\n\n`);

      const [rows] = await db.query(`SELECT * FROM \`${table}\``);
      totalRows += rows.length;
      if (rows.length > 0) {
        const keys = Object.keys(rows[0]);
        const cols = keys.map(c => `\`${c}\``).join(', ');
        const chunkSize = 100;
        for (let i = 0; i < rows.length; i += chunkSize) {
          const chunk = rows.slice(i, i + chunkSize);
          const values = chunk.map(row => `(${keys.map(k => sqlEscape(row[k])).join(', ')})`).join(',\n  ');
          stream.write(`INSERT INTO \`${table}\` (${cols}) VALUES\n  ${values};\n`);
        }
        stream.write('\n');
      }
    }

    stream.write('SET FOREIGN_KEY_CHECKS=1;\n');
    await new Promise((resolve, reject) => {
      stream.on('error', reject);
      stream.end(resolve);
    });

    const stat = fs.statSync(filePath);
    const sizeKB = Math.round((stat.size / 1024) * 10) / 10;
    const nowIso = new Date().toISOString();

    await db.query(
      "INSERT INTO settings (k, v) VALUES ('last_backup_at', ?), ('last_backup_file', ?) ON DUPLICATE KEY UPDATE v = VALUES(v)",
      [nowIso, filename]
    );

    pruneOldBackups(cfg.maxKeep);

    const shouldEmail = sendEmail !== null ? sendEmail : cfg.emailEnabled;
    let emailed = false;
    if (shouldEmail) {
      emailed = await sendBackupEmailIfConfigured(filePath, filename, {
        tables: tables.length,
        rows: totalRows,
        sizeKB
      });
    }

    return {
      filename,
      sizeBytes: stat.size,
      sizeKB,
      tables: tables.length,
      rows: totalRows,
      createdAt: nowIso,
      trigger: tag,
      emailed
    };
  } finally {
    backupInProgress = false;
  }
}

async function runScheduledBackupCheck() {
  try {
    const cfg = await getBackupSettings();
    if (!cfg.enabled) return;

    const backups = listBackups();
    const latestMs = backups.length > 0
      ? new Date(backups[0].createdAt).getTime()
      : (cfg.lastBackupAt ? new Date(cfg.lastBackupAt).getTime() : 0);

    const elapsedMs = Date.now() - (Number.isFinite(latestMs) ? latestMs : 0);
    const intervalMs = cfg.intervalHours * 60 * 60 * 1000;

    if (!latestMs || elapsedMs >= intervalMs) {
      const res = await createDatabaseBackup({ trigger: 'auto' });
      console.log(`[BACKUP] Automatic backup created: ${res.filename} (${res.rows} rows, ${res.sizeKB} KB)`);
    }
  } catch (err) {
    console.warn('[BACKUP] Scheduled backup check failed:', err.message);
  }
}

function startAutoBackupScheduler() {
  if (schedulerTimer) return;
  // Initial check 15 seconds after startup, then every hour
  setTimeout(runScheduledBackupCheck, 15000);
  schedulerTimer = setInterval(runScheduledBackupCheck, CHECK_INTERVAL_MS);
  if (schedulerTimer.unref) schedulerTimer.unref();
}

module.exports = {
  createDatabaseBackup,
  listBackups,
  getBackupFilePath,
  deleteBackup,
  getBackupSettings,
  startAutoBackupScheduler
};
