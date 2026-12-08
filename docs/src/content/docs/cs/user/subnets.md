---
title: Podsítě
description: Mějte přehled o podsítích, k čemu slouží, co na nich je a co je volné.
sidebar:
  order: 6
---

Podsíť eviduje síť IPv4 nebo IPv6: k čemu slouží, na které VLAN je, její bránu a DHCP rozsah a které adresy jsou obsazené. nimap adresy nepřiděluje a neřídí DHCP ani DNS. Jen je eviduje.

Podsítě otevřete v postranním panelu pod **Síť → Podsítě**. Prohlížet je může každý, kdo se přihlásí. Vytvářet, upravovat a mazat je může editor nebo administrátor.

## Údaje

| Pole | Význam |
|---|---|
| Síť | Povinná. Síť v zápisu CIDR, třeba `10.20.0.0/24` nebo `2001:db8::/48`. Jedinečná v instanci. |
| Název, účel | Nepovinné, třeba `kancelář` a `tiskárny`. |
| Popis | Cokoli dalšího, co stojí za zmínku. |
| VLAN | [VLAN](../vlans/), na které podsíť je. |
| Lokace nebo budova | Kde se podsíť používá, pokud patří k jednomu místu. |
| Brána | Jedna adresa uvnitř podsítě. |
| DHCP rozsah | První a poslední adresa, kterou DHCP server přiděluje. |
| Rezervované bloky | Rozsahy držené volné pro nějaký účel, třeba tiskárny. Jedna adresa je blok se stejnou první a poslední adresou. Bloky se nesmí překrývat. |

Když zadáte adresu s nastavenými bity hosta, třeba `10.20.0.5/24`, uloží se jako síť `10.20.0.0/24`. Formulář ukáže, co se uloží.

Brána, DHCP rozsah i rezervované bloky musí ležet uvnitř podsítě. V podsíti IPv4 do `/30` nejde použít adresu sítě ani broadcast.

## Hierarchie

Podsítě se do sebe vnořují podle svých sítí: `10.20.1.0/24` a `10.20.2.0/24` leží uvnitř `10.20.0.0/16`. Nadřazenou podsíť nevybíráte, nimap ji odvodí ze sítí. Seznam ukazuje podsítě jako strom, který jde sbalit.

Stejnou síť nejde zapsat dvakrát. Dvě sítě se buď vnořují, nebo se vůbec nepřekrývají, takže je vždy jasné, do které podsítě adresa patří.

## Adresy zařízení

Management IP zařízení patří do nejmenší podsítě, která ji obsahuje. Nezadáváte ji podruhé: detail zařízení ukáže jeho podsíť a VLAN podsítě a záložka **Adresy** na podsíti zařízení vypíše.

Adresu obsazují jen plánovaná a aktivní zařízení.

Zařízení, jejichž management IP nespadá do žádné evidované podsítě, jsou pod stromem v seznamu **Adresy mimo evidované podsítě**.

## Obsazenost

Každá podsíť ukazuje, jak je zaplněná. Její adresy se dělí na:

- **zařízení a bránu**,
- **menší podsítě** uvnitř,
- **rezervované** bloky,
- **DHCP** rozsah,
- **volné** adresy.

Každá adresa se počítá jednou: zařízení uvnitř DHCP rozsahu se počítá jako zařízení. Záložka **Adresy** to vše vypíše v pořadí adres i s volnými rozsahy mezi nimi. Velmi velké počty u IPv6 se ukazují jako mocniny dvou.

## Vyřazení a mazání

Když se podsíť přestane používat, nastavte na jejím detailu stav **Vyřazeno** nebo **Archivováno**. Zůstane v evidenci a jen zmizí z výchozího seznamu.

Podsíť mažte jen kvůli opravě chyby, třeba překlepu v síti. Její rezervované bloky se smažou s ní. Menší podsítě a adresy zařízení uvnitř pak patří nejbližší větší podsíti.
