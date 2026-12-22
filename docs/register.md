# Pokladna Salon

**Stav k 22. 12. 2026**

Pro vývojářskou zkoušku použijte vlastní adresu. Pokladna popsaná níže je oddělené vydání. Je připravené k místnímu testování. Přístup vlastnice, její údaje a zasílání úřadu se připravují až s ní. Do ověřeného přechodu ponechte v provozu MOJE eet. Každou skutečnou tržbu evidujte jen v jedné pokladně.

## Co ukázat obsluze

Ukázka z místní zkoušky v prohlížeči při šířce 360 pixelů. Ceny jsou vymyšlené.

| Výběr | Platba | Nastavení |
| --- | --- | --- |
| ![Čtyři velká tlačítka na úvodní obrazovce](obrazovky/prodej.png) | ![Ošetření za 800 Kč a volba platby](obrazovky/platba.png) | ![Změna cen, přehled dne, návod a větší písmo](obrazovky/nastaveni.png) |

1. Na odemčeném telefonu otevřete odkaz v Chromu. Vyberte svůj účet Google a klepněte na **Otevřít pokladnu**. V nabídce **Nastavení → Správa** zvolte **Přidat na plochu**. Pokud se tlačítko instalace nezobrazí, zkuste nabídku se třemi tečkami v Chromu.
2. Po spuštění pokladny stačí **služba → Hotově → Peníze jsem převzala**. Potvrďte až po převzetí peněz. Pro další výrobek ve stejném nákupu použijte **Přidat položku**. Pro výjimku zvolte **Jiná částka**, vyplňte název a cenu. Před platbou můžete zvolit **Upravit nebo dát slevu → Sleva**.
3. Při **QR platbě** ukažte kód. Až zákaznice zadá příkaz ve své bance, klepněte na **Platba zadána**. Příjem peněz ověřte ve své bance a označte v **Kontrola převodu**. Pokladna se do banky nepřihlašuje.
4. **EET potvrzeno** znamená, že úřad prodej přijal. Při čekání prodej neopakujte. Zapněte internet a otevřete znovu Salon. Při potížích jděte do **Pomoc** a zavolejte podpoře.

Na úvodní obrazovce jsou oblíbené položky a **Jiná částka**. Ostatní najdete pod **Další služby a produkty**. Pro větší text klepněte na **Nastavení → Větší písmo**. Pro trvalou změnu cen zvolte **Nastavení → Ceník**.

[Vytisknout tahák na jednu A4](salon-pokladna.pdf) · V telefonu ho najdete pod **Nastavení → Návod**. Návod v telefonu se přizpůsobí tomu, zda přijímáte QR platby.

[Společná zkouška na jejím telefonu a podmínky přechodu](testing.md) obsahuje osm úkolů pro obsluhu a kontrolní součty pro správce.

## Jak předat účtenku

1. Po prodeji klepněte na **Účtenka č. …**. Starší doklad otevřete v části **Účtenky**. Zkontrolujte položky a celkovou částku.
2. Pokud zákaznice chce PDF, klepněte na **Sdílet účtenku**. V nabídce telefonu vyberte třeba WhatsApp nebo Gmail.
3. Zkontrolujte příjemce a přílohu. Zprávu odešlete až ve vybrané aplikaci. Pro papírovou účtenku zvolte **Vytisknout**.

Když se místo sdílení nabízí **Uložit účtenku jako PDF**, klepněte na něj. Ve stažených souborech otevřete uloženou účtenku a zvolte **Sdílet**. Když se soubor nepodaří připravit, zkuste **Tisk nebo uložit PDF**. Zkontrolujte náhled.

Salon připraví na telefonu jen tuto účtenku. Příjemce si neukládá. Kopie může zůstat ve stažených souborech nebo v aplikaci, kterou jste vybrala. Po zrušení sdílení zůstane prodej uložený. Pokud si nejste jistá odesláním, zkontrolujte zprávy. **Prodej nezadávejte znovu.**

## Částka k zaplacení

U hotovosti vybírejte částku **Celkem** na obrazovce **Hotově**. Pokladna zaokrouhlí až celý nákup po slevách na nejbližší korunu, od 50 haléřů nahoru. Jedna položka za 99,50 Kč znamená 100 Kč v hotovosti. Dvě takové položky dohromady stojí 199 Kč. QR zachová částku na haléře. U hotovosti pod 50 haléřů nevznikne nulový prodej.

