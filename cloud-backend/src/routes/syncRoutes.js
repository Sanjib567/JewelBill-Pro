
const express = require('express');
const router = express.Router();

const { protect } = require('../middleware/authMiddleware');

const {
    pushRecords,
    pullRecords
} = require('../controllers/syncController');

// Upload local changes to the authenticated shop.
router.post('/push', protect, pushRecords);

// Download cloud changes for the authenticated shop.
router.get('/pull', protect, pullRecords);

module.exports = router;
