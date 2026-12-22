# Ověření pokladny před předáním

**Skutečné tržby zatím patří do MOJE eet.** Na soukromé adrese běží vývojářská zkouška. Pokladnu pro salon ověřujeme zvlášť. Úspěch místních testů sám o sobě nestačí k přechodu.

## Společná zkouška na jejím telefonu

Správce připraví telefon a vybere s vlastnicí správnou verzi podle [návodu k předání](register.md). Pro nácvik použijte **Nanečisto**. Následující úkoly zkuste bez napovídání. Pokud se obsluha zastaví, zapište přesné místo a její vlastní slova. Není potřeba fotit účtenky.

1. **„Zákaznice chce ošetření a platí hotově.“** Dokáže sama vybrat službu, zkontrolovat částku a najít poslední účtenku?
2. **„Přidejte dva krémy a dejte slevu.“** Dokáže upravit množství a poznat, kolik vybírá za celý nákup? Příští zákaznice má dostat původní cenu.
3. **„Dnes jste udělala něco mimo ceník.“** Najde **Jiná částka**, vyplní název a cenu a zvládne se před zaplacením vrátit?
4. **„Na poslední účtence je špatná cena.“** Najde původní doklad v části **Účtenky**, opraví cenu a rozpozná původní prodej, storno a opravu?
5. **„Vypadlo připojení. Co uděláte?“** Ukažte čekající záznam v nácviku. Důležité je vědět, že peníze ani prodej se neopakují. Při chybě ukládání po platbě stránku nezavírat a zavolat podpoře.
6. **„Písmo je malé. Jak ho zvětšíte?“** Ověřte, že sama najde **Nastavení → Větší písmo**, vrátí se k prodeji a přečte výsledek i po dalším otevření.
7. **„Jak byste zavolala podpoře?“** V soukromé zkoušce ověřte číslo v telefonu a vraťte se bez volání. Zkuste i náhled hlášení. Zrušte výběr příjemce a ověřte, že se nic neodeslalo.
8. **„Kde najdete včerejší účtenku?“** Zkuste najít prodej podle času a částky přes **Starší účtenky**. Otevřete jej, najděte **Opravit nebo zrušit** a vraťte se beze změny.

V nácviku jsou částky cvičné. Kód pro banku a hotovostní zaokrouhlení kontrolujte zvlášť v připravené pokladně. Na ostré adrese nezadávejte zkušební prodeje.

## Podmínky přechodu

