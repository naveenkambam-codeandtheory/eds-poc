import { createServer } from '../server/api';
import { startFixtureSite } from '../fixtures/site';

// Test-only: allowPrivate lets the scanner reach the local fixture. Never use in production.
await startFixtureSite(4010);
createServer({ allowPrivate: true }).listen(4011, '127.0.0.1');
