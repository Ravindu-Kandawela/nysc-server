'use strict';
const db = require('../db');

const TZ = 'Asia/Colombo';

const DEFAULT_SETTINGS = {
  fp_interpretation: 'first_last',      // 'first_last' | 'device_punch' | 'in_only'
  fp_late_grace_minutes: 15,
  fp_min_gap_minutes: 30,
  fp_auto_absent: false,
  fp_absent_cutoff_time: '11:30',
  fp_max_backfill_days: 60,
  fp_raw_retention_days: 365
};

function formatColombo(dateObj) {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  });
  const p = {};
  fmt.formatToParts(dateObj).forEach(x => { p[x.type] = x.value; });
  const hour = p.hour === '24' ? '00' : p.hour;
  const date = `${p.year}-${p.month}-${p.day}`;
  const time = `${hour}:${p.minute}:${p.second}`;
  return { date, time, localDatetime: `${date} ${time}` };
}

function nowColombo() {
  return formatColombo(new Date());
}

/**
 * Parse an incoming timestamp into Asia/Colombo local date/time parts.
 * Returns { valid: true, date, time, localDatetime, ms } or { valid: false, reason }.
 */
function parseToColombo(rawTimestamp, { maxBackfillDays = 60, nowMs = Date.now() } = {}) {
  if (!rawTimestamp || typeof rawTimestamp !== 'string') {
    return { valid: false, reason: 'Missing scan_time' };
  }
  const trimmed = rawTimestamp.trim();
  // Require basic date structure YYYY-MM-DD
  if (!/^\d{4}-\d{2}-\d{2}/.test(trimmed)) {
    return { valid: false, reason: 'Invalid scan_time format' };
  }

  let normalized = trimmed.includes(' ') && !trimmed.includes('T')
    ? trimmed.replace(' ', 'T')
    : trimmed;

  // If no timezone offset or Z is present, interpret as Asia/Colombo (+05:30)
  if (!/(Z|[+-]\d{2}:?\d{2})$/i.test(normalized)) {
    normalized += '+05:30';
  }

  const parsed = new Date(normalized);
  const ms = parsed.getTime();
  if (Number.isNaN(ms)) {
    return { valid: false, reason: 'Unparseable scan_time' };
  }

  // Verify calendar rollover didn't happen (e.g. 2026-02-31)
  const inputYmd = trimmed.slice(0, 10);
  const colombo = formatColombo(parsed);

  // Reject future scans (> 5 minutes ahead of server clock)
  if (ms > nowMs + 5 * 60 * 1000) {
    return { valid: false, reason: 'scan_time is in the future' };
  }

  // Reject overly old backfill scans if configured
  if (maxBackfillDays > 0 && ms < nowMs - maxBackfillDays * 86400000) {
    return { valid: false, reason: `scan_time is older than ${maxBackfillDays} days` };
  }

  // If naive local timestamp rolled date due to impossible calendar day (like Feb 30), reject
  if (!/(Z|[+-]\d{2}:?\d{2})$/i.test(trimmed) && colombo.date !== inputYmd) {
    return { valid: false, reason: 'Invalid calendar date in scan_time' };
  }

  return {
    valid: true,
    date: colombo.date,
    time: colombo.time,
    localDatetime: colombo.localDatetime,
    ms
  };
}

function toMinutes(timeStr) {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(timeStr || ''));
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

function isoWeekday(ymd) {
  const [y, m, d] = ymd.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return dow === 0 ? 7 : dow; // 1=Mon..7=Sun
}

