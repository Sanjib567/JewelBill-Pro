
const dns = require('node:dns');
dns.setServers(['1.1.1.1', '8.8.8.8']);

require('dotenv').config();

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const { rateLimit } = require('express-rate-limit');

const connectDB = require('./config/database');
const authRoutes = require('./routes/authRoutes');
const shopRoutes = require('./routes/shopRoutes');
const syncRoutes = require('./routes/syncRoutes');

const app = express();

// Trust Render's reverse proxy in production.
// Required for correct client IP detection by express-rate-limit.
if (process.env.NODE_ENV === 'production') {
    app.set('trust proxy', 1);
}

// Security HTTP headers
app.use(helmet());

// CORS
app.use(cors());

// Request body size limit
app.use(express.json({ limit: '1mb' }));

// Authentication rate limiter
const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 20,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: {
        success: false,
        message: 'Too many requests. Please try again later.'
    }
});

// Health check
app.get('/health', (req, res) => {
    res.status(200).json({
        success: true,
        message: 'JewelBill Pro Cloud API is running',
        database: 'MongoDB Atlas'
    });
});

// Authentication routes with rate limiting
app.use('/api/auth', authLimiter, authRoutes);

// Shop routes
app.use('/api/shops', shopRoutes);

// Synchronization routes
app.use('/api/sync', syncRoutes);

// Start server after MongoDB connects
const startServer = async () => {
    try {
        await connectDB();

        const PORT = process.env.PORT || 5000;

        app.listen(PORT, () => {
            console.log(`Cloud server running on port ${PORT}`);
            console.log(`Health URL: http://localhost:${PORT}/health`);
            console.log('Authentication routes: /api/auth');
            console.log('Helmet security headers: Enabled');
            console.log('Authentication rate limiting: Enabled');
            console.log(
                `Trust proxy: ${app.get('trust proxy') || 'Disabled'}`
            );
        });

    } catch (error) {
        console.error('Server startup failed:', error.message);
        process.exit(1);
    }
};

startServer();
