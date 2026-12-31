'use strict';
const express = require('express');
const { z } = require('zod');
const db = require('../db');
const { requireAuth, requireAdmin } = require('../middleware/auth');
const { requireDeviceAuth, generateApiKey } = require('../middleware/deviceAuth');
const { createRateLimiter } = require('../middleware/rateLimit');
const fpService = require('../services/fingerprintAttendanceService');

const router = express.Router();

const MAX_BODY = process.env.FINGERPRINT_MAX_BODY || '1mb';
const MAX_RECORDS = Math.max(1, Number(process.env.FINGERPRINT_MAX_RECORDS) || 1000);
const RATE_MAX = Math.max(1, Number(process.env.FINGERPRINT_RATE_LIMIT_MAX) || 120);

const deviceJsonParser = express.json({ limit: MAX_BODY });
const adminJsonParser = express.json({ limit: '2mb' });

const deviceSyncLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: RATE_MAX,
  keyGenerator: (req) => String(req.headers['x-device-id'] || req.ip || 'device'),
  message: 'Fingerprint sync rate limit exceeded'
});

const syncRecordSchema = z.object({
  fingerprint_id: z.union([z.string(), z.number()]).transform(v => String(v).trim()),
  scan_time: z.string().min(10).max(64),
  punch_type: z.enum(['check_in', 'check_out', 'unknown']).optional().default('unknown'),
  raw_state: z.union([z.string(), z.number()]).optional().nullable(),
  verify_type: z.union([z.string(), z.number()]).optional().nullable()
});

const syncBatchSchema = z.object({
  device_id: z.string().min(1).max(40).optional(),
  agent_version: z.string().max(40).optional(),
  records: z.array(syncRecordSchema).max(MAX_RECORDS, `Maximum ${MAX_RECORDS} records per batch`)
});

// =====================================================================
// DEVICE-FACING ENDPOINTS (Device API Key + HTTPS in production)
// =====================================================================

// POST /api/fingerprint/attendance/sync
router.post('/attendance/sync', deviceJsonParser, deviceSyncLimiter, requireDeviceAuth, async (req, res) => {
  try {
    const parsed = syncBatchSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Invalid sync payload',
        details: parsed.error.issues.map(i => `${i.path.join('.')}: ${i.message}`)
      });
    }

    if (parsed.data.device_id && parsed.data.device_id !== req.device.device_code) {
      return res.status(400).json({ error: 'Body device_id does not match X-Device-Id header' });
    }

    const idempotencyKey = req.headers['idempotency-key']
      ? String(req.headers['idempotency-key']).trim().slice(0, 120)
      : null;

    const result = await fpService.processBatchSync(req.device, parsed.data.records, {
      idempotencyKey,
      requestIp: req.ip || null,
      agentVersion: parsed.data.agent_version || null
    });

    res.status(200).json(result);
  } catch (err) {
    console.error('Fingerprint sync error:', err);
    try {
      await db.query(
        "UPDATE fingerprint_devices SET last_seen_at = CURRENT_TIMESTAMP, last_sync_status = 'failed', last_error = ? WHERE id = ?",
        [String(err.message || 'Sync error').slice(0, 500), req.device.id]
      );
    } catch (_) { /* ignore secondary failure */ }
    res.status(500).json({ error: 'Failed to process fingerprint sync batch' });
  }
});

// POST /api/fingerprint/agent/heartbeat
router.post('/agent/heartbeat', deviceJsonParser, deviceSyncLimiter, requireDeviceAuth, async (req, res) => {
  try {
    const {
      device_status = 'online',
      firmware = null,
      serial_no = null,
      model = null,
      agent_version = null,
      error_message = null
    } = req.body || {};

    await db.query(`
      UPDATE fingerprint_devices
      SET last_seen_at = CURRENT_TIMESTAMP,
          device_reported_status = ?,
          firmware = COALESCE(?, firmware),
          serial_no = COALESCE(?, serial_no),
          model = COALESCE(?, model),
          agent_version = COALESCE(?, agent_version),
          last_error = ?
      WHERE id = ?
    `, [
      String(device_status).slice(0, 40),
      firmware ? String(firmware).slice(0, 80) : null,
      serial_no ? String(serial_no).slice(0, 80) : null,
      model ? String(model).slice(0, 80) : null,
      agent_version ? String(agent_version).slice(0, 40) : null,
      error_message ? String(error_message).slice(0, 500) : null,
      req.device.id
    ]);

    res.json({ ok: true, server_time: fpService.nowColombo().localDatetime });
  } catch (err) {
    console.error('Agent heartbeat error:', err);
    res.status(500).json({ error: 'Failed to record agent heartbeat' });
  }
});