Rozdíl je vidět u platby i na účtence. V Excelu a CSV je ve sloupci **Zaokrouhlení Kč** a už je zahrnutý v celkové částce. V listu **Položky** má vlastní řádek. Doklad, denní součet i zpráva pro EET pracují se stejnou částkou. Vycházíme z [vysvětlení ČNB](https://www.cnb.cz/cs/casto-kladene-dotazy/Jak-postupovat-pri-zaokrouhlovani-po-ukonceni-platnosti-50halerovych-minci) a [příkladů Finanční správy na straně 11](https://eet.gov.cz/assets/cs/cmsmedia/pro-vyvojare/EET_popis_polozek_datove_zpravy.pdf#page=11).

Při vrácení vždy porovnejte náhled s tím, co skutečně vracíte. U více hotovostních vrácení pokladna počítá rozdíl mezi zaokrouhleným součtem vrácených položek a tím, co jste už vrátila. Z původních 199 Kč tak za první kus vrátíte 100 Kč a při stornu zbytku 99 Kč. Pokud částka nesedí, vraťte se před potvrzením zpět. Zvolte **Jiná částka** nebo zavolejte podpoře. Při přípravě ověřte s účetní i příklady oprav a dílčích vrácení.

## Před instalací

- **Vlastnice** zkontroluje v **DIS+ → Evidence tržeb → Správa evidenčních jednotek** správný salon a jeho číslo. Poznamenejte si soukromě EIČ s předponou CZ. Nezakládejte druhou jednotku pro stejný salon bez důvodu. [Postup Finanční správy](https://eet.gov.cz/cs/zacinam-s-eet/jak-zacit-evidovat)
- **Společně** ověřte jméno nebo název podnikatele, IČO, sídlo, skutečný ceník, nejvýše čtyři oblíbené položky a případný český účet. Aktuální rozsah je jeden neplátce DPH ve standardním režimu, vlastní služby a produkty, koruny, hotovost a osobní QR platby. Předem vyřešte případné poukazy, zálohy, spropitné, cizí tržby, platby na dálku nebo jiný režim s účetní. [Pravidla a výjimky](https://eet.gov.cz/cs/koho-se-eet-tyka/kdo-musi-evidovat-trzby)
- **Vlastnice** po souhlasu pořídí pro tuto aplikaci samostatný [pokladní certifikát](https://podpora.mojedane.gov.cz/cs/seznam-okruhu/elektronicka-evidence-trzeb-2-0/jak-vygeneruji-pokladni-certifikat-4766) v souboru PKCS#12. [MOJE eet](https://eet.gov.cz/cs/zacinam-s-eet/webova-aplikace-moje-eet) ponechte vlastní certifikát. Soubor a heslo uložte odděleně na chráněném místě. Nic z toho neposílejte do chatu.
- **Správce** připraví telefon se zámkem obrazovky, automatickým časem, aktuálním Chromem, dostupnými daty a jejím Google účtem. Po schválení nastavte jako jedinou obsluhu její přesnou adresu. Ověřte v Google Auth Platform publikum a případně seznam testovacích uživatelů. Využijte [přihlášení Google v Cloudflare Access](https://developers.cloudflare.com/cloudflare-one/integrations/identity-providers/google/). Na telefonu není potřeba správcovský přístup do Cloudflare.

## Rozhodněte, co připravujete

| Vydání | Oddělená adresa a data | Kdy a co smí odejít |
| --- | --- | --- |
| Vývojářská zkouška | Vlastní testovací adresa | Jen fiktivní příklady do Playgroundu |
| `rehearsal` | `zkouska-salon.` na vlastní doméně | Od 18. do 31. prosince 2026, pouze po schválení vlastnicí. Zkušební údaje s jejím certifikátem do skutečného systému |
| `live` | `pokladna-salon.` na vlastní doméně | Od 1. ledna 2027 po samostatném zapnutí. Pouze skutečné tržby |

Podle [oznámení Finanční správy](https://eet.gov.cz/cs/eet-2-0-je-ve-zkusebnim-provozu-dostupna-verejnost-1568) se ke zkušebním tržbám roku 2026 při řádném provozu nepřihlíží. Rozhoduje čas v Praze. Každé vydání má vlastní identitu, číslování, úložiště, frontu a obnovovací soubor. Ani po půlnoci se zkouška nepřepne. Staré zprávy nepřepisujte ani znovu neposílejte. Pokud se prosincová zkouška nestihne, po Novém roce nevytvářejte fiktivní tržby. Nechte MOJE eet v provozu do domluveného ověření a přechodu.

## Příprava na soukromém počítači správce

Použijte čistou ověřenou kopii této větve, chráněný disk, vlastní interaktivní terminál bez záznamu, Node 22.22.3 nebo novější a Python 3 s balíčkem `cryptography` dostupným v izolovaném režimu. Při použití virtuálního prostředí ho nejdřív aktivujte. Nepracujte v adresáři se soubory `.env` nebo `.dev.vars`. Soukromé soubory ukládejte mimo repozitář a sdílené složky. Pro soubor certifikátu nastavte práva 0600. Před zadáváním skutečných údajů dokončete místní testy s umělými daty.

```sh
python3 -I -c "import cryptography"
npm ci --ignore-scripts
npm run browsers
cd cloudflare
npm ci --ignore-scripts
npm run test:register
npm run test:register:phone
npm run register -- --help
```

Dál pracujte v adresáři `cloudflare`. Každý krok spouštějte jednotlivě. V příkazech níže je prosincová zkouška. Pro leden použijte místo `rehearsal` slovo `live` a vlastní nastavení. Pro přerušení před souhlasem stiskněte Ctrl+C. Citlivé údaje patří jen do skrytých výzev na vašem počítači.

### 1. Připravit nastavení a ověřit certifikát

`npm run register -- rehearsal prepare` funguje bez připojení. Ze stávajícího `~/.config/eet-salon/trial.json` převezme jen doménu a tým. Pokud soubor není, vyžádá si je. Dvakrát zadáte jedinou adresu Google a číslo jednotky, doplníte EIČ, údaje na účtence a případně účet. Bez účtu bude v nabídce jen hotovost. Program vytvoří nové označení pokladny. Nepřepisuje starší soubor.

Ceník je nepovinný. Můžete zadat celou cestu k soukromému souboru v UTF-8 bez záhlaví. Jeden řádek znamená jednu položku. Sloupce oddělte středníkem. Ukázka používá smyšlené ceny.

```text
služba;Masáž obličeje;350;ano
produkt;Krém;249,50;ne
```

Poslední sloupec vybírá oblíbené položky. Krátký seznam musí po převodu do JSON zabrat nejvýše 5 000 bajtů. Další položky doplňte v telefonu přes **Ceník**. Bez souboru začne ostrá pokladna s prázdným ceníkem a prosincová zkouška s ukázkovým. V prázdné pokladně stačí při přípravě zvolit **Přidat první službu**. Volba **Mezi oblíbené** je u první položky předem zaškrtnutá. Pro podobnou službu později klepněte na původní položku v ceníku a vyberte **Vytvořit kopii**.

Zvolte samostatné dlouhé heslo, nejméně 16 znaků. Potvrďte `ULOZIT`. Zkopírujte vzniklý šifrovaný `~/.config/eet-salon/rehearsal.owner` nebo `live.owner` na druhé chráněné místo. Heslo uschovejte zvlášť. Soubor nese obnovovací klíč, identitu, případný účet a počáteční ceník. Heslo ani soukromý klíč pokladního certifikátu neobsahuje. Bez správného souboru a hesla nejdou otevřít samostatné zálohy.

`npm run register -- rehearsal check` načte soubor `.p12` nebo `.pfx` a heslo v paměti. Ověří EIČ, klíč, vydavatele, platnost a aktuální veřejné seznamy zneplatnění. Stahuje veřejná data certifikačních autorit. Nehlásí tržbu a nemění Cloudflare. Pokud cokoli nesouhlasí, zkontrolujte původní údaje s vlastnicí. Neobcházejte ověření.

### 2. Nainstalovat se zastaveným odesíláním

Tento krok je až pro schválenou instalaci. Předem zkontrolujte [limity zvoleného tarifu](https://developers.cloudflare.com/workers/platform/limits/), používání SQLite Durable Objects, dostupnost adresy a správnou zónu. Přidání placených služeb řešte samostatně. Místní testy neměří skutečnou latenci ani limity Cloudflare.

`npm run register -- rehearsal install` zopakuje místní kontrolu. Použijte krátkodobý token omezený na správný účet a zónu. Podle nabídnuté šablony ověřte práva pro správu Access Apps and Policies a Workers Scripts a čtení nastavení týmu, zóny, DNS a Workers Routes. Po dokončení práce token zrušte. Nezadávejte heslo ke Googlu ani OAuth tajemství. Po potvrzení `INSTALOVAT` se vytvoří samostatný přístup, Worker a chráněná adresa. První verze nemá použitelný podpisový klíč.

`npm run register -- rehearsal status` čte nastavení a kontroluje anonymní přesměrování na Access. Ověří adresu, jediný povolený Google účet, jméno služby a vazbu na soubor správce. Samotné názvy nastavení nedokazují, že funguje odesílání. Při přerušení instalace ověřte na panelu Cloudflare, které části už vznikly. Nepřidávejte ručně veřejnou cestu ani nemažte úložiště.

### 3. Zkontrolovat vše společně na jejím telefonu

- První **Otevřít pokladnu** proveďte v běžném Chromu na jejím telefonu. Tím se spáruje tento profil prohlížeče. Nepoužívejte k prvnímu otevření jiný přístroj ani anonymní okno. Ověřte zamítnutí jiného účtu, nové otevření přes Google a návrat po odhlášení. Odhlášení může ukončit další relace stejného týmu. Google zůstává přihlášený.
- V **Příprava pokladny** společně ověřte ceník a **Údaje na účtence**. U QR zvolte **Zkontrolovat QR kód**, porovnejte v bankovní aplikaci na druhém zařízení účet a 1 Kč a platbu zrušte. Zobrazení kódu nic neposílá do EET. Uložte správnou ikonu na plochu a zkontrolujte, že vede do stejného profilu.
- Zkuste zvětšení písma, TalkBack, návrat z bankovní aplikace a tisk nebo uložení PDF na jejím telefonu. Ověřte zálohu postupem níže. Zkontrolujte, že v dosavadní aplikaci nic nečeká. Nechte ji vlastními slovy vysvětlit, kdy má potvrdit hotovost a kdy QR. Trénujte pouze ve zkoušce.

### 4. Ověřit formát, teprve poté samostatně povolit provoz

Tento krok vyžaduje přítomnost a výslovný souhlas vlastnice. Předem ověřte zdroj nasazené verze a [aktuální pravidla a certifikáty](https://eet.gov.cz/cs/pro-vyvojare/dokumenty-ke-stazeni). Kdo smí upravovat Worker, může ovlivnit i použití jeho klíče. Přístup správce zabezpečte vícefaktorovým přihlášením.

1. `npm run register -- rehearsal enable` nejprve ověří instalaci a certifikát. Souhlas `OVERIT FORMAT` odešle **z počítače správce** podepsanou zprávu na 1 Kč s příznakem `overeni=true` do skutečného rozhraní. Úspěch má kód 0. Tím se žádná tržba nezaregistruje. Zde můžete skončit. [Popis rozhraní](https://eet.gov.cz/assets/cs/cmsmedia/pro-vyvojare/EET_popis_rozhrani_v1.2b_EN.pdf)
2. Až po další výzvě a kontrole všech údajů povolí `SPUSTIT ZKOUSKU` prosincový provoz. V lednovém vydání je samostatná volba `SPUSTIT EET`. Zpřístupní soukromý klíč kódu Workeru přes [Cloudflare Secrets](https://developers.cloudflare.com/workers/configuration/secrets/). Čekající záznamy se po obnovení mohou odeslat. V telefonu otevřete pokladnu znovu.
3. V prosincové zkoušce zadejte se souhlasem vlastnice jednu rozpoznatelnou fiktivní tržbu. Ověřte potvrzení úřadem, kód POK v exportu a **DIS+ → Evidence tržeb → Součty** do půl dne. Ověřte i opravu a součty. Při rozdílu zastavte přechod a vyjasněte příčinu. Před koncem prosince vyřešte frontu, stáhněte zálohu a zkoušku pozastavte.
4. Samostatnou ostrou verzi po schválení kontrolujte na první skutečné tržbě. Potvrzení formátu na počítači neověřuje spojení Workeru, platbu ani výsledek tržby. Nezadávejte znovu tutéž platbu do MOJE eet. Ověřte přijetí u úřadu i výsledek v součtech. Ponechte domluvenou záložní cestu pro další nové prodeje.

## Každodenní provoz a pomoc

Při převzetí peněz nebo dřívějším zadání platebního příkazu potvrďte hned. Večerní přehled slouží ke kontrole. Při skutečném překročení odezvy obnovte přenos bez zbytečného odkladu, nejpozději do 48 hodin od tržby. [Zákon č. 180/2026 Sb., § 16 až 20](https://eet.gov.cz/assets/cs/cmsmedia/pro-vyvojare/Uplne_zneni_Zakon_o_EET.pdf#page=8) a [praktické informace](https://eet.gov.cz/cs/zacinam-s-eet/prakticke-informace)

| Co se stalo | Co udělat |
| --- | --- |
| Chybná cena před potvrzením | **Upravit prodej**. Rozdělaný nákup lze změnit nebo zrušit. |
| Neuloženo před platbou | Peníze zatím nevybírejte. Klepněte na **Zkusit uložit** a počkejte na obrazovku s pokyny k platbě. |
| Prodej nebo oprava se neuložily po potvrzení | **Nezavírejte Salon.** Klepněte na **Zkusit uložit**. Peníze znovu nevybírejte ani nevracejte. Pokud se telefon vypnul a po otevření se vrátí stejná výzva se správnou částkou, použijte **Zkusit uložit**. Při potížích zavolejte podpoře. |
| Po otevření vidíte **Rozdělaný prodej** a otázku na platbu | Zkontrolujte, co se stalo před přerušením. Otázka se vrátí i po návštěvě části **Účtenky** nebo nápovědy. Pokračujte jen tehdy, když zákaznice určitě nezaplatila ani nezadala příkaz. Jinak zavolejte podpoře a společně ověřte poslední doklad i platbu. |
| Chybná cena po potvrzení | **Účtenky → účtenka → Opravit nebo zrušit → Opravit cenu**. Vznikne záporné storno a správná tržba. Při skutečném částečném vrácení použijte jen **Vrátit část**. Peníze se nevracejí automaticky. [Pravidla oprav](https://eet.gov.cz/cs/zacinam-s-eet/chyby-a-jejich-reseni) |
| EET čeká | Připojte stejný telefon, otevřete Salon a počkejte na výsledek. Zvolte **Pomoc → Zkusit spojení znovu**, pokud je k dispozici. Bez spojení s Workerem je prodej pouze v telefonu. Nezavírejte ho, nemažte data ani jej nezadávejte pod novým číslem. |
| Pokladna je pozastavená nebo potřebuje obnovu | Peníze nevybírejte ani nevracejte. Pokud už k platbě došlo, nic neopakujte. Zavolejte podpoře a ověřte, co se uložilo. |
| **Pokladna potřebuje kontrolu.** | Prodej neopakujte, nic nemažte a zavolejte podpoře. Přečtěte zprávu. Zachovejte telefon i kopie dokladů. Před dalším použitím musí správce ověřit, že historie, částky, ceník, kontroly převodů a stav odeslání souhlasí. |
| Odmítnutí nebo varování | Hned zavolejte podpoře. Sdělte číslo, stav a kód v části **Pomoc**. Odmítnuté záznamy jsou nahoře, další zobrazíte volbou **Ukázat další záznamy**. U odmítnutí ověřte příčinu s úřadem. Po nápravě lze obnovit stejný odmítnutý záznam. Přijatou tržbu s varováním neposílejte znovu. |
| Zákaznice chce doklad | Zkontrolujte prodejce, IČO, sídlo, datum, položky a cenu. [Předejte PDF nebo výtisk](#jak-předat-účtenku). [ČOI o dokladu](https://coi.gov.cz/faq/d-musi-mi-podnikatel-vystavit-doklad-o-poskytnuti-sluzby-2/) |
| Účetní chce výpis | **Nastavení → Správa → Export pro účetní**. Vyberte období. Excel obsahuje položky, platby, součty, kontroly převodů a stav EET. CSV obsahuje řádky plateb. Jde o podklady pro účetní. Samotné stažení nepodává přiznání. |

Bez internetu lze znovu otevřít jen dříve připojenou pokladnu s dosud platnou relací. Přesný konec vidíte v **Nastavení → Správa**. Délku relace určuje nastavení Access. Po vypršení nebo odhlášení je třeba internet. Záznam přijatý Workerem opakuje server samostatně i po zavření telefonu. Záznam pouze v telefonu vyžaduje jeho opětovné otevření. Nečekejte na varování po 24 hodinách. Při nejasnostech hned porovnejte přehled, stav na pokladně a DIS+.

### Co lze sdílet s podporou

Otevřete **Pomoc → Sdílet hlášení**. Náhled obsahuje verzi aplikace, stav spojení, kódy chyb a nejvýše dvacet posledních kroků z poslední hodiny v otevřené aplikaci. Pokud telefon nabízí **Vybrat příjemce**, zvolte aplikaci a ověřte, že píšete podpoře. **Kopírovat údaje** vloží do schránky jen tento náhled. Předání je na vás. Částky, účtenky, název služby, osobní údaje, daňové kódy ani účet v něm nejsou. Při zavření stránky se seznam kroků ztratí. Nesdílejte snímky celé obrazovky s tržbami.

Kód s písmenem E označuje chybu. U E4 zkontrolujte s vlastníkem certifikát a podpis. E3 vyžaduje kontrolu formátu zprávy. E-1 je pokyn k pozdějšímu opakování, o které se pokladna postará. W označuje upozornění. Při W4 nebo W5 ověřte hodiny a čas prodeje, při W6 ověřte jednotku. Už přijatou tržbu neopakujte. [Číselník Finanční správy, oddíly 3.4.4 a 3.5.4](https://eet.gov.cz/assets/cs/cmsmedia/pro-vyvojare/EET_popis_rozhrani_v1.2b_EN.pdf#page=30)

## Záloha, výměna a nouzové zastavení

- **Kopie mimo službu**. Po práci se připojte a v **Nastavení → Správa → Záloha dat** stáhněte soubor `.salon`. Uložte ho mimo telefon a Cloudflare na chráněné místo. Zálohujte pravidelně a před každou změnou. Soubor nese záznamy, výsledky EET v době stažení, ceník a ruční kontroly. Rozpracovaný prodej zůstává na telefonu. Prodeje čekající jen v telefonu brání stažení. Stav neuzavřených hlášení znovu zkontrolujte po spojení.
- **Ověření čitelnosti**. Na soukromém počítači spusťte `npm run register -- live recover` pro odpovídající verzi. Potřebujete soubor `.owner`, jeho heslo a staženou kopii. Výstupem je nový čitelný Excel ve složce `~/.config/eet-salon/recovery/` s přístupem jen pro vlastníka. Porovnejte počet tržeb, poslední číslo, POK, součet a ceník. Chraňte Excel před zveřejněním. Obnova z kopie nikdy neodesílá tržby, nepřepisuje server ani nezakládá novou číselnou řadu.
- **Pozastavení**. `npm run register -- live pause` s potvrzením `POZASTAVIT` uzavře odesílání a odstraní podpisový klíč z nové aktivní verze. Ověřte pozastavení na připojeném telefonu. Rozpracovaná žádost může ještě doběhnout. Ověřte její stav. Předchozí verze mohou stále obsahovat původní nastavení. Při podezření na zneužití bezodkladně řešte s vlastnicí oznámení správci daně a zneplatnění certifikátu podle [§ 14](https://eet.gov.cz/assets/cs/cmsmedia/pro-vyvojare/Uplne_zneni_Zakon_o_EET.pdf#page=8).
- **Ztráta nebo výměna telefonu**. Ztracený telefon nejdřív zablokujte a odvolejte relace Google i Access. Zastavte prodeje v této aplikaci. Offline kopii nelze na dálku spolehlivě vymazat. U plánované výměny dořešte předem vše čekající a ověřte kopii. Projděte s vlastnicí i případné tržby, které nedorazily na server. `npm run register -- live replace` po `NOVY TELEFON` uloží do souboru správce informaci o zahájené výměně. Pokladnu pozastaví a po potvrzení změny zapíše nové číslo zařízení. Při přerušení spusťte `status`. Pokud hlásí nedokončenou výměnu, použijte `replace` se stejným souborem. Tím zopakujete změnu se stejným číslem. Do dokončení nelze použít `enable`. Po dokončení už `replace` neopakujte. Aktualizujte chráněnou kopii souboru `.owner`. Na novém telefonu otevřete stejnou adresu týmž účtem. Historie, ceník a kontroly se načtou ze serveru bez opakování tržeb. Porovnejte je s kopiemi a ověřte odmítnutí starého zařízení. Teprve poté obnovte provoz přes `enable`.
- **Obnova certifikátu**. Platnost sleduje správce. Telefon upozorní v posledních 30 dnech. S předstihem obstarejte nový samostatný certifikát pro stejné EIČ. Použijte původní soubor `.owner`, příkazy `check`, `status` a řízený `enable`. Ověřte novou platnost v části **Pomoc**. Identita, historie a číslování zůstávají. Při změně účtu, podnikatele nebo jednotky postup nejprve projděte s vlastníkem, nepřepisujte údaje ručně v nasazené službě.
- **Porucha serveru nebo návrat na předchozí verzi**. Pozastavte odesílání a oddělte nejisté transakce. Zajistěte data před změnou. [Možnost obnovy SQLite v Cloudflare](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/) řešte s přístupem správce, se zastavenou frontou a zachovanou identitou objektu. Nepřepínejte slepě starou verzi ani neobnovujte starou databázi do běžící pokladny. Mohla by znovu odeslat tržby nebo vrátit odvolaný přístup. Před povolením ověřte úplnost a pořadí proti telefonu, nezávislé kopii a DIS+. Nejasné případy řešte s úřadem.

## Co ověřuje místní test

V [postupu pro ověření](testing.md) najdete příkazy a očekávané částky. Při čtení potvrzení telefon kontroluje i obsah účtenky. Před odesláním a každým opakováním server porovná údaje ve frontě s původním dokladem. Neshodný záznam neodešle. Jiné nezávislé záznamy, které již přijal, může dokončit. Dokud se rozdíl neobjasní, nezkoušejte měnit číslování ani zakládat novou pokladnu.

Pokud se potvrzený prodej nebo oprava neuloží do IndexedDB, pokladna se pokusí v místním úložišti ponechat údaje k opakování. Patří k nim číslo, čas, verze dat a u opravy i nezbytné částky. Při otevření porovná původní doklad s pokynem. Tlačítko **Zkusit uložit** zachová původní čas i částku. Samotné otevření nezaloží žádný nový prodej. Když selžou obě úložiště, může být pokyn pouze v otevřené stránce. Proto ji nezavírejte, dokud není výsledek jasný.

Testy sestaví obě verze, spustí je pouze lokálně, vytvoří vlastní krátkodobé zkušební certifikáty, simulují Google, síť, hodiny a úřad a kontrolují podepsané odpovědi. Ověřují výpadek, zamítnutí, opravu ceny, oddělení telefonu, stažení a kontrolu zálohy i výměnu přístroje. Nikdo tím nezapíná skutečnou pokladnu.

Zařízení používá IndexedDB a místní nastavení v chráněném profilu Chromu. Přístup k odemčenému telefonu může zpřístupnit jeho data. Chraňte ho. Na serveru jsou řádky účtenek a ceník navíc šifrované. Částka, čas, vazby oprav a výsledek hlášení musí být dostupné serverové frontě. Prodeje a citlivé údaje nepatří do diagnostických výpisů, chatu ani do Gitu. Server nevyžaduje údaje zákaznic. V této verzi není vzdálený účet podpory. Náhled technických údajů zůstává na zařízení, dokud ho obsluha sama nepředá.

Před skutečným použitím zbývá ověřit účty, oprávnění, aktuální certifikáty a veřejné seznamy, přístup Workeru k úřadu, délku odezvy, skutečné součty v DIS+, chování při vypršení přihlášení a použitelnost na jejím zařízení. [Technická a právní východiska](eet.md) · [Kroky pro místní testování](testing.md#jak-správce-zopakuje-místní-testy)
