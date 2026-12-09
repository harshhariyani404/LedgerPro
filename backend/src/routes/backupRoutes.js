const express = require('express');
const multer = require('multer');
const backupController = require('../controllers/backupController');
const { requireAuth } = require('../middleware/auth');

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 },
});

const router = express.Router();
router.use(requireAuth);

router.get('/export', backupController.exportBackup);
router.post('/restore', upload.single('file'), backupController.restoreBackup);
router.post('/import/preview', upload.single('file'), backupController.previewImport);
router.post('/import/commit', backupController.commitImport);

module.exports = router;
