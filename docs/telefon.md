# Vyzkoušení na Androidu

Tento návod platí pro verzi s tlačítkem **Nastavení**. Ve starší verzi klepněte pro nastavení na název režimu nahoře. Účtenky najdete v části **Přehled**.

## Jakou verzi otevřít

- Projděte si [krátký návod k prodeji a opravám](zkouska.md).
- K samostatnému tréninku na telefonu majitelky lze použít postup přes USB níže. Ten zpřístupní pouze místní trénink. Na telefonu není potřeba přístup do DIS+.
- Soukromá **Zkouška EET** s přihlášením přes Google má vlastní adresu. Otevře ji jen povolený účet. Pro tuto verzi stačí Chrome a připojení k internetu. [Nastavení přístupu](cloudflare.md)

## První přihlášení přes Google

1. Na svém telefonu otevřete v Chromu soukromou adresu Salonu.
2. Vyberte svůj účet Google. Nahoře uvidíte **Zkouška EET**.
3. V Chromu klepněte na tři tečky. Zvolte [Nainstalovat a vytvořit zástupce → Nainstalovat](https://support.google.com/chrome/answer/9658361?co=GENIE.Platform%3DAndroid&hl=cs), pokud se možnost nabízí.
4. Otevřete Salon z plochy. Klepněte na **Nastavení → Správa**. Uvidíte, dokdy půjde Salon otevřít i bez internetu nebo zda potřebujete připojení.

Když se objeví **Přihlásit znovu**, připojte telefon k internetu a vyberte stejný účet Google. Pokud jste už prodej potvrdila, otevřete **Účtenky**. Prodej nezadávejte znovu.

**První zkouška** · Klepněte dole na **Prodej** a vyberte **Ošetření**. Zamkněte telefon. Po odemknutí znovu otevřete Salon. Vidíte **800 Kč**? Vyberte **Hotově → Potvrdit prodej**. V části **Účtenky** má být jeden nový zkušební prodej za 800 Kč. Skutečné prodeje sem nepatří.

## Telefon na podporu

Ve Zkoušce EET otevřete **Nastavení → Správa → Telefon na podporu**. Zadejte číslo člověka, který vám pomáhá a zvolte **Uložit číslo**. V části **Pomoc** vyzkoušejte **Zavolat podpoře**. Zkontrolujte číslo a vraťte se bez volání. Číslo zůstává v tomto prohlížeči i po odhlášení. Před předáním telefonu ho odeberte přes **Odebrat číslo**. Na novém telefonu ho zadejte znovu.

## Odhlášení

1. Nahoře klepněte na **Nastavení**. Dole v nabídce zvolte **Odhlásit se**.
2. Klepněte na **Ano, odhlásit se**. Pokud jste sem klepla omylem, zvolte **Zůstat v Salonu**.
3. Počkejte na **Odhlášeno.** Pokud vidíte **Dokončit odhlášení**, Salon je zamčený. Připojte se k internetu a klepněte na toto tlačítko.

Odhlásíte se i z dalších aplikací stejného týmu Cloudflare. Účet Google zůstane přihlášený. Při odchodu zamkněte i telefon.

Pro návrat klepněte na **Přihlásit přes Google**. Použijte stejný účet a stejný prohlížeč. Uložené prodeje, ceník i rozdělaný prodej v telefonu zůstanou. Pokud některý prodej čekal na odeslání, podívejte se do části **Účtenky**. Prodej nezadávejte znovu.

Volba je jen ve verzi s přihlášením přes Google. Po aktualizaci zavřete všechny karty a okna Salonu a znovu ho otevřete. Data webu nemažte.

## Jak s majitelkou ověřit účet

1. Na soukromém telefonu otevřete **Nastavení → Správa → Účet pro QR platby**. Připravte si údaje přímo z banky. Stačí celé číslo účtu s kódem banky nebo český IBAN. Nikam ho neposílejte.
2. Klepněte na **Zkontrolovat účet**. Porovnejte účet, předčíslí i kód banky se svým výpisem.
3. Na druhém telefonu načtěte zkušební kód v bankovní aplikaci. Zkontrolujte příjemce a **1 Kč**. **Příkaz zrušte. Peníze neodesílejte.**
4. Jen když účet souhlasí, klepněte v Salonu na **Účet souhlasí**. Jinak zvolte **Zadat znovu**.

V soukromém náhledu na počítači účet po obnovení stránky zmizí. V chráněné verzi s přihlášením přes Google si ho prohlížeč obsluhy zapamatuje. Záloha ho neobsahuje. Na novém telefonu ho zkontrolujte znovu. Kdykoli můžete zvolit **Změnit účet** nebo **Odebrat účet**. Pomocník používá jen ukázkový účet.

Na zkoušku vyberte **Ošetření → QR platba**. Kód se objeví hned. Máte vidět **800 Kč**. Zkuste i koruny s haléři a slevu. Před potvrzením se můžete vrátit a prodej zrušit. [Postup pro převody a tabulky](zkouska.md#jak-zkusit-qr-platbu)

## Pro obsluhu salonu

Otevřete **Salon nanečisto**. Dole klepněte na **Pomoc**. Návod najdete i pod **Nastavení → Návod**. Je tu i [jedna stránka k vytištění](jak-na-prodej.pdf).

Začněte s ukázkovými cenami. Klepněte na **Ošetření** a pak na **Hotově**. Zkontrolujte **800 Kč** a zvolte **Potvrdit prodej**. Počkejte na **Uloženo nanečisto**. Nic se neodesílá.

Když vás něco vyruší, otevřete znovu stejnou aplikaci. Uvidíte rozdělaný prodej nebo poslední záznam. Pokud si nejste jistá, podívejte se do části **Účtenky**, než prodej zadáte znovu.

## Jednorázová příprava tréninku přes USB

Stačí důvěryhodný počítač s Chromem, telefon s Chromem a datový kabel. První načtení proběhne přes USB. Náhled na počítači poslouchá jen na `127.0.0.1`. Není potřeba nic zveřejnit ani měnit nastavení sítě.

1. V hlavní složce staženého projektu [spusťte trénink](../README.md). Nechte jej během připojení běžet.

   ```sh
   npm ci --ignore-scripts
   npm start
   ```

2. Se souhlasem majitelky zapněte v možnostech pro vývojáře na telefonu **Ladění USB**. V Chromu na počítači otevřete `chrome://inspect/#devices`, povolte **Discover USB devices** a připojte telefon. Potvrďte jen připojení k vlastnímu počítači. [Pokyny Chromu k připojení zařízení](https://developer.chrome.com/docs/devtools/remote-debugging/).
3. V **Port forwarding** nastavte vlevo `8078` a vpravo `127.0.0.1:8078`. Povolte **Enable port forwarding** a potvrďte **Done**. Pro tuto zkoušku stačí toto jedno pravidlo. [Oficiální postup pro USB](https://developer.chrome.com/docs/devtools/remote-debugging/local-server).
4. Na telefonu otevřete v běžném okně Chromu [http://localhost:8078/](http://localhost:8078/). Klepněte na **Nastavení → Správa** a počkejte na **Připraveno i bez internetu**. Uložte si záložku. Pokud Chrome nabízí [instalaci nebo zástupce na plochu](https://support.google.com/chrome/answer/9658361?co=GENIE.Platform%3DAndroid&hl=cs), můžete přidat ikonu.
5. Odeberte pravidlo pro tuto zkoušku, odpojte kabel a vraťte nastavení ladění USB do původního stavu. Na počítači zastavte náhled pomocí Ctrl+C. Zavřete kartu na telefonu a znovu otevřete záložku nebo ikonu. Ověřte, že se zobrazí **Nanečisto** a že se po obnovení zachová rozdělaný prodej.

Zůstaňte u stejného profilu, adresy a portu. `localhost` a `127.0.0.1` mají v prohlížeči oddělená data. Po vymazání dat webu nebo uvolnění místa prohlížečem může být potřeba zopakovat přípravu. Před změnou telefonu použijte [Záloha a obnova](recovery.md). Záloha se nevytváří automaticky.

## Až bude nová verze

1. Připojte telefon jako při první přípravě. Spusťte náhled s novou verzí a na telefonu otevřete stejnou adresu.
2. Klepněte na **Nastavení** a počkejte na **Nová verze je připravená**. Zavřete všechny karty a okna Salonu. Chrome nechte běžet.
3. Znovu otevřete Salon. Když Chrome vypnete už během stahování, může se ještě jednou otevřít předchozí verze. Nechte kabel připojený a zkuste to znovu.
4. Zkontrolujte ceník, poslední prodej a v části **Nastavení → Správa** zprávu **Připraveno i bez internetu**. Nakonec zrušte připojení jako v kroku 5 výše.

Při chybě **Neuloženo** nechte stránku otevřenou. Pokud se uložená data nedají přečíst, nemažte je. Ověřte verzi aplikace a klepněte na **Zkusit načíst znovu**.

## Co ověřit přímo v salonu

- Nechte majitelku zkusit oba prodeje bez nápovědy. Poznamenejte si, kde váhá a zda raději volí oblíbené položky nebo zadává cenu.
- Zkuste zvětšit text, otevřít klávesnici a zadat **99,50**. Zkontrolujte viditelnost částky, chyby i tlačítka **Uložit**.
- Vyzkoušejte tlačítko Zpět, přerušení hovorem, zamknutí telefonu a návrat bez sítě. Přes **Nastavení → Správa** zkuste čekání na odpověď a po zavření prohlížeče obnovte stejný prodej.
- S funkcí TalkBack zkontrolujte pořadí ovládacích prvků a přečtení částky, změny počtu, chyby a výsledku. Pokud má majitelka o účtenky zájem, vyzkoušejte i systémový tisk nebo uložení do PDF.

Na konkrétním telefonu ani s majitelkou zatím tyto kroky ověřeny nebyly. Používejte jen smyšlené údaje.

## Když se cena liší

- **Jiná částka** dovoluje napsat název a konečnou cenu. Název můžete vynechat. Tlačítko **Přidat k prodeji** i klávesa Enter u ceny vloží položku. Do ceníku se nepřidá.
- **Upravit nebo dát slevu → Sleva** sníží cenu jen v tomto prodeji. U více položek nejprve vyberte tu správnou. U více kusů vyplňte slevu na jeden kus. Dva krémy po 250 Kč se slevou 20 Kč za kus vyjdou na 460 Kč.
- **Nastavení → Ceník → Upravit → Vytvořit kopii** předvyplní novou položku. Změňte třeba délku ošetření v názvu a upravte cenu. Původní služba zůstane.
- **Účtenky → prodej → Opravit nebo zrušit → Opravit cenu** nabídne opravu dříve uloženého prodeje. Zadejte správnou cenu a zkontrolujte původní i novou částku. Po potvrzení vznikne storno a opravený prodej. Při skutečném vrácení části ceny byste místo toho vybrala **Vrátit část**. Peníze se v aplikaci nepřevádějí.

Samostatná vývojářská zkouška má nahoře **Zkouška EET**. Používejte v ní pouze smyšlené prodeje. **Test EET potvrzen** platí jen pro zkušební systém. Když test čeká, nepište prodej znovu. Obnovte připojení a vraťte se do části **Účtenky**.
