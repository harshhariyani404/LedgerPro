const express = require('express');
const bonusController = require('../controllers/bonusController');
const { requireAuth } = require('../middleware/auth');
const { validateBody } = require('../middleware/validate');
const { bonusSchema } = require('../validators/schemas');

const router = express.Router();
router.use(requireAuth);

router.get('/', bonusController.listBonuses);
router.post('/', validateBody(bonusSchema), bonusController.createBonus);
router.put('/:id', validateBody(bonusSchema), bonusController.updateBonus);
router.delete('/:id', bonusController.deleteBonus);

module.exports = router;
