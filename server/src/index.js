import express from 'express';
import mongoose from 'mongoose';
import { connectDB } from './config/db.js';
import documentRoutes from './routes/documentRoutes.js';
import { failInterruptedIndexing } from './services/recovery.js';

const app = express();
const PORT = process.env.PORT || 5000;
const MONGO_URI = process.env.MONGO_URI;

app.disable('x-powered-by');
app.use(express.json());

app.get('/api/health', (req, res) => {
  const dbConnected = mongoose.connection.readyState === 1;
  res.json({ status: 'ok', db: dbConnected ? 'connected' : 'disconnected' });
});

app.use('/api/documents', documentRoutes);

// 404: runs only if no route above matched
app.use((req, res) => {
  res.status(404).json({ error: 'Not found', code: 'NOT_FOUND' });
});

// Error handler: Express recognizes it by its 4 parameters
app.use((err, req, res, next) => {
  const status = err.status || (err.name === 'ValidationError' ? 400 : 500);
  if (status >= 500) console.error(err);

  // 4xx messages are safe to show. A 5xx message is hidden unless the code
  // that created the error marked it with `expose = true`.
  const expose = status < 500 || err.expose === true;

  const body = { error: expose ? err.message : 'Internal server error' };
  if (expose && typeof err.code === 'string') body.code = err.code;
  res.status(status).json(body);
});

let server;

async function start() {
  if (!MONGO_URI) {
    console.error('MONGO_URI is not set');
    process.exit(1);
  }
  await connectDB(MONGO_URI);
  await failInterruptedIndexing(); // before listen(): no request can arrive yet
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
