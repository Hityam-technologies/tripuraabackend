const { Router } = require('express');
const { validate } = require('../../middleware/validate');
const { userQuerySchema, blockSchema } = require('../../validators/systemConfig.schema');
const { objectId } = require('../../validators/common.schema');
const { walletAdjustSchema, walletQuerySchema } = require('../../validators/adminWallet.schema');
const { z } = require('zod');
const users = require('../../controllers/admin/users.controller');
const wallet = require('../../controllers/admin/wallet.controller');

const idParam = z.object({ id: objectId });
const router = Router();
router.get('/', validate({ query: userQuerySchema }), users.listUsers);
router.get('/:id/wallet', validate({ params: idParam, query: walletQuerySchema }), wallet.walletHistory);
router.post('/:id/wallet', validate({ params: idParam, body: walletAdjustSchema }), wallet.adjustWallet);
router.get('/:id', users.getUser);
router.put('/:id/block', validate({ body: blockSchema }), users.blockUser);
router.patch('/:id/block', validate({ body: blockSchema }), users.blockUser);
router.patch('/:id/unblock', users.unblockUser);
module.exports = router;
