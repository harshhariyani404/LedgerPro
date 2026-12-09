const express = require('express');
const clientController = require('../controllers/clientController');
const { requireAuth } = require('../middleware/auth');
const { validateBody } = require('../middleware/validate');
const { clientSchema } = require('../validators/schemas');

const router = express.Router();
router.use(requireAuth);

router.get('/options', clientController.listClientOptions);
router.get('/', clientController.listClients);
router.get('/:id', clientController.getClient);
router.post('/', validateBody(clientSchema), clientController.createClient);
router.put('/:id', validateBody(clientSchema), clientController.updateClient);
router.delete('/:id', clientController.deleteOrArchiveClient);

module.exports = router;