async function getFingerprintSettings(conn = db) {
  const [rows] = await conn.query("SELECT k, v FROM settings WHERE k LIKE 'fp_%'");
  const map = {};
  rows.forEach(r => { map[r.k] = r.v; });
  return {
    fp_interpretation: ['first_last', 'device_punch', 'in_only'].includes(map.fp_interpretation)
      ? map.fp_interpretation
      : DEFAULT_SETTINGS.fp_interpretation,
    fp_late_grace_minutes: map.fp_late_grace_minutes !== undefined
      ? Math.max(0, Number(map.fp_late_grace_minutes) || 0)
      : DEFAULT_SETTINGS.fp_late_grace_minutes,
    fp_min_gap_minutes: map.fp_min_gap_minutes !== undefined
      ? Math.max(0, Number(map.fp_min_gap_minutes) || 0)
      : DEFAULT_SETTINGS.fp_min_gap_minutes,
    fp_auto_absent: map.fp_auto_absent === 'true',
    fp_absent_cutoff_time: /^\d{2}:\d{2}$/.test(map.fp_absent_cutoff_time || '')
      ? map.fp_absent_cutoff_time
      : DEFAULT_SETTINGS.fp_absent_cutoff_time,
    fp_max_backfill_days: map.fp_max_backfill_days !== undefined
      ? Math.max(0, Number(map.fp_max_backfill_days) || 0)
      : DEFAULT_SETTINGS.fp_max_backfill_days,
    fp_raw_retention_days: map.fp_raw_retention_days !== undefined
      ? Math.max(30, Number(map.fp_raw_retention_days) || 365)
      : DEFAULT_SETTINGS.fp_raw_retention_days
  };
}

/**
 * Pure interpretation of a student's sorted scans for a single day.
 * scans: [{ scan_at: 'YYYY-MM-DD HH:mm:ss', punch_type: 'check_in'|'check_out'|'unknown' }]
 */
function interpretDayScans(scans, { interpretation = 'first_last', minGapMinutes = 30, scheduleStartTime = null, lateGraceMinutes = 15 } = {}) {
  if (!scans || scans.length === 0) return null;

  const sorted = [...scans].sort((a, b) => String(a.scan_at).localeCompare(String(b.scan_at)));
  let checkInAt = null;
  let checkOutAt = null;

  if (interpretation === 'in_only') {
    checkInAt = sorted[0].scan_at;
  } else if (interpretation === 'device_punch') {
    const ins = sorted.filter(s => s.punch_type === 'check_in');
    const outs = sorted.filter(s => s.punch_type === 'check_out');
    checkInAt = ins.length > 0 ? ins[0].scan_at : sorted[0].scan_at;
    if (outs.length > 0) {
      const candidateOut = outs[outs.length - 1].scan_at;
      if (candidateOut > checkInAt) {
        checkOutAt = candidateOut;
      }
    } else if (sorted.length > 1) {
      const firstMin = toMinutes(String(checkInAt).slice(11, 16));
      const lastScan = sorted[sorted.length - 1].scan_at;
      const lastMin = toMinutes(String(lastScan).slice(11, 16));
      if (firstMin !== null && lastMin !== null && (lastMin - firstMin) >= minGapMinutes) {
        checkOutAt = lastScan;
      }
    }
  } else {
    // Default: first_last
    checkInAt = sorted[0].scan_at;
    if (sorted.length > 1) {
      const firstMin = toMinutes(String(checkInAt).slice(11, 16));
      const lastScan = sorted[sorted.length - 1].scan_at;
      const lastMin = toMinutes(String(lastScan).slice(11, 16));
      if (firstMin !== null && lastMin !== null && (lastMin - firstMin) >= minGapMinutes) {
        checkOutAt = lastScan;
      }
    }
  }

  let status = 'P';
  if (scheduleStartTime && checkInAt) {
    const schedMin = toMinutes(scheduleStartTime);
    const inMin = toMinutes(String(checkInAt).slice(11, 16));
    if (schedMin !== null && inMin !== null && inMin > schedMin + lateGraceMinutes) {
      status = 'L';
    }
  }

  return { checkInAt, checkOutAt, status };
}

