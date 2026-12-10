const { Router } = require('express');
const { validate } = require('../../middleware/validate');
const { bangleCategoryWriteSchema, bangleCategoryReorderSchema } = require('../../validators/bangle.schema');
const bangles = require('../../controllers/admin/bangles.controller');

const router = Router();
router.get('/', bangles.listBangleCategories);
router.put('/reorder', validate({ body: bangleCategoryReorderSchema }), bangles.reorderBangleCategories);
router.post('/', validate({ body: bangleCategoryWriteSchema }), bangles.createBangleCategory);
router.put('/:id', validate({ body: bangleCategoryWriteSchema.partial() }), bangles.updateBangleCategory);
router.delete('/:id', bangles.deleteBangleCategory);

module.exports = router;
