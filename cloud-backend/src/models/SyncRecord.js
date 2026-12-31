
const mongoose = require('mongoose');

const syncRecordSchema = new mongoose.Schema(
    {
        shopId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Shop',
            required: true,
            index: true
        },

        clientId: {
            type: String,
            required: true,
            trim: true
        },

        entityType: {
            type: String,
            enum: ['customer', 'bill', 'purchase'],
            required: true
        },

        data: {
            type: mongoose.Schema.Types.Mixed,
            required: true
        },

        version: {
            type: Number,
            required: true,
            default: 1,
            min: 1
        },

        deleted: {
            type: Boolean,
            default: false
        },

        clientUpdatedAt: {
            type: Date,
            required: true
        }
    },
    {
        timestamps: true,
        collection: 'sync_records'
    }
);

// A record ID can exist only once per shop and entity.
syncRecordSchema.index(
    { shopId: 1, entityType: 1, clientId: 1 },
    { unique: true }
);

// Supports incremental sync retrieval.
syncRecordSchema.index(
    { shopId: 1, updatedAt: 1 }
);

module.exports = mongoose.model('SyncRecord', syncRecordSchema);