async function writeAttendanceAudit(conn, entry) {
  await conn.query(`
    INSERT INTO attendance_audit_log (
      attendance_id, student_id, batch_id, adate,
      old_status, new_status, old_source, new_source,
      old_check_in_at, new_check_in_at, old_check_out_at, new_check_out_at,
      change_type, changed_by_user_id, reason
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `, [
    entry.attendance_id || null,
    entry.student_id,
    entry.batch_id,
    entry.adate,
    entry.old_status || null,
    entry.new_status,
    entry.old_source || null,
    entry.new_source,
    entry.old_check_in_at || null,
    entry.new_check_in_at || null,
    entry.old_check_out_at || null,
    entry.new_check_out_at || null,
    entry.change_type,
    entry.changed_by_user_id || null,
    entry.reason || null
  ]);
}

/**
 * Recomputes a student's daily attendance from all matched/reassigned fingerprint scans on adate.
 * Strictly preserves manual attendance & manual_override = 1.
 */
async function recomputeStudentDay(conn, { batchId, studentId, adate, settings, changedByUserId = null, changeType = 'fingerprint_update', reason = null }) {
  const [scans] = await conn.query(`
    SELECT scan_at, punch_type
    FROM fingerprint_logs
    WHERE student_id = ? AND scan_date = ? AND match_status IN ('matched', 'reassigned')
    ORDER BY scan_at ASC
  `, [studentId, adate]);

  if (scans.length === 0) return null;

  const weekday = isoWeekday(adate);
  const [patRows] = await conn.query(
    'SELECT start_time FROM batch_week_pattern WHERE batch_id = ? AND weekday = ?',
    [batchId, weekday]
  );
  const scheduleStartTime = patRows[0]?.start_time || null;

  const interpreted = interpretDayScans(scans, {
    interpretation: settings.fp_interpretation,
    minGapMinutes: settings.fp_min_gap_minutes,
    scheduleStartTime,
    lateGraceMinutes: settings.fp_late_grace_minutes
  });
  if (!interpreted) return null;

  const [existingRows] = await conn.query(
    'SELECT * FROM attendance WHERE student_id = ? AND adate = ? LIMIT 1',
    [studentId, adate]
  );

  if (existingRows.length === 0) {
    const [ins] = await conn.query(`
      INSERT INTO attendance (batch_id, student_id, adate, status, note, source, check_in_at, check_out_at, manual_override, updated_by_user_id)
      VALUES (?, ?, ?, ?, NULL, 'fingerprint', ?, ?, 0, ?)
    `, [batchId, studentId, adate, interpreted.status, interpreted.checkInAt, interpreted.checkOutAt, changedByUserId]);

    await writeAttendanceAudit(conn, {
      attendance_id: ins.insertId,
      student_id: studentId,
      batch_id: batchId,
      adate,
      old_status: null,
      new_status: interpreted.status,
      old_source: null,
      new_source: 'fingerprint',
      old_check_in_at: null,
      new_check_in_at: interpreted.checkInAt,
      old_check_out_at: null,
      new_check_out_at: interpreted.checkOutAt,
      change_type: changeType === 'unmatched_assign' ? 'unmatched_assign' : 'fingerprint_create',
      changed_by_user_id: changedByUserId,
      reason: reason || 'Synced from ZKTeco fingerprint machine'
    });
    return { action: 'created', status: interpreted.status };
  }

  const existing = existingRows[0];
  const isManualProtected = existing.source === 'manual' || Number(existing.manual_override) === 1;

  if (isManualProtected) {
    // Preserve manual status & note; only enrich check-in/check-out timestamps if changed
    const nextIn = interpreted.checkInAt || existing.check_in_at;
    const nextOut = interpreted.checkOutAt || existing.check_out_at;
    if (String(nextIn || '') !== String(existing.check_in_at || '') || String(nextOut || '') !== String(existing.check_out_at || '')) {
      await conn.query(
        'UPDATE attendance SET check_in_at = ?, check_out_at = ? WHERE id = ?',
        [nextIn, nextOut, existing.id]
      );
    }
    return { action: 'preserved_manual', status: existing.status };
  }

  // Existing automatic fingerprint row: update status & timestamps if changed
  const changed =
    existing.status !== interpreted.status ||
    String(existing.check_in_at || '') !== String(interpreted.checkInAt || '') ||
    String(existing.check_out_at || '') !== String(interpreted.checkOutAt || '');

  if (changed) {
    await conn.query(
      'UPDATE attendance SET status = ?, check_in_at = ?, check_out_at = ?, updated_by_user_id = ? WHERE id = ?',
      [interpreted.status, interpreted.checkInAt, interpreted.checkOutAt, changedByUserId, existing.id]
    );
    await writeAttendanceAudit(conn, {
      attendance_id: existing.id,
      student_id: studentId,
      batch_id: batchId,
      adate,
      old_status: existing.status,
      new_status: interpreted.status,
      old_source: existing.source,
      new_source: 'fingerprint',
      old_check_in_at: existing.check_in_at,
      new_check_in_at: interpreted.checkInAt,
      old_check_out_at: existing.check_out_at,
      new_check_out_at: interpreted.checkOutAt,
      change_type: changeType === 'unmatched_assign' ? 'unmatched_assign' : 'fingerprint_update',
      changed_by_user_id: changedByUserId,
      reason: reason || 'Updated from fingerprint scan'
    });
    return { action: 'updated', status: interpreted.status };
  }

  return { action: 'unchanged', status: existing.status };
}

