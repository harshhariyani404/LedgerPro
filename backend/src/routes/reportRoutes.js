const express = require('express');
const reportController = require('../controllers/reportController');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();
router.use(requireAuth);

router.get('/', reportController.getReport);
router.get('/export', reportController.exportReport);
router.get('/weekly', reportController.listWeeklyReports);
router.post('/weekly/generate', reportController.generateWeeklyReport);
router.get('/weekly/:weekKey/export', reportController.exportWeeklyReport);
router.get('/weekly/:weekKey', reportController.getWeeklyReport);

module.exports = router;
