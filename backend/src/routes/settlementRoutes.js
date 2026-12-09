const express = require('express');
const settlementController = require('../controllers/settlementController');
const { requireAuth } = require('../middleware/auth');
const { validateBody } = require('../middleware/validate');
const { settlementActionSchema, directSettlementSchema } = require('../validators/schemas');

const router = express.Router();
router.use(requireAuth);

router.get('/', settlementController.listSettlementRecords);
router.get('/overview', settlementController.getOverview);
router.get('/history', settlementController.getHistory);
router.get('/client-totals', settlementController.getClientTotals);
router.post('/direct', validateBody(directSettlementSchema), settlementController.createDirectSettlement);
router.post('/record/:recordId', validateBody(settlementActionSchema), settlementController.updateRecordSettlement);
router.patch('/:recordId', validateBody(settlementActionSchema), settlementController.updateRecordSettlement);

module.exports = router;
