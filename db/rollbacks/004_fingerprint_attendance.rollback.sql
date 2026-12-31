-- Rollback for Migration 004: ZKTeco Fingerprint Student Attendance Integration
-- WARNING: Destructive! Drops all fingerprint devices, mappings, raw logs, sync history, and audit logs.
-- Run manually ONLY if you intentionally want to revert Migration 004.

DROP TABLE IF EXISTS attendance_audit_log;
DROP TABLE IF EXISTS fingerprint_sync_commands;
DROP TABLE IF EXISTS fingerprint_logs;
DROP TABLE IF EXISTS fingerprint_sync_logs;
DROP TABLE IF EXISTS student_fingerprint_mappings;
DROP TABLE IF EXISTS fingerprint_devices;

ALTER TABLE attendance
  DROP INDEX idx_att_batch_date,
  DROP COLUMN updated_at,
  DROP COLUMN created_at,
  DROP COLUMN updated_by_user_id,
  DROP COLUMN manual_override,
  DROP COLUMN check_out_at,
  DROP COLUMN check_in_at,
  DROP COLUMN source;

DELETE FROM settings WHERE k IN (
  'fp_interpretation',
  'fp_late_grace_minutes',
  'fp_min_gap_minutes',
  'fp_auto_absent',
  'fp_absent_cutoff_time',
  'fp_max_backfill_days',
  'fp_raw_retention_days'
);

DELETE FROM _migrations WHERE name = '004_fingerprint_attendance.sql';
