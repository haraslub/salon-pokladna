// One local worker per download. Only the selected receipts cross the
// thread boundary. The register, account settings and DOM stay in the app.
import write from './excel.js';
import { excelFile } from './books.js';

self.onmessage = async ({ data }) => {
  try { self.postMessage(await excelFile(write, data)); }
  catch { self.postMessage(null); }
};
