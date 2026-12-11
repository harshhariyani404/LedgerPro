const express = require('express');
const recordController = require('../controllers/recordController');
const { requireAuth } = require('../middleware/auth');
const { validateBody } = require('../middleware/validate');
const {
  recordSchema,
  calculatePreviewSchema,
  recordQuickAdjustSchema,
} = require('../validators/schemas');

const router = express.Router();
router.use(requireAuth);

router.get('/', recordController.listRecords);
router.get('/export', recordController.exportRecords);
router.get('/by-user', recordController.getRecordByUser);
router.post('/calculate', validateBody(calculatePreviewSchema), recordController.calculatePreview);
router.post('/check-duplicate', recordController.checkDuplicate);
router.post('/:id/adjust', validateBody(recordQuickAdjustSchema), recordController.quickAdjust);
router.get('/:id', recordController.getRecord);
router.post('/', validateBody(recordSchema), recordController.createRecord);
router.put('/:id', validateBody(recordSchema), recordController.updateRecord);
router.delete('/:id', recordController.deleteRecord);

module.exports = router;
