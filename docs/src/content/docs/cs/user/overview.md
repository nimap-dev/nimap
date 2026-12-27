---
title: Uživatelská příručka
description: Jak v nimapu pracovat s lokalitami, budovami a zařízeními.
sidebar:
  label: Přehled
  order: 1
---

nimap eviduje, kde vaše síť je a z čeho se skládá. Vše, co zapíšete, má stav životního cyklu, takže věci můžete vyřadit, místo abyste je mazali.

## Zařízení

Evidence zařízení jde od obecného ke konkrétnímu:

1. [Výrobci](../manufacturers/): firmy, jejichž produkty používáte.
2. [Modely zařízení](../device-models/): produkty s typem, rozměry, napájením a PoE.
3. [Zařízení](../devices/): jednotlivé kusy, každý s krátkým kódem, třeba `SW-001`.

Začněte výrobcem, pak přidejte model a nakonec zařízení. Zařízení, které nemá smysl katalogizovat, může model vynechat a mít jen typ.

S vytištěnými [QR štítky](../qr-labels/) se od zařízení, před kterým stojíte, dostanete telefonem k jeho záznamu.

## Síť

[Podsítě](../subnets/) evidují vaše sítě IPv4 a IPv6, vnořené podle prefixů, s bránou, DHCP rozsahem, rezervovanými bloky a obsazeností. Každá může být na [VLAN](../vlans/). Management IP zařízení se ke své podsíti přiřadí sama.

## Mapa, lokality a budovy

Mapa ukazuje vaše lokality a budovy. Můžete kreslit jejich obrysy, vyhledávat je a přikládat k nim soubory.

Budova má podlaží a podlaží má místnosti. Půdorys nahrajete jako obrázek, PDF nebo výkres SVG či DXF, usadíte ho na mapu a umístíte na něj zařízení. Z výkresu DXF jdou naimportovat i místnosti. Zařízení, která nejsou na žádném podlaží, mohou být v logickém umístění, třeba ve skladu nebo v servisu.

Tato část příručky se ještě připravuje.

## Role

Co můžete dělat, záleží na vaší roli:

| Role | Může |
|---|---|
| Čtenář | vše prohlížet |
| Editor | navíc vytvářet, upravovat a mazat záznamy |
| Správce | navíc spravovat uživatele a prohlížet seznam všech změn a [bezpečnostní audit](../../admin/security-audit/) |

Vlastní jméno, heslo, jazyk, motiv, časové pásmo a formát data najdete u svého účtu v uživatelském menu. Tam také vytvoříte [API klíče](../api-keys/) pro skripty a další nástroje.
