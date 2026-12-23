// Owner-side file access stays out of the dashboard.
import { money } from '../../app/money.js';
import { MAX_ARCHIVE_BYTES } from '../../register/evidence.js';
import { SetupError } from '../access.js';
import { privateFile, validateKit } from './kit.js';
import { readArchive } from './recovery.js';
import { audit, checkDay, maxCSV } from './compare.js';
export { audit, signedCents } from './compare.js';

export async function inspectBackup(data, ask, info, read = privateFile) {
  const config = validateKit(data, data.stage);
  const archive = await read(await ask('Celá cesta ke stažené záloze .salon'), MAX_ARCHIVE_BYTES);
  const report = readArchive(archive, config);
  const day = await ask('Datum v Praze ve tvaru RRRR-MM-DD, nebo Enter pro celou zálohu');
  checkDay(day);
  const path = day && await ask('Celá cesta k CSV z DIS+, nebo Enter pouze pro kontrolu zálohy');
  const summary = audit(report, config, day, path && await read(path, maxCSV));
  const { count, net, confirmed, pending, warnings, comparison } = summary;
  info('Salon · záznamů ' + count + ' · celkem ' + money(net) + ' · potvrzeno ' + money(confirmed));
  info('Bez potvrzení ' + pending + ' · s upozorněním ' + warnings);
  if (!comparison) {
    info('Ověřena pouze vnitřní shoda zálohy. Porovnejte také součty v DIS+.');
  } else {
    info('DIS+ · záznamů ' + comparison.count + ' · celkem ' + money(comparison.external));
    info('V CSV chybí ' + comparison.missing + ' · navíc ' + comparison.extra +
      ' · duplicity ' + comparison.duplicates + ' · jiné údaje ' + comparison.differences);
    info(comparison.matches ? 'Záznamy v záloze a v CSV souhlasí.' :
      'Shoda nepotvrzena. Ověřte rozsah, pokladnu a čas aktualizace v DIS+.');
  }
  if (pending || warnings || (comparison && !comparison.matches)) {
    throw new SetupError('Zkontrolujte původní záznamy. Neopakujte prodej. Soubory zůstaly beze změny.');
  }
}
