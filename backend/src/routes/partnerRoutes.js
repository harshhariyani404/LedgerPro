const express = require('express');
const partnerController = require('../controllers/partnerController');
const { requireAuth } = require('../middleware/auth');
const { validateBody } = require('../middleware/validate');
const { partnerSchema, partnerTransferSchema } = require('../validators/schemas');

const router = express.Router();
router.use(requireAuth);

router.get('/options', partnerController.listPartnerOptions);
router.get('/export', partnerController.exportPartnersReport);
router.post('/transfers', validateBody(partnerTransferSchema), partnerController.createPartnerTransfer);
router.delete('/transfers/:transferId', partnerController.deletePartnerTransfer);
router.get('/', partnerController.listPartners);
router.get('/:id/export', partnerController.exportPartnerLedger);
router.get('/:id', partnerController.getPartner);
router.post('/', validateBody(partnerSchema), partnerController.createPartner);
router.put('/:id', validateBody(partnerSchema), partnerController.updatePartner);
router.delete('/:id', partnerController.deleteOrArchivePartner);

module.exports = router;
