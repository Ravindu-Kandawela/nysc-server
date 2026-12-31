-- Migration 004: ZKTeco Fingerprint Student Attendance Integration
-- Additive, non-destructive migration preserving all existing student and attendance data.

-- 1. Extend existing attendance table with source, check-in/out timestamps, override flag, and audit metadata
ALTER TABLE attendance
  ADD COLUMN source ENUM('manual','fingerprint') NOT NULL DEFAULT 'manual',
  ADD COLUMN check_in_at DATETIME NULL,
  ADD COLUMN check_out_at DATETIME NULL,
  ADD COLUMN manual_override TINYINT(1) NOT NULL DEFAULT 0,
  ADD COLUMN updated_by_user_id INT NULL,
  ADD COLUMN created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  ADD INDEX idx_att_batch_date (batch_id, adate);

-- 2. Fingerprint devices registry
CREATE TABLE IF NOT EXISTS fingerprint_devices (
  id INT AUTO_INCREMENT PRIMARY KEY,
  device_code VARCHAR(40) NOT NULL UNIQUE,
  name VARCHAR(120) NOT NULL,
  location VARCHAR(150) NULL,
  ip_address VARCHAR(45) NULL,
  port INT NOT NULL DEFAULT 4370,
  model VARCHAR(80) NULL,
  firmware VARCHAR(80) NULL,
  serial_no VARCHAR(80) NULL,
  api_key_hash CHAR(64) NOT NULL,
  api_key_prefix VARCHAR(16) NOT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  last_seen_at DATETIME NULL,
  last_sync_at DATETIME NULL,
  last_sync_status ENUM('never','success','partial','failed') NOT NULL DEFAULT 'never',
  last_error VARCHAR(500) NULL,
  total_records_received INT NOT NULL DEFAULT 0,
  agent_version VARCHAR(40) NULL,
  device_reported_status VARCHAR(40) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

-- 3. Student <-> Fingerprint Device User ID mapping
CREATE TABLE IF NOT EXISTS student_fingerprint_mappings (
  id INT AUTO_INCREMENT PRIMARY KEY,
  device_id INT NOT NULL,
  student_id INT NOT NULL,
  device_user_id VARCHAR(32) NOT NULL,
  created_by_user_id INT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_device_user (device_id, device_user_id),
  UNIQUE KEY uq_device_student (device_id, student_id),
  INDEX idx_sfm_student (student_id),
  FOREIGN KEY (device_id) REFERENCES fingerprint_devices(id) ON DELETE CASCADE,
  FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE
);

-- 4. Synchronization history (batch-level idempotency & metrics)
CREATE TABLE IF NOT EXISTS fingerprint_sync_logs (
  id INT AUTO_INCREMENT PRIMARY KEY,
  device_id INT NOT NULL,
  idempotency_key VARCHAR(120) NULL,
  received_count INT NOT NULL DEFAULT 0,
  inserted_count INT NOT NULL DEFAULT 0,
  duplicate_count INT NOT NULL DEFAULT 0,
  unmatched_count INT NOT NULL DEFAULT 0,
  rejected_count INT NOT NULL DEFAULT 0,
  status ENUM('success','partial','failed') NOT NULL DEFAULT 'success',
  error_message VARCHAR(500) NULL,
  response_json JSON NULL,
  request_ip VARCHAR(64) NULL,
  agent_version VARCHAR(40) NULL,
  started_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  finished_at DATETIME NULL,
  UNIQUE KEY uq_device_idempotency (device_id, idempotency_key),
  INDEX idx_fsl_device_started (device_id, started_at),
  FOREIGN KEY (device_id) REFERENCES fingerprint_devices(id) ON DELETE CASCADE
);

-- 5. Raw fingerprint attendance logs (no biometric templates or images)
CREATE TABLE IF NOT EXISTS fingerprint_logs (
  id INT AUTO_INCREMENT PRIMARY KEY,
  device_id INT NOT NULL,
  device_user_id VARCHAR(32) NOT NULL,
  scan_at DATETIME NOT NULL,
  scan_date DATE NOT NULL,
  punch_type ENUM('check_in','check_out','unknown') NOT NULL DEFAULT 'unknown',
  raw_state VARCHAR(32) NULL,
  verify_type VARCHAR(32) NULL,
  student_id INT NULL,
  batch_id INT NULL,
  match_status ENUM('matched','unmatched','rejected','ignored','reassigned') NOT NULL DEFAULT 'unmatched',
  reject_reason VARCHAR(255) NULL,
  sync_log_id INT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_device_scan (device_id, device_user_id, scan_at),
  INDEX idx_fl_scan_date (scan_date),
  INDEX idx_fl_student_date (student_id, scan_date),
  INDEX idx_fl_match_status (match_status),
  FOREIGN KEY (device_id) REFERENCES fingerprint_devices(id) ON DELETE CASCADE,
  FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE SET NULL,
  FOREIGN KEY (sync_log_id) REFERENCES fingerprint_sync_logs(id) ON DELETE SET NULL
);

-- 6. Remote manual sync command queue (polled by local agent over HTTPS)
CREATE TABLE IF NOT EXISTS fingerprint_sync_commands (
  id INT AUTO_INCREMENT PRIMARY KEY,
  device_id INT NOT NULL,
  command ENUM('sync_now','test_connection') NOT NULL DEFAULT 'sync_now',
  status ENUM('pending','in_progress','done','failed','expired') NOT NULL DEFAULT 'pending',
  requested_by_user_id INT NULL,
  result_json JSON NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_fsc_device_status (device_id, status),
  FOREIGN KEY (device_id) REFERENCES fingerprint_devices(id) ON DELETE CASCADE
);

-- 7. Attendance modification audit log
CREATE TABLE IF NOT EXISTS attendance_audit_log (
  id INT AUTO_INCREMENT PRIMARY KEY,
  attendance_id INT NULL,
  student_id INT NOT NULL,
  batch_id INT NOT NULL,
  adate DATE NOT NULL,
  old_status ENUM('P','A','L','E') NULL,
  new_status ENUM('P','A','L','E') NOT NULL,
  old_source ENUM('manual','fingerprint') NULL,
  new_source ENUM('manual','fingerprint') NOT NULL,
  old_check_in_at DATETIME NULL,
  new_check_in_at DATETIME NULL,
  old_check_out_at DATETIME NULL,
  new_check_out_at DATETIME NULL,
  change_type ENUM('manual_create','manual_update','fingerprint_create','fingerprint_update','unmatched_assign','auto_absent') NOT NULL,
  changed_by_user_id INT NULL,
  reason VARCHAR(255) NULL,
  changed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_aal_batch_date (batch_id, adate),
  INDEX idx_aal_student_date (student_id, adate)
);

-- 8. Default fingerprint attendance settings
INSERT IGNORE INTO settings (k, v) VALUES
  ('fp_interpretation', 'first_last'),
  ('fp_late_grace_minutes', '15'),
  ('fp_min_gap_minutes', '30'),
  ('fp_auto_absent', 'false'),
  ('fp_absent_cutoff_time', '11:30'),
  ('fp_max_backfill_days', '60'),
  ('fp_raw_retention_days', '365');
