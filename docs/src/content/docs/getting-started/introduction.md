---
title: Introduction
description: What nimap is and what it can do today.
sidebar:
  order: 1
---

nimap is a self-hosted, map-based application for documenting physical network infrastructure. It answers two questions: where exactly is a device, and which way does the cable to it run. It is built for one organization managing tens of buildings and hundreds to low thousands of devices.

Today nimap has:

- a map of locations and buildings with their outlines,
- floors and rooms, with floor plans from images, PDF, SVG and DXF drawings,
- a catalog of manufacturers and device models,
- an inventory of devices with short codes such as `SW-001`, placed on a floor, in a room or in storage,
- QR labels that open a device's record, and new devices filled in from photos,
- VLANs and IPv4/IPv6 subnets with their usage,
- search across everything you record,
- file attachments, tags, lifecycle statuses and a history of every change,
- user roles, sign-in with a password or through your OpenID Connect provider, and a security audit,
- an API with personal keys, which can be read-only.

Ports, cables and their routes, and import and export are not available yet.

To run your own instance, see [Installation](../../admin/installation/). To start using it, see the [User guide](../../user/overview/).
