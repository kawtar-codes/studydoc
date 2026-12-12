import mongoose from 'mongoose';
import { MongoStore } from 'connect-mongo';
import { connectDB } from './config/db.js';
import { createApp } from './app.js';
import { failInterruptedIndexing } from './services/recovery.js';

const PORT = process.env.PORT || 5000;
const MONGO_URI = process.env.MONGO_URI;
const SESSION_SECRET = process.env.SESSION_SECRET;

let server;

async function start() {
  if (!MONGO_URI) {
    console.error('MONGO_URI is not set');
    process.exit(1);
  }
  if (!SESSION_SECRET || SESSION_SECRET.length < 32) {
    console.error('SESSION_SECRET is not set or shorter than 32 characters');
    process.exit(1);
  }
  await connectDB(MONGO_URI);
  await failInterruptedIndexing(); // before listen(): no request can arrive yet

  // Sessions live in MongoDB (collection "sessions"), so a server restart
  // does not log everybody out. It reuses Mongoose's connection.
  const sessionStore = MongoStore.create({
    client: mongoose.connection.getClient(),
    ttl: 7 * 24 * 60 * 60, // seconds, same as the cookie
  });

  const app = createApp({
    sessionStore,
    sessionSecret: SESSION_SECRET,
    secureCookie: process.env.COOKIE_SECURE === 'true',
  });
  server = app.listen(PORT, () => {
    console.log(`Server listening on port ${PORT}`);
  });
}

function shutdown(signal) {
  console.log(`${signal} received, shutting down`);
  if (!server) process.exit(0);
  server.close(async () => {
    await mongoose.connection.close();
    process.exit(0);
  });
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

start().catch((err) => {
  console.error('Failed to start:', err.message);
  process.exit(1);
});
