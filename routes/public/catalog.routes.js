const { Router } = require('express');
const { validate } = require('../../middleware/validate');
const { publicSareeQuery } = require('../../validators/saree.schema');
const { publicBangleQuery } = require('../../validators/bangle.schema');
const publicApi = require('../../controllers/public/catalog.controller');

const router = Router();
router.get('/categories', publicApi.categories);
router.get('/sarees', validate({ query: publicSareeQuery }), publicApi.sarees);
router.get('/sarees/:id', publicApi.saree);
router.get('/bangle-categories', publicApi.bangleCategories);
router.get('/bangles', validate({ query: publicBangleQuery }), publicApi.bangles);
router.get('/bangles/:id', publicApi.bangle);
module.exports = router;
