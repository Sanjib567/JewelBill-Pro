
const mongoose = require('mongoose');

const userSchema = new mongoose.Schema(
    {
        shopId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Shop',
            required: true
        },

        fullName: {
            type: String,
            required: true,
            trim: true
        },

        email: {
            type: String,
            required: true,
            lowercase: true,
            trim: true
        },

        passwordHash: {
            type: String,
            required: true,
            select: false
        },

        role: {
            type: String,
            enum: ['owner', 'admin', 'staff'],
            default: 'owner'
        },

        active: {
            type: Boolean,
            default: true
        }
    },
    {
        timestamps: true,
        collection: 'users'
    }
);

// Each email must be unique within its shop.
userSchema.index(
    { email: 1 },
    { unique: true }
);

module.exports = mongoose.model('User', userSchema);
