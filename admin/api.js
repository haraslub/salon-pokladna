import { problem } from './ui.js';
import { registerReport } from '../app/books.js';
import { labels } from './ui.js';
import { validResult } from '../register/evidence.js';

let ended = false;
export function lock() {
  if (ended) return;
  ended = true;
  const title = document.createElement('h1');
  title.textContent = 'Správa je zamčená.';
  document.body.replaceChildren(title);
  document.body.hidden = false;
  const link = document.createElement('a');
  link.href = '/admin/';
  link.textContent = 'Přihlásit se znovu';
  document.body.append(link);
  link.focus();
}
export async function api(name, body = {}) {
  if (ended) throw new Error();
  const session = name === 'session';
  const reply = await fetch(session ? './session' : './api/' + name, {
    credentials: 'same-origin', cache: 'no-store', redirect: 'manual', signal: AbortSignal.timeout(20000),
    ...(!session && { method: 'POST', headers: { 'X-Salon': 'admin-v1', 'Content-Type': 'application/json' },
      body: JSON.stringify(body) })
  });
  if ([0, 401, 403].includes(reply.status)) lock();
  if (reply.status === 409 && name === 'propose') {
    throw problem('Návrh nelze poslat. Údaje se změnily nebo už čeká jiný návrh. Před obnovením si poznamenejte úpravy.');
  }
  if (reply.status === 409 && name === 'verify-backup') {
    throw problem('Záloha už není aktuální. Obnovte stránku a stáhněte novou zálohu.');
  }
  if (reply.status === 409) throw problem('Záznamy se změnily. Obnovte stránku a zkontrolujte údaje.');
  if (reply.status === 422) throw problem('Zkontrolujte údaje a ověřte, že se liší od původních.');
  if (!reply.ok || ended) throw new Error();
  const data = await reply.json();
  if (ended) throw new Error();
  return data;
}

// Pin every page to the same register, pairing, receipt count, book,
// approved settings and delivery revision. Never export a partial report.
export async function journal({ version, stage }) {
  const { paymentChecks, eic, unit } = await api('book', { version });
  const entries = [], results = [];
  const { register, count } = version;
  while (entries.length < count) {
    const page = await api('history', { version, after: entries.length });
    if (page.after !== entries.length || page.count !== count || page.register !== register ||
        !page.entries.length || page.entries.length !== page.results.length) throw new Error();
    for (const [i, entry] of page.entries.entries()) {
      if (entry.id !== entries.length + 1 || entry.id > count || !validResult(register, entry.id, page.results[i])) throw new Error();
      entries.push(entry);
      results.push(page.results[i]);
    }
  }
  const trial = { salon: true, live: stage === 'live', reportLabel: id => labels[results[id - 1].status],
    evidence(id) {
      const { pok, received, code, warnings } = results[id - 1];
      return { register, pok: pok ?? '', received: received ?? '', code: code ?? null, warnings: warnings.join(', ') };
    } };
  return { results, config: { register, eic, unit },
    report: range => registerReport({ entries, paymentChecks }, trial, range) };
}