// GET /api/fingerprint/agent/commands
router.get('/agent/commands', deviceSyncLimiter, requireDeviceAuth, async (req, res) => {
  try {
    // Expire stale commands older than 15 minutes
    await db.query(
      "UPDATE fingerprint_sync_commands SET status = 'expired' WHERE device_id = ? AND status = 'pending' AND created_at < DATE_SUB(NOW(), INTERVAL 15 MINUTE)",
      [req.device.id]
    );
    const [rows] = await db.query(
      "SELECT id, command, created_at FROM fingerprint_sync_commands WHERE device_id = ? AND status = 'pending' ORDER BY id ASC LIMIT 5",
      [req.device.id]
    );
    if (rows.length > 0) {
      const ids = rows.map(r => r.id);
      await db.query(
        `UPDATE fingerprint_sync_commands SET status = 'in_progress' WHERE id IN (${ids.map(() => '?').join(',')})`,
        ids
      );
    }
    res.json({ commands: rows });
  } catch (err) {
    console.error('Agent commands fetch error:', err);
    res.status(500).json({ error: 'Failed to fetch commands' });
  }
});

// POST /api/fingerprint/agent/commands/:id/ack
router.post('/agent/commands/:id/ack', deviceJsonParser, deviceSyncLimiter, requireDeviceAuth, async (req, res) => {
  try {
    const cmdId = Number(req.params.id);
    const { status = 'done', result = null } = req.body || {};
    const finalStatus = status === 'failed' ? 'failed' : 'done';
    await db.query(
      'UPDATE fingerprint_sync_commands SET status = ?, result_json = ? WHERE id = ? AND device_id = ?',
      [finalStatus, result ? JSON.stringify(result) : null, cmdId, req.device.id]
    );
    res.json({ ok: true });
  } catch (err) {
    console.error('Agent command ack error:', err);
    res.status(500).json({ error: 'Failed to acknowledge command' });
  }
});

// =====================================================================
// ADMIN / DASHBOARD ENDPOINTS (JWT + requireAdmin on writes)
// =====================================================================

// GET /api/fingerprint/dashboard?date=YYYY-MM-DD&batchId=
router.get('/dashboard', requireAuth, async (req, res) => {
  try {
    const now = fpService.nowColombo();
    const date = /^\d{4}-\d{2}-\d{2}$/.test(req.query.date || '') ? req.query.date : now.date;
    const batchId = req.query.batchId ? Number(req.query.batchId) : null;

    if (batchId) {
      await fpService.runAutoAbsentForBatchDate(batchId, date);
    }

    const batchFilter = batchId ? 'AND s.batch_id = ?' : '';
    const stParams = batchId ? [date, batchId] : [date];

    const [rows] = await db.query(`
      SELECT s.id, a.status, a.source
      FROM students s
      LEFT JOIN attendance a ON a.student_id = s.id AND a.adate = ?
      WHERE s.status = 'active' ${batchFilter}
    `, stParams);

    const total = rows.length;
    let present = 0;
    let absent = 0;
    let late = 0;
    let excused = 0;
    let unmarked = 0;
    let fingerprintCount = 0;
    let manualCount = 0;

    for (const r of rows) {
      if (!r.status) {
        unmarked++;
        continue;
      }
      if (r.status === 'P') present++;
      else if (r.status === 'A') absent++;
      else if (r.status === 'L') late++;
      else if (r.status === 'E') excused++;

      if (r.source === 'fingerprint') fingerprintCount++;
      else manualCount++;
    }

    const attended = present + late;
    const attendancePct = total > 0 ? Math.round((attended / total) * 100) : 0;

    const [devices] = await db.query(`
      SELECT id, device_code, name, location, ip_address, port, model, firmware,
             is_active, last_seen_at, last_sync_at, last_sync_status, last_error,
             total_records_received, agent_version, device_reported_status
      FROM fingerprint_devices
      ORDER BY id ASC
    `);

    const [unmatchedRows] = await db.query(
      "SELECT COUNT(DISTINCT device_id, device_user_id) AS cnt FROM fingerprint_logs WHERE match_status = 'unmatched'"
    );

    const [lastSyncRows] = await db.query(
      "SELECT finished_at, status, inserted_count, received_count FROM fingerprint_sync_logs WHERE status IN ('success','partial') ORDER BY finished_at DESC LIMIT 1"
    );

    res.json({
      date,
      timezone: fpService.TZ,
      summary: {
        total_students: total,
        present_students: present,
        absent_students: absent,
        late_students: late,
        excused_students: excused,
        unmarked_students: unmarked,
        attendance_percentage: attendancePct,
        fingerprint_marked: fingerprintCount,
        manual_marked: manualCount
      },
      unmatched_users_count: Number(unmatchedRows[0]?.cnt || 0),
      last_successful_sync: lastSyncRows[0] || null,
      devices
    });
  } catch (err) {
    console.error('Fingerprint dashboard error:', err);
    res.status(500).json({ error: 'Failed to load fingerprint dashboard' });
  }
});

