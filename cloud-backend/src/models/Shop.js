
const mongoose = require('mongoose');

const shopSchema = new mongoose.Schema(
    {
        shopCode: {
            type: String,
            required: true,
            unique: true,
            trim: true
        },
        shopName: {
            type: String,
            required: true,
            trim: true
        },
        status: {
            type: String,
            enum: ['active', 'inactive'],
            default: 'active'
        }
    },
    {
        timestamps: true,
        collection: 'shops'
    }
);

module.exports = mongoose.model('Shop', shopSchema);
