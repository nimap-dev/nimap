---
title: QR štítky
description: Tisk štítků s QR kódem a krátkým kódem a jejich skenování.
sidebar:
  order: 5
---

QR štítek spojuje zařízení, před kterým stojíte, s jeho záznamem v nimapu. Je na něm QR kód, název zařízení, jeho krátký kód a [inventární číslo](../devices/#inventární-čísla). Naskenováním QR kódu se zařízení otevře.

Tisknout a skenovat štítky může každý přihlášený uživatel. Tisk na zařízení nic nemění, ani pole **Fyzický štítek**.

## Tisk

- **Jedno zařízení:** otevřete ho a nahoře zvolte ikonu tiskárny.
- **Více zařízení:** zaškrtněte je v seznamu zařízení a zvolte **Tisk QR štítků**. Políčko v záhlaví tabulky zaškrtne všechna zařízení, která odpovídají hledání a filtrům, na všech stránkách. Najednou jde vytisknout nejvýše 500 štítků.

Pak vyberte, na co tisknete:

- **Štítkovač.** Vyberte rozměr štítku, nebo zadejte vlastní, od 20 × 12 mm do 150 × 100 mm. PDF má pro každý štítek jednu stránku.
- **Arch A4.** Vyberte arch samolepicích etiket. U načatého archu klikněte na obrázku na první volnou etiketu.

| Arch | Rozměr etikety |
|---|---|
| 3 × 8 | 70 × 37 mm |
| 3 × 7 | 63,5 × 38,1 mm |
| 2 × 7 | 99,1 × 38,1 mm |
| 4 × 10 | 48,5 × 25,4 mm |
| 5 × 13 | 38,1 × 21,2 mm |

PDF se otevře v nové kartě. Tiskněte ho ve **skutečné velikosti, 100 %**, bez přizpůsobení stránce, jinak štítky nebudou sedět. Nejdřív zkuste obyčejný papír a přiložte ho k archu.

Rozměr nebo arch si nimap v prohlížeči pamatuje pro příště.

Dlouhý název se zmenší, zalomí a nakonec zkrátí, pokud se stále nevejde. Krátký kód a inventární číslo se tisknou vždy celé. Když je štítek na čitelný QR kód moc malý, nimap to oznámí a je potřeba větší.

Pokud nimap napíše, že server nezná svou veřejnou adresu, musí správce nastavit [`SERVICE_BASE_URL`](../../reference/configuration/#service_base_url).

## Skenování

**Fotoaparátem telefonu.** Namiřte ho na štítek a otevřete odkaz. Otevře se ve výchozím prohlížeči telefonu. Pokud v něm nejste přihlášení, nimap vás nejdřív vyzve k přihlášení a pak zařízení ukáže.

**V nimapu.** V navigaci zvolte **Skenovat** a namiřte kameru na štítek. Zařízení se otevře samo. Kamera potřebuje HTTPS a vaše povolení.

**Ručně.** Když je QR kód poškozený nebo na něj nedosáhnete, zvolte **Skenovat** a opište ze štítku kód, třeba `SW-001`, nebo inventární číslo, třeba `INV-000042`. Na velikosti písmen nezáleží. Najdou se i vyřazená a archivovaná zařízení. Ve stejném poli funguje i ruční čtečka, která načtený text napíše.

## Když se něco změní

Štítek funguje dál, i když zařízení přejmenujete, přesunete nebo mu změníte kód, model či typ. QR kód vede na samotný záznam. Inventární číslo se nikdy nemění. Vytištěný název a kód zůstanou původní, takže pokud už nesedí, vytiskněte nový štítek.

Po smazání zařízení vede štítek na stránku s informací, že zařízení neexistuje.