// GET /api/fingerprint/devices
router.get('/devices', requireAuth, async (req, res) => {
  try {
    const [devices] = await db.query(`
      SELECT id, device_code, name, location, ip_address, port, model, firmware, serial_no,
             api_key_prefix, is_active, last_seen_at, last_sync_at, last_sync_status, last_error,
             total_records_received, agent_version, device_reported_status, created_at, updated_at
      FROM fingerprint_devices
      ORDER BY id ASC
    `);
    const [pendingCmds] = await db.query(
      "SELECT id, device_id, command, status, created_at FROM fingerprint_sync_commands WHERE status IN ('pending','in_progress')"
    );
    const cmdMap = {};
    pendingCmds.forEach(c => {
      if (!cmdMap[c.device_id]) cmdMap[c.device_id] = [];
      cmdMap[c.device_id].push(c);
    });
    res.json(devices.map(d => ({ ...d, pending_commands: cmdMap[d.id] || [] })));
  } catch (err) {
    console.error('Fingerprint devices list error:', err);
    res.status(500).json({ error: 'Failed to load devices' });
  }
});

const deviceCreateSchema = z.object({
  device_code: z.string().min(2).max(40).regex(/^[A-Za-z0-9_-]+$/, 'Device code may only contain letters, numbers, - and _'),
  name: z.string().min(1).max(120),
  location: z.string().max(150).optional().nullable(),
  ip_address: z.string().max(45).optional().nullable(),
  port: z.coerce.number().int().min(1).max(65535).optional().default(4370),
  model: z.string().max(80).optional().nullable()
});

// POST /api/fingerprint/devices
router.post('/devices', adminJsonParser, requireAuth, requireAdmin, async (req, res) => {
  try {
    const parsed = deviceCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid device payload' });
    }
    const { device_code, name, location, ip_address, port, model } = parsed.data;
    const { rawKey, keyHash, keyPrefix } = generateApiKey();

    const [ins] = await db.query(`
      INSERT INTO fingerprint_devices (device_code, name, location, ip_address, port, model, api_key_hash, api_key_prefix)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `, [device_code, name.trim(), location || null, ip_address || null, port, model || null, keyHash, keyPrefix]);

    const [rows] = await db.query(
      'SELECT id, device_code, name, location, ip_address, port, model, api_key_prefix, is_active, created_at FROM fingerprint_devices WHERE id = ?',
      [ins.insertId]
    );

    res.status(201).json({
      device: rows[0],
      api_key: rawKey,
      message: 'Device registered. Copy the API key now — it will not be shown again.'
    });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ error: 'A device with that device_code already exists' });
    }
    console.error('Fingerprint device create error:', err);
    res.status(500).json({ error: 'Failed to register device' });
  }
});

