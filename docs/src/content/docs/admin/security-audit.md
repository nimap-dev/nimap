---
title: Security audit
description: See who logged in, who failed to, and what happened to accounts and API keys.
sidebar:
  order: 5
---

nimap records logins and changes of accounts. Record history says what happened to the data; the security audit says who got to it and how.

## Where to find it

- **Administrators** see all events under **Security** in the user menu and can filter them by user, event and date.
- **Every user** sees the events of their own account on their account page, in the **Activity** tab. When somebody else caused an event, such as an administrator resetting the password, the address and browser are left out.

## What is recorded

| Event | Note |
| --- | --- |
| Login and failed login | With a password or single sign-on, a failed one with the reason |
| Logout | |
| User created, changed or deleted | A change with the old and the new username and email |
| Role changed | The old and the new role |
| Password changed or reset | Changed by the user, reset by an administrator |
| Single sign-on linked or unlinked | |
| API key created or revoked | The name and the start of the key |
| API key refused | An expired, revoked or unknown key, at most once a minute per address |

Each event has the time, the IP address and the browser. Passwords and whole API keys are never recorded.

:::caution
A failed login keeps the username that was entered, even if no such user exists. Somebody who types their password into the username field by mistake leaves it readable to administrators and should change it.
:::

The audit only records attempts, it does not limit them.

## Behind a reverse proxy

Without further settings nimap records the address the connection came from, which behind a reverse proxy is the address of the proxy. Set [`SERVICE_TRUSTED_PROXIES`](../../reference/configuration/#service_trusted_proxies) to record the address of the user.

## How long events are kept

365 days by default. Change it with [`SERVICE_SECURITY_AUDIT_DAYS`](../../reference/configuration/#service_security_audit_days).
