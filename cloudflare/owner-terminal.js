import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { SetupError } from './access.js';

export function ownerTerminal() {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    throw new SetupError('Run this command in your own private, interactive terminal.');
  }
  const silent = new Writable({ write(_data, _encoding, done) { done(); } });
  const terminal = createInterface({ input: process.stdin, output: silent, terminal: true, historySize: 0 });
  async function ask(label) {
    process.stdout.write(label + ' ');
    const value = await terminal.question('');
    process.stdout.write('\n');
    return value.trim();
  }
  return { ask, close: () => terminal.close() };
}
