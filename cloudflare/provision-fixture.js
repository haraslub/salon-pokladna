// Explicit owner action for an already provisioned testing Worker only.
import { playgroundCredentials } from '../reporting/fixtures.js';
import { testBindings } from './fixture-binding.js';
import { installSettings } from './worker-settings.js';
import { SetupError } from './access.js';

if (process.argv[2] !== '--install-test-fixture') throw new Error('See docs/cloudflare.md before installing test materials.');
try {
  await installSettings(undefined, testBindings(await playgroundCredentials()));
  console.log('Installed the developer fixture and checked all four binding names.');
} catch (error) {
  console.error(error instanceof SetupError ? error.message : 'Developer fixture installation incomplete.');
  process.exitCode = 1;
}