/**
 * Processes a batch of normalized fingerprint records from a device.
 * Supports Idempotency-Key and per-scan deduplication.
 */
async function processBatchSync(device, records, { idempotencyKey = null, requestIp = null, agentVersion = null } = {}) {
  if (idempotencyKey) {
    const [prevSync] = await db.query(
      'SELECT id, response_json FROM fingerprint_sync_logs WHERE device_id = ? AND idempotency_key = ? LIMIT 1',
      [device.id, idempotencyKey]
    );
    if (prevSync.length > 0 && prevSync[0].response_json) {
      const cached = typeof prevSync[0].response_json === 'string'
        ? JSON.parse(prevSync[0].response_json)
        : prevSync[0].response_json;
      return { ...cached, idempotent_replay: true };
    }
  }

  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();

    const settings = await getFingerprintSettings(connection);

    const [syncIns] = await connection.query(`
      INSERT INTO fingerprint_sync_logs (device_id, idempotency_key, received_count, request_ip, agent_version, status)
      VALUES (?, ?, ?, ?, ?, 'success')
    `, [device.id, idempotencyKey || null, records.length, requestIp, agentVersion]);
    const syncLogId = syncIns.insertId;

    // Load student mappings for this device
    const [mappings] = await connection.query(`
      SELECT sfm.device_user_id, s.id AS student_id, s.batch_id, s.status AS student_status, b.start_date AS batch_start_date
      FROM student_fingerprint_mappings sfm
      JOIN students s ON sfm.student_id = s.id
      JOIN batches b ON s.batch_id = b.id
      WHERE sfm.device_id = ?
    `, [device.id]);
    const mapByUserId = {};
    mappings.forEach(m => { mapByUserId[String(m.device_user_id)] = m; });

    // Preload holidays & batch patterns for date checks
    const [holRows] = await connection.query('SELECT hdate FROM holidays WHERE is_off = 1');
    const holidaySet = new Set(holRows.map(h => h.hdate));

    const [patternRows] = await connection.query('SELECT batch_id, weekday, hours FROM batch_week_pattern');
    const patternMap = {};
    patternRows.forEach(p => {
      patternMap[`${p.batch_id}:${p.weekday}`] = Number(p.hours) || 0;
    });

    const [offLogRows] = await connection.query(
      "SELECT batch_id, ldate FROM day_log WHERE status IN ('teacher_absent', 'institute_closed')"
    );
    const offLogSet = new Set(offLogRows.map(d => `${d.batch_id}:${d.ldate}`));

    let inserted = 0;
    let duplicates = 0;
    let unmatched = 0;
    let rejected = 0;
    let ignored = 0;
    const dirtyDays = new Map(); // `${batch_id}:${student_id}:${date}` -> { batchId, studentId, adate }
    const results = [];

    for (const rec of records) {
      const fpId = String(rec.fingerprint_id || '').trim();
      const punchType = ['check_in', 'check_out', 'unknown'].includes(rec.punch_type) ? rec.punch_type : 'unknown';
      const rawState = rec.raw_state !== undefined && rec.raw_state !== null ? String(rec.raw_state).slice(0, 32) : null;
      const verifyType = rec.verify_type !== undefined && rec.verify_type !== null ? String(rec.verify_type).slice(0, 32) : null;

      if (!fpId || fpId.length > 32) {
        rejected++;
        results.push({ fingerprint_id: fpId, status: 'rejected', reason: 'Invalid fingerprint_id' });
        continue;
      }

      const ts = parseToColombo(rec.scan_time, { maxBackfillDays: settings.fp_max_backfill_days });
      if (!ts.valid) {
        rejected++;
        results.push({ fingerprint_id: fpId, scan_time: rec.scan_time, status: 'rejected', reason: ts.reason });
        continue;
      }

      const mapping = mapByUserId[fpId];
      let matchStatus = 'unmatched';
      let studentId = null;
      let batchId = null;
      let rejectReason = null;

      if (!mapping) {
        matchStatus = 'unmatched';
      } else if (mapping.student_status !== 'active') {
        matchStatus = 'rejected';
        studentId = mapping.student_id;
        batchId = mapping.batch_id;
        rejectReason = 'Student is not active';
      } else if (ts.date < mapping.batch_start_date) {
        matchStatus = 'rejected';
        studentId = mapping.student_id;
        batchId = mapping.batch_id;
        rejectReason = 'Scan date is before batch start date';
      } else if (
        holidaySet.has(ts.date) ||
        offLogSet.has(`${mapping.batch_id}:${ts.date}`) ||
        (patternMap[`${mapping.batch_id}:${isoWeekday(ts.date)}`] ?? 0) <= 0
      ) {
        matchStatus = 'ignored';
        studentId = mapping.student_id;
        batchId = mapping.batch_id;
        rejectReason = 'Non-class day or holiday';
      } else {
        matchStatus = 'matched';
        studentId = mapping.student_id;
        batchId = mapping.batch_id;
      }

      const [insRes] = await connection.query(`
        INSERT IGNORE INTO fingerprint_logs (
          device_id, device_user_id, scan_at, scan_date, punch_type,
          raw_state, verify_type, student_id, batch_id, match_status, reject_reason, sync_log_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `, [
        device.id, fpId, ts.localDatetime, ts.date, punchType,
        rawState, verifyType, studentId, batchId, matchStatus, rejectReason, syncLogId
      ]);

      if (insRes.affectedRows === 0) {
        duplicates++;
        results.push({ fingerprint_id: fpId, scan_at: ts.localDatetime, status: 'duplicate' });
        continue;
      }

      inserted++;
      if (matchStatus === 'unmatched') {
        unmatched++;
      } else if (matchStatus === 'rejected') {
        rejected++;
      } else if (matchStatus === 'ignored') {
        ignored++;
      } else if (matchStatus === 'matched') {
        dirtyDays.set(`${batchId}:${studentId}:${ts.date}`, { batchId, studentId, adate: ts.date });
      }

      results.push({
        fingerprint_id: fpId,
        scan_at: ts.localDatetime,
        status: matchStatus,
        student_id: studentId,
        reason: rejectReason || undefined
      });
    }

    for (const item of dirtyDays.values()) {
      await recomputeStudentDay(connection, {
        ...item,
        settings,
        changedByUserId: null,
        changeType: 'fingerprint_update'
      });
    }

    const syncStatus = rejected > 0 && inserted === 0 ? 'failed' : (rejected > 0 || unmatched > 0 ? 'partial' : 'success');
    const summary = {
      sync_log_id: syncLogId,
      device_id: device.device_code,
      idempotent_replay: false,
      received: records.length,
      inserted,
      duplicates,
      unmatched,
      rejected,
      ignored,
      status: syncStatus,
      results
    };

    await connection.query(`
      UPDATE fingerprint_sync_logs
      SET inserted_count = ?, duplicate_count = ?, unmatched_count = ?, rejected_count = ?,
          status = ?, response_json = ?, finished_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `, [inserted, duplicates, unmatched, rejected, syncStatus, JSON.stringify(summary), syncLogId]);

    await connection.query(`
      UPDATE fingerprint_devices
      SET last_seen_at = CURRENT_TIMESTAMP,
          last_sync_at = CURRENT_TIMESTAMP,
          last_sync_status = ?,
          last_error = NULL,
          total_records_received = total_records_received + ?,
          agent_version = COALESCE(?, agent_version)
      WHERE id = ?
    `, [syncStatus, records.length, agentVersion, device.id]);

    await connection.commit();
    return summary;
  } catch (err) {
    await connection.rollback();
    throw err;
  } finally {
    connection.release();
  }
}

