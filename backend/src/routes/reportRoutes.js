const express = require('express');
const reportController = require('../controllers/reportController');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();
router.use(requireAuth);

router.get('/', reportController.getReport);
router.get('/export', reportController.exportReport);

module.exports = router;
