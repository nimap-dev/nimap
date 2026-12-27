---
title: Úvod
description: Co je nimap a co dnes umí.
sidebar:
  order: 1
---

nimap je mapově orientovaná aplikace na vlastním serveru pro evidenci fyzické síťové infrastruktury. Odpovídá na dvě otázky: kde konkrétní zařízení leží a kudy vede kabel, který k němu jde. Je určená pro jednu organizaci, která spravuje desítky budov a stovky až nižší tisíce zařízení.

nimap dnes umí:

- mapu lokalit a budov s jejich obrysy,
- podlaží a místnosti s půdorysy z obrázků, PDF a výkresů SVG a DXF,
- katalog výrobců a modelů zařízení,
- evidenci zařízení s krátkými kódy, třeba `SW-001`, umístěných na podlaží, v místnosti nebo ve skladu,
- QR štítky, které otevřou záznam zařízení, a předvyplnění nového zařízení z fotek,
- VLAN a podsítě IPv4/IPv6 s obsazeností,
- vyhledávání ve všech záznamech,
- přílohy, štítky, stavy životního cyklu a historii všech změn,
- uživatelské role, přihlášení heslem nebo přes vašeho poskytovatele OpenID Connect a bezpečnostní audit,
- API s osobními klíči, které mohou být i jen pro čtení.

Porty, kabely a jejich trasy ani import a export zatím k dispozici nejsou.

Vlastní instanci zprovozníte podle [Instalace](../../admin/installation/). Jak s nimapem pracovat, popisuje [Uživatelská příručka](../../user/overview/).
