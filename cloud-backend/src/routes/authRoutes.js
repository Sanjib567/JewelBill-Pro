
const express = require('express');
const router = express.Router();

const {
    register,
    login
} = require('../controllers/authController');

const { protect } = require('../middleware/authMiddleware');

router.post('/register', register);
router.post('/login', login);

// Protected account verification
router.get('/me', protect, (req, res) => {
    res.status(200).json({
        success: true,
        message: 'Authenticated successfully',
        user: req.user
    });
});

module.exports = router;