| Ověřit s vlastnicí | Co musí sedět |
| --- | --- |
| Telefon | Čitelné písmo, ovládání jednou rukou, TalkBack, návrat z jiné aplikace, zamknutí telefonu a spuštění z plochy. Při přerušení se nesmí ztratit už uložený prodej. |
| Přístup | Její Google účet projde. Nepovolený účet se dovnitř nedostane. Odhlášení, vypršení přihlášení a návrat zachovají uložené doklady. |
| Účtenka a ceník | Správný prodávající, údaje, skutečné ceny a oblíbené položky. S účetní projít hotovostní zaokrouhlení, opravu, dílčí vrácení a součty v Excelu. |
| Sdílení účtenky | U cvičné účtenky zvolit **Sdílet účtenku** a nabídku zavřít. Otevřít znovu a se souhlasem obsluhy ověřit přílohu v rozepsané zprávě pro sebe. Zkontrolovat označení zkoušky, češtinu, datum, položky a celkovou cenu. Zprávu zahodit. V části **Účtenky** musí zůstat stejný počet dokladů. Vyzkoušet i tisk a uložení PDF. |
| QR, pokud ho chce | Při kontrole účtu načíst kód, v bance porovnat účet a 1 Kč a platbu zrušit. Načtení kódu ani potvrzení EET nedokládá přijetí peněz. |
| Vlastní záloha | Mimo telefon uchovat zamčenou kopii a odděleně přístup k obnově. Zkusit obnovu do nového Excelu a porovnat poslední číslo, počet dokladů, součet i ceník. |
| Úřad | Ověřit provozovnu, schválenou jednotku, samostatný certifikát a připojení. Pouze se souhlasem vlastnice provést oddělenou zkoušku podle [postupu pro příslušné období](register.md#rozhodněte-co-připravujete). Porovnat POK, opravu a součty v DIS+. |

Přechod schvalte samostatně až po vyřešení rozdílů. Každou skutečnou tržbu zaevidujte jen jednou. Při nejasném výsledku nejprve porovnejte telefon, poslední kopii a údaje v DIS+. Zachovejte původní data.

## Jak správce zopakuje místní testy

Po [instalaci závislostí](../README.md) v hlavní složce i v `cloudflare/` a přípravě prohlížečů spusťte z hlavní složky následující příkazy. První vypíše plán, druhý provede kontroly v Chromiu i WebKitu.

```sh
npm run test:release -- --list --webkit
npm run test:release -- --webkit
```

Bez `--webkit` se mobilní scénáře spustí jen v Chromiu. S volbou `--site` se ověří místně uložená adresa v simulovaném Workeru. Kroky se zastaví při první chybě. Po opravě zopakujte dotčený scénář a celou sadu. Poznamenejte si revizi Gitu, zařízení, prohlížeč, výsledek a zbývající kontroly.

Sada používá jen místní servery, dočasné databáze, fiktivní údaje, náhradní přihlášení a simulátor úřadu. Zahrnuje výpočty a úložiště, obnovu ze zálohy, instalovatelnost, mobilní zobrazení, přístupnost, oddělení obou období a chování při výpadcích. Příprava Workerů používá `--dry-run`. Příkazy pro skutečné nasazení a volání vývojářského Playgroundu jsou mimo tuto sadu.

Automatické testy zachytí přílohu ještě před nabídkou telefonu. Příjemce nevybírají. Vlastní nabídku Androidu a návrat z poštovní aplikace je potřeba ověřit na jejím zařízení. Při zkoušce nikomu neposílejte skutečný doklad.

### Kontrolní nákup a opravy

Scénář `--money` začíná prázdnou pokladnou. Dvojí klepnutí, ztracená odpověď, obnova spojení ani opakování neúspěšného uložení nesmí přidat řádek navíc. Po přerušení při vybírání peněz se v ostré verzi nejdřív ověřuje, zda už zákaznice zaplatila. Po chybě zápisu se má po otevření vrátit nabídka uložit stejný prodej, opravu nebo vrácení bez další výzvy k zaplacení.

| Doklady | Událost | Změny v Kč |
| --- | --- | ---: |
| 1–2 | Dvě zákaznice za stejnou cenu | +800 a +800 |
| 3–4 | Storno druhého prodeje a oprava ceny na 799,49 Kč v hotovosti | −800 a +799 |
| 5 | Ošetření a dva krémy po slevě 19,99 Kč za kus přes QR | +1 260,02 |
| 6–7 | Vrácení jednoho krému a storno zbytku | −230,02 a −1 030 |
| 8 | Opravený prodej přes QR se slevou 25 Kč za každý krém | +1 250 |
| 9–11 | Dvě masky po 99,50 Kč v hotovosti a postupné vrácení obou | +199, −100 a −99 |

Výsledek je **2 849 Kč**, z toho **1 599 Kč hotově** a **1 250 Kč přes QR**. Dva převody stále čekají na ruční kontrolu. U každého řádku CSV se kontroluje částka, zaokrouhlení a jeho vlastní potvrzení. [Jak se počítá hotovost](register.md#částka-k-zaplacení)

Po kontrole prvních jedenácti dokladů přibude dvanáctý prodej za 800 Kč. Musí dojít na server i při výpadku kontroly staršího záznamu. Nápověda zpřístupní všech dvanáct případů. Při novém odmítnutí ukáže jeho kód a postup. Pokud se z místní historie ztratí ruční kontrola převodu, pokladna se zastaví i při shodě počtu dokladů.

### Přerušení a přístupnost

- V telefonu s TalkBackem ověřte částku 99,50 Kč. Při volbě hotovosti má zaznít 100 Kč, po návratu a při volbě QR opět 99,50 Kč. Po odebrání položky má být vybrán součet. Přesvědčte se i o srozumitelnosti názvu a počtu kusů.
- Při úpravě názvu v ceníku přejde klávesa Enter na cenu. Uloží až Enter v ceně nebo tlačítko **Uložit**.
- Obnovte rozdělanou platbu, otevřete **Účtenky** a vraťte se. Vyzkoušejte tlačítko Zpět i návrat přes Prodej. Bez výslovného rozhodnutí se nesmí ukázat druhá výzva k placení ani platební QR.
- Místní simulátor kontroluje pozastavení při výběru hotovosti, vrácení během pauzy, konec platnosti při stornu a výpadek po přihlášení. Zvlášť ověřuje zálohu s 12 001 kontrolami převodů, přenášenými nejvýše po tisíci.
- U dvou stejných QR plateb dvakrát rychle klepněte na potvrzení. Musí zůstat otevřený výsledek jednoho prodeje. Po ověření první platby a opětovném otevření čeká na kontrolu jen druhá.
- V místní databázi zkoušíme i 60 001 ručních kontrol jediného převodu. Každý dokončený tisíc má vlastní šifrovaný řádek. Při chybě zápisu musí zůstat původní historie čitelná a úplná. Chybějící část musí zastavit obnovu. Tato zkouška neměří rychlost telefonu.

### Dvě různé zkoušky celého roku

- **Účetní kontrola** v `test:money` vychází z fiktivních objednávek. Nezávislý výpočet v Pythonu porovná 3 272 dokladů s databází, XML, částkami v QR, denními součty, CSV a Excelem obnoveným ze zálohy. Zahrnuje změny času, přelom roku a přestupný den. Očekávaný čistý součet je 5 100 384,03 Kč. Záměrná chyba o jeden haléř musí být odhalena.
- **Zkouška telefonu** v `--volume` vloží do místního profilu 3 000 cvičných dokladů za 250 pracovních dnů. Po odpojení a dvou otevřeních musí zůstat jediný nový prodej, 3 001 řádků plateb, 251 dnů a 996 ručních kontrol v Excelu. Součet je 1 700 300 Kč. Tato zkouška nic neodesílá.