// PUT /api/fingerprint/devices/:id
router.put('/devices/:id', adminJsonParser, requireAuth, requireAdmin, async (req, res) => {
  try {
    const deviceId = Number(req.params.id);
    const { name, location, ip_address, port, model, is_active } = req.body || {};
    await db.query(`
      UPDATE fingerprint_devices
      SET name = COALESCE(?, name),
          location = ?,
          ip_address = ?,
          port = COALESCE(?, port),
          model = ?,
          is_active = COALESCE(?, is_active)
      WHERE id = ?
    `, [
      name ? String(name).trim() : null,
      location !== undefined ? (location || null) : null,
      ip_address !== undefined ? (ip_address || null) : null,
      port !== undefined ? Number(port) : null,
      model !== undefined ? (model || null) : null,
      is_active !== undefined ? (is_active ? 1 : 0) : null,
      deviceId
    ]);
    res.json({ ok: true });
  } catch (err) {
    console.error('Fingerprint device update error:', err);
    res.status(500).json({ error: 'Failed to update device' });
  }
});

// POST /api/fingerprint/devices/:id/rotate-key
router.post('/devices/:id/rotate-key', adminJsonParser, requireAuth, requireAdmin, async (req, res) => {
  try {
    const deviceId = Number(req.params.id);
    const { rawKey, keyHash, keyPrefix } = generateApiKey();
    const [upd] = await db.query(
      'UPDATE fingerprint_devices SET api_key_hash = ?, api_key_prefix = ? WHERE id = ?',
      [keyHash, keyPrefix, deviceId]
    );
    if (upd.affectedRows === 0) return res.status(404).json({ error: 'Device not found' });
    res.json({
      api_key: rawKey,
      api_key_prefix: keyPrefix,
      message: 'API key rotated. Update FINGERPRINT_API_KEY in the local sync service.'
    });
  } catch (err) {
    console.error('Rotate key error:', err);
    res.status(500).json({ error: 'Failed to rotate API key' });
  }
});

// POST /api/fingerprint/devices/:id/sync-requests
router.post('/devices/:id/sync-requests', adminJsonParser, requireAuth, requireAdmin, async (req, res) => {
  try {
    const deviceId = Number(req.params.id);
    const command = req.body?.command === 'test_connection' ? 'test_connection' : 'sync_now';
    const [dev] = await db.query('SELECT id, is_active FROM fingerprint_devices WHERE id = ?', [deviceId]);
    if (dev.length === 0) return res.status(404).json({ error: 'Device not found' });
    if (!dev[0].is_active) return res.status(400).json({ error: 'Device is disabled' });

    const [ins] = await db.query(
      'INSERT INTO fingerprint_sync_commands (device_id, command, status, requested_by_user_id) VALUES (?, ?, ?, ?)',
      [deviceId, command, 'pending', req.user.id]
    );
    res.status(202).json({
      id: ins.insertId,
      command,
      status: 'pending',
      message: 'Sync request queued. The local sync service will execute it on its next poll.'
    });
  } catch (err) {
    console.error('Sync request error:', err);
    res.status(500).json({ error: 'Failed to queue sync request' });
  }
});

// GET /api/fingerprint/sync-status
router.get('/sync-status', requireAuth, async (req, res) => {
  try {
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 30));
    const [rows] = await db.query(`
      SELECT fsl.*, fd.device_code, fd.name AS device_name
      FROM fingerprint_sync_logs fsl
      JOIN fingerprint_devices fd ON fsl.device_id = fd.id
      ORDER BY fsl.id DESC
      LIMIT ?
    `, [limit]);
    res.json(rows.map(r => {
      const { response_json, ...rest } = r;
      return rest;
    }));
  } catch (err) {
    console.error('Sync status error:', err);
    res.status(500).json({ error: 'Failed to fetch sync history' });
  }
});

