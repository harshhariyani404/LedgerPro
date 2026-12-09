const express = require('express');
const settingsController = require('../controllers/settingsController');
const { requireAuth } = require('../middleware/auth');
const { validateBody } = require('../middleware/validate');
const { settingsUpdateSchema } = require('../validators/schemas');

const router = express.Router();
router.use(requireAuth);

router.get('/', settingsController.getSettings);
router.put('/', validateBody(settingsUpdateSchema), settingsController.updateSettings);

module.exports = router;
