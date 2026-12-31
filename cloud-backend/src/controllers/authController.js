
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');

const Shop = require('../models/Shop');
const User = require('../models/User');

// Generate a unique shop code
const generateShopCode = () => {
    return `JB-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
};

// Generate login token
const generateToken = (user) => {
    if (!process.env.JWT_SECRET) {
        throw new Error('JWT_SECRET is not configured');
    }

    return jwt.sign(
        {
            shopId: user.shopId.toString(),
            role: user.role
        },
        process.env.JWT_SECRET,
        {
            subject: (user._id || user.id).toString(),
            expiresIn: process.env.JWT_EXPIRES_IN || '1d'
        }
    );
};
// Register a new shop and its owner
const register = async (req, res) => {
    const { shopName, fullName, email, password } = req.body;

    if (
        typeof shopName !== 'string' ||
        typeof fullName !== 'string' ||
        typeof email !== 'string' ||
        typeof password !== 'string'
    ) {
        return res.status(400).json({
            success: false,
            message: 'All fields are required'
        });
    }

    const cleanShopName = shopName.trim();
    const cleanFullName = fullName.trim();
    const cleanEmail = email.trim().toLowerCase();

    if (!cleanShopName || !cleanFullName || !cleanEmail) {
        return res.status(400).json({
            success: false,
            message: 'Please fill in all fields'
        });
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        return res.status(400).json({
            success: false,
            message: 'Please enter a valid email address'
        });
    }

    if (cleanShopName.length > 100 || cleanFullName.length > 100) {
        return res.status(400).json({
            success: false,
            message: 'Name is too long'
        });
    }

    if (password.length < 12 || password.length > 72) {
        return res.status(400).json({
            success: false,
            message: 'Password must be 12 to 72 characters long'
        });
    }

    const session = await mongoose.startSession();

    try {
        let createdUser;

        await session.withTransaction(async () => {
            const existingUser = await User.findOne({
                email: cleanEmail
            }).session(session);

            if (existingUser) {
                const error = new Error('An account with this email already exists');
                error.statusCode = 409;
                throw error;
            }

            const passwordHash = await bcrypt.hash(password, 12);

            const [shop] = await Shop.create(
                [{
                    shopCode: generateShopCode(),
                    shopName: cleanShopName
                }],
                { session }
            );

            const [user] = await User.create(
                [{
                    shopId: shop._id,
                    fullName: cleanFullName,
                    email: cleanEmail,
                    passwordHash,
                    role: 'owner'
                }],
                { session }
            );

            createdUser = {
                id: user._id,
                shopId: shop._id,
                shopName: shop.shopName,
                fullName: user.fullName,
                email: user.email,
                role: user.role
            };
        });

        const token = generateToken(createdUser);

        return res.status(201).json({
            success: true,
            message: 'Shop registered successfully',
            token,
            user: createdUser
        });

    } catch (error) {
        console.error('Registration error:', error.message);

        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.statusCode
                ? error.message
                : 'Registration failed. Please try again.'
        });

    } finally {
        await session.endSession();
    }
};

// Login an existing user
const login = async (req, res) => {
    const { email, password } = req.body;

    if (
        typeof email !== 'string' ||
        typeof password !== 'string' ||
        !email.trim() ||
        !password
    ) {
        return res.status(400).json({
            success: false,
            message: 'Email and password are required'
        });
    }

    try {
        const cleanEmail = email.trim().toLowerCase();

        const user = await User.findOne({
            email: cleanEmail
        })
            .select('+passwordHash')
            .populate('shopId');

        if (!user || !user.active || !user.shopId ||
            user.shopId.status !== 'active') {
            return res.status(401).json({
                success: false,
                message: 'Invalid email or password'
            });
        }

        const passwordMatches = await bcrypt.compare(
            password,
            user.passwordHash
        );

        if (!passwordMatches) {
            return res.status(401).json({
                success: false,
                message: 'Invalid email or password'
            });
        }

        const token = generateToken(user);

        return res.status(200).json({
            success: true,
            message: 'Login successful',
            token,
            user: {
                id: user._id,
                shopId: user.shopId._id,
                shopName: user.shopId.shopName,
                fullName: user.fullName,
                email: user.email,
                role: user.role
            }
        });

    } catch (error) {
        console.error('Login error:', error.message);

        return res.status(500).json({
            success: false,
            message: 'Login failed. Please try again.'
        });
    }
};

module.exports = {
    register,
    login
};
