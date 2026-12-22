import { once } from 'node:events';

// Browser network emulation can leak through to loopback during a worker
// navigation. Remove the disposable listener too. Keep the journal intact.
export async function disconnect(page, server) {
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  const { address, port } = server.address();
  if (address !== '127.0.0.1') throw new Error('Tests require a disposable loopback listener');
  const closed = once(server, 'close');
  server.close();
  server.closeAllConnections();
  await closed;
  await page.context().setOffline(true);
  return async () => {
    const ready = once(server, 'listening');
    server.listen(port, address);
    await ready;
    await page.context().setOffline(false);
  };
}
