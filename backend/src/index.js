import express from 'express';
import cors from 'cors';
import path from 'path';
import { fileURLToPath } from 'url';
import { initDB } from './database.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function start() {
  await initDB();

  const { default: quotesRouter } = await import('./routes/quotes.js');
  const { default: ordersRouter } = await import('./routes/orders.js');
  const { default: suppliersRouter } = await import('./routes/suppliers.js');
  const { default: dashboardRouter } = await import('./routes/dashboard.js');
  const { default: syncRouter } = await import('./routes/sync.js');
  const { talleresRouter, salidasRouter } = await import('./routes/talleres.js');
  const { startSyncScheduler } = await import('./sync/scheduler.js');
  const { errorHandler } = await import('./middleware/errorHandler.js');

  const app = express();
  // Puerto 5173: mismo que usaba el dev server de Vite, para mantener la URL habitual
  const PORT = process.env.PORT || 5173;

  app.use(cors());
  app.use(express.json({ limit: '5mb' }));

  // Health-check endpoint para monitoreo
  app.get('/health', (req, res) => res.json({ status: 'ok', app: 'OrderFlow', uptime: process.uptime() }));

  app.use('/api/quotes', quotesRouter);
  app.use('/api/orders', ordersRouter);
  app.use('/api/suppliers', suppliersRouter);
  app.use('/api/dashboard', dashboardRouter);
  app.use('/api/sync', syncRouter);
  app.use('/api/talleres', talleresRouter);
  app.use('/api/salidas', salidasRouter);

  // Serve frontend static files from the built dist folder
  const frontendDist = path.join(__dirname, '..', '..', 'frontend', 'dist');
  app.use(express.static(frontendDist));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api')) return next();
    res.sendFile(path.join(frontendDist, 'index.html'), err => { if (err) next(); });
  });

  app.use(errorHandler);

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`\n🚀 OrderFlow running → http://localhost:${PORT}/dashboard\n`);
    startSyncScheduler();
  });
}

// Manejo robusto de errores para evitar caídas silenciosas
process.on('uncaughtException', (err) => {
  console.error('❌ [OrderFlow] Error no capturado:', err.message);
});
process.on('unhandledRejection', (reason) => {
  console.error('❌ [OrderFlow] Promise rechazada:', reason);
});

start().catch(err => { console.error('Failed to start:', err); process.exit(1); });
