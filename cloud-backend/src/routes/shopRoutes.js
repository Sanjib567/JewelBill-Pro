
const express = require('express');
const router = express.Router();

const { protect } = require('../middleware/authMiddleware');
const authorizeRole = require('../middleware/authorizeRole');

const {
    getMyShop
} = require('../controllers/shopController');

// Authenticated shop owner or admin
router.get(
    '/me',
    protect,
    authorizeRole('owner', 'admin'),
    getMyShop
);

module.exports = router;