// GET /api/fingerprint/logs
router.get('/logs', requireAuth, async (req, res) => {
  try {
    const {
      from,
      to,
      batchId,
      deviceId,
      status,
      q,
      page = 1,
      pageSize = 25
    } = req.query;

    const pSize = Math.min(100, Math.max(1, Number(pageSize) || 25));
    const pNum = Math.max(1, Number(page) || 1);
    const offset = (pNum - 1) * pSize;

    const where = ['1=1'];
    const params = [];

    if (from && /^\d{4}-\d{2}-\d{2}$/.test(from)) {
      where.push('fl.scan_date >= ?');
      params.push(from);
    }
    if (to && /^\d{4}-\d{2}-\d{2}$/.test(to)) {
      where.push('fl.scan_date <= ?');
      params.push(to);
    }
    if (batchId) {
      where.push('fl.batch_id = ?');
      params.push(Number(batchId));
    }
    if (deviceId) {
      where.push('fl.device_id = ?');
      params.push(Number(deviceId));
    }
    if (status) {
      where.push('fl.match_status = ?');
      params.push(status);
    }
    if (q && String(q).trim()) {
      const term = `%${String(q).trim()}%`;
      where.push('(s.full_name LIKE ? OR s.reg_no LIKE ? OR fl.device_user_id LIKE ?)');
      params.push(term, term, term);
    }

    const whereSql = where.join(' AND ');

    const [countRows] = await db.query(`
      SELECT COUNT(*) AS total
      FROM fingerprint_logs fl
      LEFT JOIN students s ON fl.student_id = s.id
      WHERE ${whereSql}
    `, params);
    const total = Number(countRows[0]?.total || 0);

    const [rows] = await db.query(`
      SELECT fl.id, fl.device_id, fd.device_code, fd.name AS device_name,
             fl.device_user_id, fl.scan_at, fl.scan_date, fl.punch_type,
             fl.raw_state, fl.verify_type, fl.match_status, fl.reject_reason,
             fl.student_id, s.reg_no, s.full_name AS student_name,
             fl.batch_id, b.name AS batch_name, nv.title AS course_title,
             a.status AS attendance_status, a.source AS attendance_source,
             a.check_in_at, a.check_out_at, a.manual_override
      FROM fingerprint_logs fl
      JOIN fingerprint_devices fd ON fl.device_id = fd.id
      LEFT JOIN students s ON fl.student_id = s.id
      LEFT JOIN batches b ON fl.batch_id = b.id
      LEFT JOIN ncs_versions nv ON b.ncs_version_id = nv.id
      LEFT JOIN attendance a ON a.student_id = fl.student_id AND a.adate = fl.scan_date
      WHERE ${whereSql}
      ORDER BY fl.scan_at DESC, fl.id DESC
      LIMIT ? OFFSET ?
    `, [...params, pSize, offset]);

    res.json({
      page: pNum,
      pageSize: pSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pSize)),
      rows
    });
  } catch (err) {
    console.error('Fingerprint logs error:', err);
    res.status(500).json({ error: 'Failed to fetch fingerprint logs' });
  }
});

// GET /api/fingerprint/unmatched-users
router.get('/unmatched-users', requireAuth, async (req, res) => {
  try {
    const [rows] = await db.query(`
      SELECT fl.device_id, fd.device_code, fd.name AS device_name, fl.device_user_id,
             COUNT(*) AS scan_count,
             MIN(fl.scan_at) AS first_scan_at,
             MAX(fl.scan_at) AS last_scan_at
      FROM fingerprint_logs fl
      JOIN fingerprint_devices fd ON fl.device_id = fd.id
      WHERE fl.match_status = 'unmatched'
      GROUP BY fl.device_id, fd.device_code, fd.name, fl.device_user_id
      ORDER BY last_scan_at DESC
    `);
    res.json(rows);
  } catch (err) {
    console.error('Unmatched users error:', err);
    res.status(500).json({ error: 'Failed to fetch unmatched users' });
  }
});

// POST /api/fingerprint/unmatched-users/assign
router.post('/unmatched-users/assign', adminJsonParser, requireAuth, requireAdmin, async (req, res) => {
  try {
    const { device_id, device_user_id, student_id } = req.body || {};
    if (!device_id || !device_user_id || !student_id) {
      return res.status(400).json({ error: 'device_id, device_user_id, and student_id are required' });
    }
    const result = await fpService.assignUnmatchedToStudent({
      deviceId: Number(device_id),
      deviceUserId: String(device_user_id).trim(),
      studentId: Number(student_id),
      adminUserId: req.user.id
    });
    res.json({ ok: true, ...result });
  } catch (err) {
    if (err.statusCode) return res.status(err.statusCode).json({ error: err.message });
    console.error('Unmatched assign error:', err);
    res.status(500).json({ error: 'Failed to assign unmatched fingerprint user' });
  }
});

