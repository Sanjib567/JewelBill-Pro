
const Shop = require('../models/Shop');

// Get the currently authenticated user's shop
const getMyShop = async (req, res) => {
    try {
        // Shop ID comes from verified authentication,
        // never from the request body or URL.
        const shop = await Shop.findById(req.user.shopId)
            .select('shopCode shopName status createdAt');

        if (!shop || shop.status !== 'active') {
            return res.status(404).json({
                success: false,
                message: 'Shop not found or inactive'
            });
        }

        return res.status(200).json({
            success: true,
            shop
        });

    } catch (error) {
        console.error('Get shop error:', error.message);

        return res.status(500).json({
            success: false,
            message: 'Unable to retrieve shop details'
        });
    }
};

module.exports = {
    getMyShop
};
