import path from 'node:path';
import fs from 'node:fs';
import express from 'express';
import { createDatabase } from './db.ts';
import { createApp } from './app.ts';

const PORT = Number(process.env.PORT ?? 4000);
const db = createDatabase();
const app = createApp(db);

// Serve built frontend assets when running in production / `npm start`
const distDir = path.join(process.cwd(), 'dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api')) {
      next();
      return;
    }
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

app.listen(PORT, '0.0.0.0', () => {
  console.log(`GoldenHour server listening on http://localhost:${PORT}`);
});
