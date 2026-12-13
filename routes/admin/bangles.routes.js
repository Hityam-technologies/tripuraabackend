const { Router } = require('express');
const { validate } = require('../../middleware/validate');
const { uploadBangleImages } = require('../../middleware/upload');
const { imageOrderSchema, imageUrlsSchema } = require('../../validators/saree.schema');
const {
  adminBangleQuery,
  bangleWriteSchema,
  bangleUpdateSchema,
  bulkBangleSchema,
} = require('../../validators/bangle.schema');
const bangles = require('../../controllers/admin/bangles.controller');

const router = Router();
router.get('/', validate({ query: adminBangleQuery }), bangles.listBangles);
router.post('/bulk', validate({ body: bulkBangleSchema }), bangles.bulkBangles);
router.get('/:id', bangles.getBangle);
router.post('/', validate({ body: bangleWriteSchema }), bangles.createBangle);
router.put('/:id', validate({ body: bangleUpdateSchema }), bangles.updateBangle);
router.delete('/:id', bangles.deleteBangle);
router.post('/:id/duplicate', bangles.duplicateBangle);
router.post('/:id/images', uploadBangleImages, bangles.addImages);
router.post('/:id/images/urls', validate({ body: imageUrlsSchema }), bangles.addImageUrls);
router.put('/:id/images/order', validate({ body: imageOrderSchema }), bangles.reorderImages);
router.delete('/:id/images/:imageId', bangles.deleteImage);

module.exports = router;
