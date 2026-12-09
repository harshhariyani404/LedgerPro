const express = require('express');
const { getDatabaseStatus, connectDatabase } = require('../config/db');

const authRoutes = require('./authRoutes');
const dashboardRoutes = require('./dashboardRoutes');
const recordRoutes = require('./recordRoutes');
const clientRoutes = require('./clientRoutes');
const partnerRoutes = require('./partnerRoutes');
const masterDataRoutes = require('./masterDataRoutes');
const settingsRoutes = require('./settingsRoutes');
const settlementRoutes = require('./settlementRoutes');
const uplineRoutes = require('./uplineRoutes');
const reportRoutes = require('./reportRoutes');
const activityLogRoutes = require('./activityLogRoutes');
const backupRoutes = require('./backupRoutes');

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
  const db = await connectDatabase();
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
router.use('/upline', uplineRoutes);
router.use('/reports', reportRoutes);
router.use('/activity-logs', activityLogRoutes);
router.use('/backups', backupRoutes);

module.exports = router;
