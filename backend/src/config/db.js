import mongoose from 'mongoose';
import { env } from './env.js';
import { logger } from './logger.js';

// @desc    Establish pooled MongoDB Mongoose connection with tuned timeouts
// @layer   Database Config
// @access  Internal
// Ye function config module ke 'connectDB' operation se related hai — strictQuery enable karke MongoDB connection pool initialize karta hai.
export async function connectDB(uri = env.mongoUri) {
  try {
    mongoose.set('strictQuery', true);
    const conn = await mongoose.connect(uri, {
      family: 4,
      maxPoolSize: 20,
      minPoolSize: 2,
      serverSelectionTimeoutMS: 10000,
      connectTimeoutMS: 10000,
      socketTimeoutMS: 30000,
      maxIdleTimeMS: 60000,
    });
    logger.info('MongoDB connected successfully', {
      host: conn.connection.host,
      name: conn.connection.name,
    });
    return conn;
  } catch (error) {
    logger.error('MongoDB connection failed', { message: error.message });
    throw error;
  }
}

// @desc    Close active MongoDB connection gracefully during shutdown or CLI exit
// @layer   Database Config
// @access  Internal
// Ye function config module ke 'disconnectDB' operation se related hai — shutdown ke time MongoDB connection band karta hai.
export async function disconnectDB() {
  await mongoose.disconnect();
}
