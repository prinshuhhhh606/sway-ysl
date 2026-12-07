import mongoose from 'mongoose';
import { env } from './env.js';
import { logger } from './logger.js';

export async function connectDB(uri = env.mongoUri) {
  try {
    mongoose.set('strictQuery', true);
    const conn = await mongoose.connect(uri);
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

export async function disconnectDB() {
  await mongoose.disconnect();
}