// GET /api/fingerprint/mappings?batchId=&deviceId=&q=&unmapped=1
router.get('/mappings', requireAuth, async (req, res) => {
  try {
    const { batchId, deviceId, q, unmapped } = req.query;
    const devId = deviceId ? Number(deviceId) : null;

    const where = ["s.status = 'active'"];
    const params = [];

    let joinCond = 'sfm.student_id = s.id';
    if (devId) {
      joinCond += ' AND sfm.device_id = ?';
      params.push(devId);
    }

    if (batchId) {
      where.push('s.batch_id = ?');
      params.push(Number(batchId));
    }
    if (unmapped === '1' || unmapped === 'true') {
      where.push('sfm.id IS NULL');
    }
    if (q && String(q).trim()) {
      const term = `%${String(q).trim()}%`;
      where.push('(s.full_name LIKE ? OR s.reg_no LIKE ? OR sfm.device_user_id LIKE ?)');
      params.push(term, term, term);
    }

    const [rows] = await db.query(`
      SELECT s.id AS student_id, s.reg_no, s.full_name, s.batch_id, b.name AS batch_name,
             sfm.id AS mapping_id, sfm.device_id, fd.device_code, fd.name AS device_name, sfm.device_user_id
      FROM students s
      JOIN batches b ON s.batch_id = b.id
      LEFT JOIN student_fingerprint_mappings sfm ON ${joinCond}
      LEFT JOIN fingerprint_devices fd ON sfm.device_id = fd.id
      WHERE ${where.join(' AND ')}
      ORDER BY s.batch_id ASC, s.sort_order ASC, s.id ASC
    `, params);

    res.json(rows);
  } catch (err) {
    console.error('Mappings list error:', err);
    res.status(500).json({ error: 'Failed to load student fingerprint mappings' });
  }
});

// PUT /api/fingerprint/students/:studentId/mapping
router.put('/students/:studentId/mapping', adminJsonParser, requireAuth, requireAdmin, async (req, res) => {
  try {
    const studentId = Number(req.params.studentId);
    const { device_id, device_user_id } = req.body || {};
    if (!device_id || !device_user_id || !String(device_user_id).trim()) {
      return res.status(400).json({ error: 'device_id and device_user_id are required' });
    }
    const cleanUserId = String(device_user_id).trim();
    if (cleanUserId.length > 32) {
      return res.status(400).json({ error: 'device_user_id must be at most 32 characters' });
    }

    const [stRows] = await db.query('SELECT id FROM students WHERE id = ?', [studentId]);
    if (stRows.length === 0) return res.status(404).json({ error: 'Student not found' });

    const [devRows] = await db.query('SELECT id FROM fingerprint_devices WHERE id = ?', [Number(device_id)]);
    if (devRows.length === 0) return res.status(404).json({ error: 'Device not found' });

    const [dupUser] = await db.query(
      'SELECT student_id FROM student_fingerprint_mappings WHERE device_id = ? AND device_user_id = ? AND student_id <> ? LIMIT 1',
      [Number(device_id), cleanUserId, studentId]
    );
    if (dupUser.length > 0) {
      return res.status(409).json({ error: 'That fingerprint user ID is already assigned to another student on this device' });
    }

    await db.query(`
      INSERT INTO student_fingerprint_mappings (device_id, student_id, device_user_id, created_by_user_id)
      VALUES (?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE device_user_id = VALUES(device_user_id), created_by_user_id = VALUES(created_by_user_id)
    `, [Number(device_id), studentId, cleanUserId, req.user.id]);

    res.json({ ok: true, student_id: studentId, device_id: Number(device_id), device_user_id: cleanUserId });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ error: 'That fingerprint user ID is already assigned to another student on this device' });
    }
    console.error('Mapping save error:', err);
    res.status(500).json({ error: 'Failed to save fingerprint mapping' });
  }
});

