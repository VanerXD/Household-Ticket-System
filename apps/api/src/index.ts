import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { env } from './config/env';

// Routes
import authRouter from './routes/auth';
import ticketsRouter from './routes/tickets';
import photosRouter from './routes/photos';
import recurringRouter from './routes/recurring';
import scoresRouter from './routes/scores';
import reportsRouter from './routes/reports';
import chatRouter from './routes/chat';
import { startRecurringCron } from './jobs/recurringCron';
import { startTokenCleanupCron } from './jobs/tokenCleanupCron';
import { errorHandler } from './middleware/errorHandler';

const app = express();

// ─── Middleware ────────────────────────────────────────────────────────────────

app.use(helmet());
app.use(cors({
  origin: env.CORS_ORIGIN,
  credentials: true,
}));
app.use(express.json());
app.use(cookieParser());

// ─── Routes ───────────────────────────────────────────────────────────────────

app.use('/api/auth', authRouter);
app.use('/api/tickets', ticketsRouter);
app.use('/api/photos', photosRouter);
app.use('/api/recurring', recurringRouter);
app.use('/api/scores', scoresRouter);
app.use('/api/reports', reportsRouter);
app.use('/api/chat', chatRouter);

// Health check
app.get('/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// ─── Error handler ────────────────────────────────────────────────────────────

app.use(errorHandler);

// ─── Start ────────────────────────────────────────────────────────────────────

// Start cron jobs
startRecurringCron();
startTokenCleanupCron();

app.listen(env.PORT, () => {
  console.log(`🚀 API server running on port ${env.PORT}`);
  console.log(`   Environment: ${env.NODE_ENV}`);
});

export default app;
