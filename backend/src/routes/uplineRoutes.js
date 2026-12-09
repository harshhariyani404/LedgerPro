const express = require('express');
const uplineController = require('../controllers/uplineController');
const { requireAuth } = require('../middleware/auth');
const { validateBody } = require('../middleware/validate');
const { uplineSettlementSchema } = require('../validators/schemas');

const router = express.Router();
router.use(requireAuth);

router.get('/overview', uplineController.getOverview);
router.post('/record/:recordId', validateBody(uplineSettlementSchema), uplineController.updateSettlement);

module.exports = router;