// DELETE /api/fingerprint/students/:studentId/mapping?deviceId=
router.delete('/students/:studentId/mapping', requireAuth, requireAdmin, async (req, res) => {
  try {
    const studentId = Number(req.params.studentId);
    const deviceId = req.query.deviceId ? Number(req.query.deviceId) : null;
    if (deviceId) {
      await db.query('DELETE FROM student_fingerprint_mappings WHERE student_id = ? AND device_id = ?', [studentId, deviceId]);
    } else {
      await db.query('DELETE FROM student_fingerprint_mappings WHERE student_id = ?', [studentId]);
    }
    res.json({ ok: true });
  } catch (err) {
    console.error('Mapping delete error:', err);
    res.status(500).json({ error: 'Failed to remove mapping' });
  }
});

// GET /api/fingerprint/settings
router.get('/settings', requireAuth, async (req, res) => {
  try {
    const settings = await fpService.getFingerprintSettings();
    res.json(settings);
  } catch (err) {
    console.error('Fingerprint settings get error:', err);
    res.status(500).json({ error: 'Failed to load fingerprint settings' });
  }
});

// PUT /api/fingerprint/settings
router.put('/settings', adminJsonParser, requireAuth, requireAdmin, async (req, res) => {
  try {
    const allowed = {
      fp_interpretation: v => ['first_last', 'device_punch', 'in_only'].includes(v),
      fp_late_grace_minutes: v => !Number.isNaN(Number(v)) && Number(v) >= 0 && Number(v) <= 180,
      fp_min_gap_minutes: v => !Number.isNaN(Number(v)) && Number(v) >= 0 && Number(v) <= 720,
      fp_auto_absent: v => v === true || v === false || v === 'true' || v === 'false',
      fp_absent_cutoff_time: v => /^\d{2}:\d{2}$/.test(String(v)),
      fp_max_backfill_days: v => !Number.isNaN(Number(v)) && Number(v) >= 0 && Number(v) <= 3650,
      fp_raw_retention_days: v => !Number.isNaN(Number(v)) && Number(v) >= 30 && Number(v) <= 3650
    };

    for (const [k, v] of Object.entries(req.body || {})) {
      if (!allowed[k]) continue;
      if (!allowed[k](v)) {
        return res.status(400).json({ error: `Invalid value for ${k}` });
      }
      await db.query(
        'INSERT INTO settings (k, v) VALUES (?, ?) ON DUPLICATE KEY UPDATE v = VALUES(v)',
        [k, String(v)]
      );
    }

    const updated = await fpService.getFingerprintSettings();
    res.json(updated);
  } catch (err) {
    console.error('Fingerprint settings update error:', err);
    res.status(500).json({ error: 'Failed to update fingerprint settings' });
  }
});

// GET /api/fingerprint/audit?batchId=&studentId=&from=&to=
router.get('/audit', requireAuth, async (req, res) => {
  try {
    const { batchId, studentId, from, to, limit = 100 } = req.query;
    const where = ['1=1'];
    const params = [];
    if (batchId) { where.push('aal.batch_id = ?'); params.push(Number(batchId)); }
    if (studentId) { where.push('aal.student_id = ?'); params.push(Number(studentId)); }
    if (from && /^\d{4}-\d{2}-\d{2}$/.test(from)) { where.push('aal.adate >= ?'); params.push(from); }
    if (to && /^\d{4}-\d{2}-\d{2}$/.test(to)) { where.push('aal.adate <= ?'); params.push(to); }

    const lim = Math.min(200, Math.max(1, Number(limit) || 100));
    const [rows] = await db.query(`
      SELECT aal.*, s.reg_no, s.full_name AS student_name, u.name AS changed_by_name
      FROM attendance_audit_log aal
      LEFT JOIN students s ON aal.student_id = s.id
      LEFT JOIN users u ON aal.changed_by_user_id = u.id
      WHERE ${where.join(' AND ')}
      ORDER BY aal.id DESC
      LIMIT ?
    `, [...params, lim]);
    res.json(rows);
  } catch (err) {
    console.error('Attendance audit error:', err);
    res.status(500).json({ error: 'Failed to fetch attendance audit log' });
  }
});

module.exports = router;
