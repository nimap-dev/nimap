---
title: VLAN
description: Evidujte VLAN s jejich ID, názvem a účelem.
sidebar:
  order: 5
---

VLAN je v nimapu samostatný záznam, ne jen číslo u portu. Říká, k čemu VLAN slouží a které podsítě na ní jsou.

Seznam otevřete v postranním panelu pod **Síť → VLAN**. Prohlížet VLAN může každý, kdo se přihlásí. Vytvářet, upravovat a mazat je může editor nebo administrátor.

VLAN jsou společné pro celou instanci. Nevážou se k lokalitě.

## Údaje

| Pole | Význam |
|---|---|
| VLAN ID | Povinné. Číslo od 1 do 4094, jedinečné v instanci. |
| Název | Povinný. Krátký název, třeba `management` nebo `hoste`. |
| Popis | K čemu VLAN slouží, kdo ji používá. |

Na detailu VLAN je seznam [podsítí](../subnets/), které na ní jsou. Podsíť na VLAN zařadíte ve formuláři podsítě.

## Seznam

Seznam ukazuje VLAN ID, název, popis, počet podsítí, stav a poslední změnu, seřazené podle VLAN ID. Výchozí seznam ukazuje plánované a aktivní VLAN. Vyřazené a archivované přidáte filtrem stavu.

## Vyřazení a mazání

Když se VLAN přestane používat, nastavte na jejím detailu stav **Vyřazeno** nebo **Archivováno**. Zůstane v evidenci a jen zmizí z výchozího seznamu.

VLAN mažte jen kvůli opravě chyby, třeba duplicity. Dokud je na VLAN nějaká podsíť, smazat ji nejde.
