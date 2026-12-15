const express = require('express');
const { getDatabaseStatus, reconnectDatabase } = require('../config/db');

const authRoutes = require('./authRoutes');
const dashboardRoutes = require('./dashboardRoutes');
const recordRoutes = require('./recordRoutes');
const clientRoutes = require('./clientRoutes');
const partnerRoutes = require('./partnerRoutes');
const masterDataRoutes = require('./masterDataRoutes');
const settingsRoutes = require('./settingsRoutes');
const settlementRoutes = require('./settlementRoutes');
const reportRoutes = require('./reportRoutes');
const activityLogRoutes = require('./activityLogRoutes');
const backupRoutes = require('./backupRoutes');
const bonusRoutes = require('./bonusRoutes');

const router = express.Router();

router.get('/health', (_req, res) => {
  const db = getDatabaseStatus();
  res.json({
    success: true,
    status: 'ok',
    uptime: process.uptime(),
    timestamp: new Date().toISOString(),
    database: db,
  });
});

router.post('/health/reconnect', async (_req, res) => {
  const db = await reconnectDatabase();
  res.json({ success: db.connected, database: db });
});

router.use('/auth', authRoutes);
router.use('/dashboard', dashboardRoutes);
router.use('/records', recordRoutes);
router.use('/clients', clientRoutes);
router.use('/partners', partnerRoutes);
router.use('/master-data', masterDataRoutes);
router.use('/settings', settingsRoutes);
router.use('/settlements', settlementRoutes);
router.use('/reports', reportRoutes);
router.use('/activity-logs', activityLogRoutes);
router.use('/backups', backupRoutes);
router.use('/bonuses', bonusRoutes);

module.exports = router;