/**
 * Reassigns all unmatched logs for (deviceId, deviceUserId) to studentId,
 * saves the mapping, and recomputes affected daily attendance rows.
 */
async function assignUnmatchedToStudent({ deviceId, deviceUserId, studentId, adminUserId }) {
  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();

    const [stRows] = await connection.query(
      'SELECT id, batch_id, status FROM students WHERE id = ? LIMIT 1',
      [studentId]
    );
    if (stRows.length === 0) {
      const e = new Error('Student not found');
      e.statusCode = 404;
      throw e;
    }
    const student = stRows[0];

    const [dupUser] = await connection.query(
      'SELECT student_id FROM student_fingerprint_mappings WHERE device_id = ? AND device_user_id = ? AND student_id <> ?',
      [deviceId, deviceUserId, studentId]
    );
    if (dupUser.length > 0) {
      const e = new Error(`Fingerprint ID ${deviceUserId} is already assigned to another student on this device`);
      e.statusCode = 409;
      throw e;
    }

    await connection.query(`
      INSERT INTO student_fingerprint_mappings (device_id, student_id, device_user_id, created_by_user_id)
      VALUES (?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE device_user_id = VALUES(device_user_id), created_by_user_id = VALUES(created_by_user_id)
    `, [deviceId, studentId, deviceUserId, adminUserId]);

    const [unmatchedLogs] = await connection.query(`
      SELECT id, scan_date
      FROM fingerprint_logs
      WHERE device_id = ? AND device_user_id = ? AND match_status = 'unmatched'
    `, [deviceId, deviceUserId]);

    if (unmatchedLogs.length > 0) {
      await connection.query(`
        UPDATE fingerprint_logs
        SET student_id = ?, batch_id = ?, match_status = 'reassigned', reject_reason = NULL
        WHERE device_id = ? AND device_user_id = ? AND match_status = 'unmatched'
      `, [studentId, student.batch_id, deviceId, deviceUserId]);

      const settings = await getFingerprintSettings(connection);
      const uniqueDates = [...new Set(unmatchedLogs.map(l => l.scan_date))];
      for (const adate of uniqueDates) {
        await recomputeStudentDay(connection, {
          batchId: student.batch_id,
          studentId,
          adate,
          settings,
          changedByUserId: adminUserId,
          changeType: 'unmatched_assign',
          reason: `Reassigned unmatched device user ${deviceUserId}`
        });
      }
    }

    await connection.commit();
    return { reassigned_logs: unmatchedLogs.length };
  } catch (err) {
    await connection.rollback();
    throw err;
  } finally {
    connection.release();
  }
}

