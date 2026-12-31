
const jwt = require('jsonwebtoken');
const User = require('../models/User');

const protect = async (req, res, next) => {
    try {
        const authHeader = req.headers.authorization;

        if (!authHeader || !authHeader.startsWith('Bearer ')) {
            return res.status(401).json({
                success: false,
                message: 'Authentication required'
            });
        }

        const token = authHeader.split(' ')[1];

        if (!process.env.JWT_SECRET) {
            throw new Error('JWT_SECRET is not configured');
        }

        const decoded = jwt.verify(token, process.env.JWT_SECRET);

        const user = await User.findById(decoded.sub)
            .populate('shopId');

        if (
            !user ||
            !user.active ||
            !user.shopId ||
            user.shopId.status !== 'active'
        ) {
            return res.status(401).json({
                success: false,
                message: 'Account is inactive or unavailable'
            });
        }

        // Always derive shop access from the database.
        req.user = {
            id: user._id.toString(),
            shopId: user.shopId._id.toString(),
            role: user.role,
            email: user.email
        };

        next();

    } catch (error) {
        return res.status(401).json({
            success: false,
            message: 'Invalid or expired authentication token'
        });
    }
};

module.exports = { protect };
