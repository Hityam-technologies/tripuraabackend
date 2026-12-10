const { Router } = require('express');
const { authUser } = require('../../middleware/authUser');
const { validate } = require('../../middleware/validate');
const { lookSchema, stackSchema } = require('../../validators/bangleStudio.schema');
const studio = require('../../controllers/user/bangleStudio.controller');

const router = Router();
router.use(authUser);
router.get('/me/bangle-looks', studio.looks);
router.post('/me/bangle-looks', validate({ body: lookSchema }), studio.saveLook);
router.delete('/me/bangle-looks/:id', studio.removeLook);
router.post('/me/bangle-studio/sessions', validate({ body: stackSchema }), studio.session);

module.exports = router;
