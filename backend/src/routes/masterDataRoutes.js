const express = require('express');
const masterDataController = require('../controllers/masterDataController');
const { requireAuth } = require('../middleware/auth');
const { validateBody } = require('../middleware/validate');
const { masterDataCreateSchema, masterDataUpdateSchema } = require('../validators/schemas');

const router = express.Router();
router.use(requireAuth);

router.get('/', masterDataController.listMasterData);
router.post('/', validateBody(masterDataCreateSchema), masterDataController.createMasterData);
router.put('/reorder', masterDataController.reorderMasterData);
router.put('/:id', validateBody(masterDataUpdateSchema), masterDataController.updateMasterData);
router.delete('/:id', masterDataController.deleteMasterData);

module.exports = router;
