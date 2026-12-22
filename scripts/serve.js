import { createServer } from 'node:http';
import { assetsFor, staticResponse } from './assets.js';

const port = Number(process.env.PORT ?? 8078);
const assets = assetsFor();
createServer((req, res) => staticResponse(assets, req, res))
  .listen(port, '127.0.0.1', () => console.log('Salon nanečisto — http://127.0.0.1:' + port + '/'));
