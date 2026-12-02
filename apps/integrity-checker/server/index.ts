import { createServer } from './api';

const port = Number(process.env.PORT ?? 8787);
// Bind to loopback by default; set HOST=0.0.0.0 only behind your own auth/network controls.
createServer().listen(port, process.env.HOST ?? '127.0.0.1', () => {
  // eslint-disable-next-line no-console
  console.log(`Integrity Checker API on http://${process.env.HOST ?? '127.0.0.1'}:${port}`);
});
