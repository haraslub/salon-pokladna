# Salon · pokladna do telefonu

Česká pokladna pro jednoho člověka. Velké dlaždice, nastavitelná velikost písma, vlastní ceník, účtenky v PDF a přehled tržeb v Excelu nebo CSV.

**Začněte nanečisto.** Pro trénink nepotřebujete doménu, Cloudflare ani přihlášení. Na telefonu lze samostatně provozovat soukromou zkoušku s přihlášením přes Google. Používejte vymyšlené prodeje. Běžná instalace nezapíná skutečné hlášení tržeb.

| Výběr | Platba | Nastavení |
| --- | --- | --- |
| ![Velká tlačítka se službami](docs/obrazovky/prodej.png) | ![Kontrola celkové částky](docs/obrazovky/platba.png) | ![Čtyři volby nastavení](docs/obrazovky/nastaveni.png) |

Ukázky rozhraní pokladny používají smyšlený ceník. Při tréninku uvidíte nahoře **Nanečisto**, při zkoušce **Zkouška EET**.

## 1. Vyzkoušejte prodej na počítači

Stáhněte a rozbalte zdrojový kód. Nainstalujte [Node.js](https://nodejs.org/) 22.22.3 nebo novější s npm. V hlavní složce spusťte oba příkazy.

```sh
npm ci --ignore-scripts
npm start
```

Otevřete [Salon na tomto počítači](http://127.0.0.1:8078/). Pro první prodej vyberte **Ošetření → Hotově → Potvrdit prodej**. V části **Účtenky** uvidíte 800 Kč. Trénink pracuje jen v prohlížeči a nic neodesílá. Ukončíte ho klávesami Ctrl+C.

[Trénink na Androidu přes USB](docs/telefon.md#jednorázová-příprava-tréninku-přes-usb) · [Návod k vytištění](docs/jak-na-prodej.pdf)

## 2. Připravte soukromou zkoušku pro telefon

Tuto část stačí nastavit jednou. Potřebujete počítač s Linuxem, Node.js jako výše, systémový Python 3 v `/usr/bin/python3` s balíčkem `python3-cryptography`, vlastní doménu ve službě Cloudflare, Workers s Durable Objects, Zero Trust a účet Google pro obsluhu. Předem ověřte [limity a cenu](https://developers.cloudflare.com/workers/platform/pricing/).

1. Vyberte volnou adresu přímo pod svou doménou. V Cloudflare Zero Trust založte tým nebo použijte svůj stávající tým.
2. [Propojte Google s Cloudflare](https://developers.cloudflare.com/cloudflare-one/integrations/identity-providers/google/). Použijte adresu týmu pro návrat z Googlu. Ověřte přihlášení tlačítkem **Test**. [Podrobný postup a adresy pro Google](docs/cloudflare.md#1-connect-google-to-cloudflare).
3. Na počítači správce spusťte z hlavní složky následující příkazy. První dva nainstalují závislosti a třetí ověří sestavení místně. Poslední spustí průvodce nasazením.

```sh
npm ci --ignore-scripts
npm --prefix cloudflare ci --ignore-scripts
npm --prefix cloudflare test
npm --prefix cloudflare run trial:connect
```

4. Zadejte adresu zkoušky bez `https://`, doménu týmu, e-mail **obsluhy** a dočasný token Cloudflare podle [průvodce](docs/cloudflare.md#first-installation-with-one-operator). Průvodce nastaví přístup jednomu účtu a nasadí testovací aplikaci po potvrzení adresy. Token poté zrušte i v případě chyby. Hesla, tokeny, osobní údaje a zálohy nepatří do repozitáře.
5. Ověřte ochranu adresy příkazem `npm --prefix cloudflare run trial:verify`. V anonymním okně musí stránka vyžádat přihlášení. Na telefonu otevřete vlastní adresu v Chromu, přihlaste se povoleným účtem Google a ověřte nápis **Zkouška EET**. V nabídce Chromu zvolte **Přidat na plochu** nebo **Nainstalovat aplikaci**.

**Zkouška EET** po potvrzení odešle údaje o cvičné tržbě do vývojářského prostředí Finanční správy. Při zkoušce QR neodesílejte peníze. Zobrazení kódu ani odpověď EET nepotvrzují přijetí platby.

## 3. Předání telefonu

- **Nastavení → Ceník** upraví ceny a oblíbené položky. Pro jednorázovou službu stačí **Jiná částka**.
- **Nastavení → Větší písmo** zvětší text i při dalším otevření.
- **Účtenky** ukážou dnešní součet. Klepněte na prodej pro sdílení, tisk nebo **Opravit nebo zrušit**. Oprava sama peníze nevrátí.
- **Nastavení → Správa** obsahuje zálohy a po prvním prodeji export pro účetní. Před výměnou telefonu [uložte zálohu](docs/recovery.md). Smazáním dat prohlížeče můžete přijít o uložené účtenky.
- Ve zkoušce můžete uložit **Telefon na podporu** v části **Nastavení → Správa**. Obsluha pak přes **Pomoc** zavolá člověku, kterého zná. Před sdílením hlášení zkontrolujte náhled i příjemce.

[Podrobná obsluha a opravy](docs/zkouska.md) · [Android](docs/telefon.md) · [QR a export](docs/payments.md) · [Přístup a aktualizace](docs/cloudflare.md)

## Pro vývojáře

Po instalaci obou sad závislostí na Linuxu spusťte z hlavní složky `npm test`. Pro mobilní testy použijte `npm run browsers` a `npm run test:browser`. [Kontrolní scénáře](docs/testing.md) zahrnují i výpadky a opravy. Běžné testy používají simulované prodeje. Příkazy `test:eet` a `start:eet` naopak používají vzdálené vývojářské prostředí.

**Skutečný provoz vyžaduje samostatnou přípravu.** Zdrojový kód obsahuje také oddělenou pokladnu. Než ji začnete používat, ověřte aktuální podmínky u [Finanční správy](https://eet.gov.cz/), registraci, certifikát, zabezpečení, obnovu dat a funkčnost na konkrétním telefonu. [Postup pro správce pokladny](docs/register.md) a [kontrola před předáním](docs/testing.md).

## Soukromí při úpravách

Pro vlastní provoz použijte soukromé nastavení mimo Git. Zkontrolujte také jméno a e-mail autora před prvním commitem. Do veřejných hlášení chyb vkládejte jen smyšlené příklady. Nepřikládejte skutečné účtenky, přístupové kódy, výpisy, diagnostiku ani snímky s osobními údaji.

## Licence

Zdrojový kód projektu je dostupný pod [licencí MIT](LICENSE). Použité knihovny a písma mají vlastní licence.
