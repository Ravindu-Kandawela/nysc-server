'use strict';
const express = require('express');
const router = express.Router();
const { requireAuth, optionalAuth } = require('../middleware/auth');
const {
  createDatabaseBackup,
  listBackups,
  getBackupFilePath,
  deleteBackup,
  getBackupSettings
} = require('../services/backupService');

// GET /api/backups
router.get('/', requireAuth, async (req, res) => {
  try {
    const [config, backups] = await Promise.all([
      getBackupSettings(),
      Promise.resolve(listBackups())
    ]);
    res.json({ config, backups });
  } catch (err) {
    console.error('List backups error:', err);
    res.status(500).json({ error: 'Failed to load backups' });
  }
});

// POST /api/backups/run
router.post('/run', requireAuth, async (req, res) => {
  try {
    const sendEmail = req.body && typeof req.body.sendEmail === 'boolean' ? req.body.sendEmail : null;
    const result = await createDatabaseBackup({ trigger: 'manual', sendEmail });
    res.status(201).json(result);
  } catch (err) {
    console.error('Run backup error:', err);
    res.status(500).json({ error: err.message || 'Failed to create backup' });
  }
});

// GET /api/backups/download/:filename?token=...
router.get('/download/:filename', optionalAuth, (req, res) => {
  try {
    const filePath = getBackupFilePath(req.params.filename);
    res.download(filePath, req.params.filename);
  } catch (err) {
    res.status(404).json({ error: err.message || 'Backup not found' });
  }
});

// DELETE /api/backups/:filename
router.delete('/:filename', requireAuth, (req, res) => {
  try {
    const result = deleteBackup(req.params.filename);
    res.json(result);
  } catch (err) {
    res.status(404).json({ error: err.message || 'Failed to delete backup' });
  }
});

module.exports = router;
