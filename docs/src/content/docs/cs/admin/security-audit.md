---
title: Bezpečnostní audit
description: Kdo se přihlásil, komu se to nepodařilo a co se dělo s účty a API klíči.
sidebar:
  order: 5
---

nimap zaznamenává přihlášení a změny účtů. Historie záznamů říká, co se stalo s daty, bezpečnostní audit říká, kdo a jak se k nim dostal.

## Kde ho najdete

- **Administrátoři** vidí všechny události v uživatelském menu pod položkou **Bezpečnost** a mohou je filtrovat podle uživatele, události a data.
- **Každý uživatel** vidí události svého účtu na stránce svého účtu v záložce **Aktivita**. Když událost způsobil někdo jiný, například administrátor obnovil heslo, adresa a prohlížeč se nezobrazí.

## Co se zaznamenává

| Událost | Poznámka |
| --- | --- |
| Přihlášení a neúspěšné přihlášení | Heslem i jednotným přihlášením, u neúspěšného s důvodem |
| Odhlášení | |
| Vytvoření, změna a smazání uživatele | U změny staré a nové uživatelské jméno a e-mail |
| Změna role | Stará a nová role |
| Změna a obnovení hesla | Mění uživatel, obnovuje administrátor |
| Propojení a odpojení jednotného přihlášení | |
| Vytvoření a zrušení API klíče | Název a začátek klíče |
| Odmítnutý API klíč | Vypršelý, zrušený nebo neznámý klíč, nejvýš jednou za minutu na adresu |

Každá událost má čas, IP adresu a prohlížeč. Hesla ani celé API klíče se nikdy nezaznamenávají.

:::caution
Neúspěšné přihlášení uchová zadané uživatelské jméno, i když takový uživatel neexistuje. Kdo omylem napíše heslo do pole pro uživatelské jméno, zanechá ho čitelné administrátorům a měl by si ho změnit.
:::

Audit pokusy jen zaznamenává, neomezuje je.

## Za reverzní proxy

Bez dalšího nastavení nimap zaznamená adresu, ze které přišlo spojení, a to je za reverzní proxy adresa proxy. Aby zaznamenal adresu uživatele, nastavte [`SERVICE_TRUSTED_PROXIES`](../../reference/configuration/#service_trusted_proxies).

## Jak dlouho se události drží

Ve výchozím stavu 365 dní. Změníte to proměnnou [`SERVICE_SECURITY_AUDIT_DAYS`](../../reference/configuration/#service_security_audit_days).
