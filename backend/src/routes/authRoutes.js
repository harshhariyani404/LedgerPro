const express = require('express');
const authController = require('../controllers/authController');
const { requireAuth } = require('../middleware/auth');
const { authRateLimiter } = require('../middleware/rateLimiters');
const { validateBody } = require('../middleware/validate');
const { setupAdminSchema, loginSchema, changePasswordSchema } = require('../validators/schemas');

const router = express.Router();

router.get('/setup-status', authController.getSetupStatus);
router.post('/setup', authRateLimiter, validateBody(setupAdminSchema), authController.setupAdmin);
router.post('/login', authRateLimiter, validateBody(loginSchema), authController.login);
router.post('/logout', requireAuth, authController.logout);
router.get('/me', requireAuth, authController.me);
router.post('/change-password', requireAuth, validateBody(changePasswordSchema), authController.changePassword);

module.exports = router;
