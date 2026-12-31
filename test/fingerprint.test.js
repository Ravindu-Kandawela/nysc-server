'use strict';
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const jwt = require('jsonwebtoken');

require('dotenv').config({ path: path.join(__dirname, '../.env') });

const TEST_DB = process.env.TEST_DB_NAME || 'nysc_records_test';
process.env.DB_NAME = TEST_DB;
process.env.ALLOW_INSECURE_FINGERPRINT_HTTP = 'true';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test_secret_key';
process.env.ADMIN_EMAILS = 'admin@test.lk';

const fpService = require('../src/services/fingerprintAttendanceService');

describe('Fingerprint Attendance API & Service', () => {
  let adminConn;
  let db;
  let server;
  let baseUrl;
  let adminToken;
  let standardToken;
  let batchId;
  let student1Id;
  let student2Id;
  let deviceId;
  let deviceCode = 'ZK_TEST_01';
  let deviceApiKey;

  before(async () => {
    const isRemote = process.env.DB_HOST && !['localhost', '127.0.0.1'].includes(process.env.DB_HOST);
    const useSSL = process.env.DB_SSL === 'true' || (process.env.DB_SSL !== 'false' && isRemote);

    adminConn = await mysql.createConnection({
      host: process.env.DB_HOST || 'localhost',
      user: process.env.DB_USER || 'root',
      password: process.env.DB_PASSWORD || '1234',
      port: Number(process.env.DB_PORT) || 3306,
      multipleStatements: true,
      ssl: useSSL ? { rejectUnauthorized: false } : undefined
    });

    await adminConn.query(`DROP DATABASE IF EXISTS \`${TEST_DB}\``);
    await adminConn.query(`CREATE DATABASE \`${TEST_DB}\``);
    await adminConn.query(`USE \`${TEST_DB}\``);

    const migDir = path.join(__dirname, '../db/migrations');
    const files = fs.readdirSync(migDir).filter(f => f.endsWith('.sql') && !f.endsWith('.rollback.sql')).sort();
    for (const file of files) {
      const sql = fs.readFileSync(path.join(migDir, file), 'utf8');
      await adminConn.query(sql);
    }

    // Match live production columns added outside 002_core_tables.sql
    await adminConn.query('ALTER TABLE students ADD COLUMN phone VARCHAR(20) NULL, ADD COLUMN parent_name VARCHAR(150) NULL, ADD COLUMN parent_phone VARCHAR(20) NULL, ADD COLUMN parent_email VARCHAR(150) NULL');

    // Seed minimal fixtures: 1 user, 1 NCS version, 1 batch, Mon-Fri schedule (09:00-15:30), 2 students
    await adminConn.query("INSERT INTO users (id, name, email, password_hash) VALUES (1, 'Admin', 'admin@test.lk', 'x'), (2, 'Staff', 'staff@test.lk', 'x')");
    await adminConn.query("INSERT INTO ncs_versions (id, code, title, total_hours) VALUES (1, 'K72S004', 'ICT Technician', 720)");
    await adminConn.query("INSERT INTO batches (id, name, ncs_version_id, start_date, status) VALUES (1, 'Batch Test', 1, '2026-12-01', 'active')");
    for (let wd = 1; wd <= 5; wd++) {
      await adminConn.query(
        'INSERT INTO batch_week_pattern (batch_id, weekday, hours, start_time, end_time) VALUES (1, ?, 6.5, ?, ?)',
        [wd, '09:00:00', '15:30:00']
      );
    }
    await adminConn.query("INSERT INTO students (id, batch_id, reg_no, full_name, sort_order, status) VALUES (1, 1, 'REG-001', 'Kasun Perera', 1, 'active'), (2, 1, 'REG-002', 'Nimali Silva', 2, 'active')");

    batchId = 1;
    student1Id = 1;
    student2Id = 2;

    adminToken = jwt.sign({ id: 1, email: 'admin@test.lk', name: 'Admin', role: 'admin' }, process.env.JWT_SECRET);
    standardToken = jwt.sign({ id: 2, email: 'staff@test.lk', name: 'Staff', role: 'standard' }, process.env.JWT_SECRET);

    db = require('../src/db');
    const app = require('../src/index');
    await new Promise(resolve => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    if (server) await new Promise(resolve => server.close(resolve));
    if (db) await db.end();
    if (adminConn) {
      await adminConn.query(`DROP DATABASE IF EXISTS \`${TEST_DB}\``);
      await adminConn.end();
    }
  });

  it('rejects non-admin device registration and allows admin registration', async () => {
    const r403 = await fetch(`${baseUrl}/api/fingerprint/devices`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${standardToken}` },
      body: JSON.stringify({ device_code: deviceCode, name: 'Main Gate' })
    });
    assert.equal(r403.status, 403);

    const r201 = await fetch(`${baseUrl}/api/fingerprint/devices`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ device_code: deviceCode, name: 'Main Gate', ip_address: '192.168.1.201', port: 4370 })
    });
    assert.equal(r201.status, 201);
    const data = await r201.json();
    assert.ok(data.api_key.startsWith('fpk_'));
    deviceId = data.device.id;
    deviceApiKey = data.api_key;
  });

  it('maps student to fingerprint ID and prevents duplicate mapping', async () => {
    const r1 = await fetch(`${baseUrl}/api/fingerprint/students/${student1Id}/mapping`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ device_id: deviceId, device_user_id: '1001' })
    });
    assert.equal(r1.status, 200);

    const rDup = await fetch(`${baseUrl}/api/fingerprint/students/${student2Id}/mapping`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ device_id: deviceId, device_user_id: '1001' })
    });
    assert.equal(rDup.status, 409);
  });

  it('rejects invalid device API credentials', async () => {
    const res = await fetch(`${baseUrl}/api/fingerprint/attendance/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Device-Id': deviceCode,
        Authorization: 'Bearer wrong_key'
      },
      body: JSON.stringify({ device_id: deviceCode, records: [] })
    });
    assert.equal(res.status, 401);
  });

  it('syncs batch scans, handles duplicates, invalid timestamps, unknown IDs, multiple scans, late detection, and timezone', async () => {
    // 2026-12-28 is a Monday
    const payload = {
      device_id: deviceCode,
      records: [
        { fingerprint_id: '1001', scan_time: '2026-12-28T08:50:00+05:30', punch_type: 'check_in' },
        { fingerprint_id: '1001', scan_time: '2026-12-28T15:35:00+05:30', punch_type: 'check_out' },
        { fingerprint_id: '9999', scan_time: '2026-12-28T09:05:00+05:30' }, // unmatched
        { fingerprint_id: '1001', scan_time: 'not-a-date' }, // invalid timestamp
        // Timezone boundary: 2026-12-28T18:45:00Z == 2026-12-29 00:15:00 +05:30 (Tuesday, late? 00:15 is before 09:00 -> P)
        { fingerprint_id: '1001', scan_time: '2026-12-28T18:45:00Z' }
      ]
    };

    const res = await fetch(`${baseUrl}/api/fingerprint/attendance/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Device-Id': deviceCode,
        Authorization: `Bearer ${deviceApiKey}`,
        'Idempotency-Key': 'batch-test-001'
      },
      body: JSON.stringify(payload)
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.received, 5);
    assert.equal(body.inserted, 4);
    assert.equal(body.unmatched, 1);
    assert.equal(body.rejected, 1);
    assert.equal(body.duplicates, 0);

    // Idempotent replay
    const replay = await fetch(`${baseUrl}/api/fingerprint/attendance/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Device-Id': deviceCode,
        Authorization: `Bearer ${deviceApiKey}`,
        'Idempotency-Key': 'batch-test-001'
      },
      body: JSON.stringify(payload)
    });
    const replayBody = await replay.json();
    assert.equal(replayBody.idempotent_replay, true);

    // Different idempotency key with same scans -> deduplicated at log level
    const dupRes = await fetch(`${baseUrl}/api/fingerprint/attendance/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Device-Id': deviceCode,
        Authorization: `Bearer ${deviceApiKey}`,
        'Idempotency-Key': 'batch-test-002'
      },
      body: JSON.stringify({
        device_id: deviceCode,
        records: [{ fingerprint_id: '1001', scan_time: '2026-12-28T08:50:00+05:30' }]
      })
    });
    const dupBody = await dupRes.json();
    assert.equal(dupBody.duplicates, 1);
    assert.equal(dupBody.inserted, 0);

    // Check attendance row for student 1 on 2026-12-28
    const [att] = await db.query('SELECT * FROM attendance WHERE student_id = ? AND adate = ?', [student1Id, '2026-12-28']);
    assert.equal(att.length, 1);
    assert.equal(att[0].status, 'P');
    assert.equal(att[0].source, 'fingerprint');
    assert.ok(String(att[0].check_in_at).startsWith('2026-12-28 08:50:00'));
    assert.ok(String(att[0].check_out_at).startsWith('2026-12-28 15:35:00'));

    // Check timezone conversion: 18:45Z -> 2026-12-29 in Asia/Colombo
    const [attTz] = await db.query('SELECT * FROM attendance WHERE student_id = ? AND adate = ?', [student1Id, '2026-12-29']);
    assert.equal(attTz.length, 1);
    assert.ok(String(attTz[0].check_in_at).startsWith('2026-12-29 00:15:00'));
  });

  it('assigns unmatched user and reprocesses past scan into Late status', async () => {
    // 9999 scanned at 09:05 on 2026-12-28 -> wait: 09:05 is within 15 min grace of 09:00 -> P.
    // Let's also test 09:30 late scan for 9999 on 2026-12-29 before assigning
    await fetch(`${baseUrl}/api/fingerprint/attendance/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Device-Id': deviceCode,
        Authorization: `Bearer ${deviceApiKey}`
      },
      body: JSON.stringify({
        device_id: deviceCode,
        records: [{ fingerprint_id: '9999', scan_time: '2026-12-29T09:30:00+05:30' }]
      })
    });

    const assignRes = await fetch(`${baseUrl}/api/fingerprint/unmatched-users/assign`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ device_id: deviceId, device_user_id: '9999', student_id: student2Id })
    });
    assert.equal(assignRes.status, 200);
    const assignBody = await assignRes.json();
    assert.equal(assignBody.reassigned_logs, 2);

    const [attLate] = await db.query('SELECT status, source FROM attendance WHERE student_id = ? AND adate = ?', [student2Id, '2026-12-29']);
    assert.equal(attLate[0].status, 'L');
    assert.equal(attLate[0].source, 'fingerprint');
  });

  it('preserves manual attendance corrections against subsequent fingerprint syncs and keeps manual GET/PUT regression intact', async () => {
    // Manual correction of student 2 on 2026-12-29 from L -> E
    const putRes = await fetch(`${baseUrl}/api/batches/${batchId}/attendance/2026-12-29`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        records: [
          { student_id: student1Id, status: 'P', note: '' }, // unchanged fingerprint row -> must stay source='fingerprint'
          { student_id: student2Id, status: 'E', note: 'Medical' } // changed -> manual override
        ]
      })
    });
    assert.equal(putRes.status, 200);

    const [rows] = await db.query('SELECT student_id, status, source, manual_override FROM attendance WHERE adate = ? ORDER BY student_id', ['2026-12-29']);
    assert.equal(rows[0].source, 'fingerprint');
    assert.equal(rows[0].manual_override, 0);
    assert.equal(rows[1].status, 'E');
    assert.equal(rows[1].source, 'manual');
    assert.equal(rows[1].manual_override, 1);

    // Subsequent fingerprint scan for student 2 on 2026-12-29 must NOT overwrite E
    await fetch(`${baseUrl}/api/fingerprint/attendance/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Device-Id': deviceCode,
        Authorization: `Bearer ${deviceApiKey}`
      },
      body: JSON.stringify({
        device_id: deviceCode,
        records: [{ fingerprint_id: '9999', scan_time: '2026-12-29T15:30:00+05:30', punch_type: 'check_out' }]
      })
    });

    const [afterRows] = await db.query('SELECT status, source, check_out_at FROM attendance WHERE student_id = ? AND adate = ?', [student2Id, '2026-12-29']);
    assert.equal(afterRows[0].status, 'E');
    assert.equal(afterRows[0].source, 'manual');
    assert.ok(String(afterRows[0].check_out_at).startsWith('2026-12-29 15:30:00'));

    // Verify GET attendance & dashboard & logs & audit endpoints
    const getAtt = await fetch(`${baseUrl}/api/batches/${batchId}/attendance?date=2026-12-29`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    assert.equal(getAtt.status, 200);
    const dash = await fetch(`${baseUrl}/api/fingerprint/dashboard?date=2026-12-29&batchId=${batchId}`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    assert.equal(dash.status, 200);
    const dashBody = await dash.json();
    assert.equal(dashBody.summary.total_students, 2);
    assert.equal(dashBody.summary.present_students, 1);
    assert.equal(dashBody.summary.excused_students, 1);

    const audit = await fetch(`${baseUrl}/api/fingerprint/audit?batchId=${batchId}`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    assert.equal(audit.status, 200);
    const auditRows = await audit.json();
    assert.ok(auditRows.some(a => a.change_type === 'manual_update' && a.new_status === 'E'));
  });
});
