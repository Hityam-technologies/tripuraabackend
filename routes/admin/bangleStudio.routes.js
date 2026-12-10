const { Router } = require('express');
const { validate } = require('../../middleware/validate');
const { studioQuerySchema } = require('../../validators/bangleStudio.schema');
const studio = require('../../controllers/admin/bangleStudio.controller');

const router = Router();
router.get('/export', validate({ query: studioQuerySchema }), studio.exportCsv);
router.get('/users/:userId', studio.customer);
router.get('/', validate({ query: studioQuerySchema }), studio.overview);

module.exports = router;
