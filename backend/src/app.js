const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const mongoose = require('mongoose');
const env = require('./config/env');
const { connectDatabase } = require('./config/db');
const routes = require('./routes');
const { sanitizeInputs } = require('./middleware/validate');
const { apiRateLimiter } = require('./middleware/rateLimiters');
const { notFoundHandler, errorHandler, AppError } = require('./middleware/errorHandler');

function createApp() {
  const app = express();

  app.set('trust proxy', 1);

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    })
  );

  const extraCorsOrigins = (process.env.CORS_ORIGIN || '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  app.use(
    cors({
      origin(origin, callback) {
        // Allow Electron file:// (null/undefined origin), local dev servers, ngrok tunnels, and Vercel deployments
        if (
          !origin ||
          origin === 'null' ||
          origin.startsWith('http://127.0.0.1:') ||
          origin.startsWith('http://localhost:') ||
          origin.startsWith('file://') ||
          /^https?:\/\/[a-z0-9-]+\.ngrok(-free)?\.(dev|app|io)(:\d+)?$/i.test(origin) ||
          /^https:\/\/[a-z0-9-]+\.vercel\.app$/i.test(origin) ||
          extraCorsOrigins.includes(origin)
        ) {
          return callback(null, true);
        }
        return callback(new Error('Origin not allowed by CORS'));
      },
      credentials: true,
    })
  );

  if (env.nodeEnv !== 'test') {
    app.use(morgan('dev'));
  }

  app.use(express.json({ limit: '15mb' }));
  app.use(express.urlencoded({ extended: true, limit: '15mb' }));
  app.use(sanitizeInputs);

  app.use('/api', apiRateLimiter);

  app.use('/api', async (req, _res, next) => {
    if (req.path.startsWith('/health')) {
      return next();
    }
    if (mongoose.connection.readyState !== 1) {
      if (env.nodeEnv !== 'test' && (process.env.MONGODB_URI || process.env.VERCEL)) {
        await connectDatabase();
      }
      if (mongoose.connection.readyState !== 1) {
        return next(
          new AppError(
            'Database is currently disconnected. Please verify MongoDB is running and click Reconnect.',
            503
          )
        );
      }
    }
    return next();
  });

  app.use('/api', routes);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

module.exports = { createApp };