/**
 * Optional auto-absent marking after cutoff time on scheduled class days,
 * ONLY when fp_auto_absent is true and at least one device synced successfully on adate.
 */
async function runAutoAbsentForBatchDate(batchId, adate) {
  const settings = await getFingerprintSettings();
  if (!settings.fp_auto_absent) return { ran: false, reason: 'auto_absent_disabled', marked: 0 };

  const now = nowColombo();
  if (adate > now.date) return { ran: false, reason: 'future_date', marked: 0 };
  if (adate === now.date && now.time.slice(0, 5) < settings.fp_absent_cutoff_time) {
    return { ran: false, reason: 'before_cutoff', marked: 0 };
  }

  const [holRows] = await db.query('SELECT id FROM holidays WHERE hdate = ? AND is_off = 1 LIMIT 1', [adate]);
  if (holRows.length > 0) return { ran: false, reason: 'holiday', marked: 0 };

  const [offRows] = await db.query(
    "SELECT id FROM day_log WHERE batch_id = ? AND ldate = ? AND status IN ('teacher_absent', 'institute_closed') LIMIT 1",
    [batchId, adate]
  );
  if (offRows.length > 0) return { ran: false, reason: 'off_day', marked: 0 };

  const [patRows] = await db.query(
    'SELECT hours FROM batch_week_pattern WHERE batch_id = ? AND weekday = ?',
    [batchId, isoWeekday(adate)]
  );
  if (!patRows[0] || Number(patRows[0].hours) <= 0) {
    return { ran: false, reason: 'non_class_day', marked: 0 };
  }

  // Only run if at least one active device synced successfully on/after cutoff for that day
  const [syncRows] = await db.query(
    "SELECT id FROM fingerprint_sync_logs WHERE status IN ('success', 'partial') AND DATE(finished_at) >= ? LIMIT 1",
    [adate]
  );
  if (syncRows.length === 0) {
    return { ran: false, reason: 'no_device_sync_for_date', marked: 0 };
  }

  const [missingStudents] = await db.query(`
    SELECT DISTINCT s.id AS student_id
    FROM students s
    JOIN student_fingerprint_mappings sfm ON sfm.student_id = s.id
    JOIN fingerprint_devices fd ON fd.id = sfm.device_id AND fd.is_active = 1
    LEFT JOIN attendance a ON a.student_id = s.id AND a.adate = ?
    WHERE s.batch_id = ? AND s.status = 'active' AND a.id IS NULL
  `, [adate, batchId]);

  let marked = 0;
  for (const st of missingStudents) {
    const [ins] = await db.query(`
      INSERT IGNORE INTO attendance (batch_id, student_id, adate, status, note, source, manual_override)
      VALUES (?, ?, ?, 'A', 'Auto-marked absent (no fingerprint scan)', 'fingerprint', 0)
    `, [batchId, st.student_id, adate]);
    if (ins.affectedRows > 0) {
      marked++;
      await writeAttendanceAudit(db, {
        attendance_id: ins.insertId,
        student_id: st.student_id,
        batch_id: batchId,
        adate,
        old_status: null,
        new_status: 'A',
        old_source: null,
        new_source: 'fingerprint',
        change_type: 'auto_absent',
        reason: `Auto-absent after ${settings.fp_absent_cutoff_time}`
      });
    }
  }

  return { ran: true, marked };
}

module.exports = {
  TZ,
  DEFAULT_SETTINGS,
  nowColombo,
  parseToColombo,
  interpretDayScans,
  getFingerprintSettings,
  writeAttendanceAudit,
  recomputeStudentDay,
  processBatchSync,
  assignUnmatchedToStudent,
  runAutoAbsentForBatchDate
};
