---
title: VLANs
description: Record your VLANs with their ID, name and what they are for.
sidebar:
  order: 5
---

A VLAN in nimap is a record of its own, not just a number on a port. It says what the VLAN is for and which subnets run on it.

Open **Network → VLANs** in the sidebar to see the list. Anyone who can sign in can view VLANs. Creating, editing and deleting them needs the editor or administrator role.

VLANs are shared by the whole instance. They are not tied to a location.

## Details

| Field | Meaning |
|---|---|
| VLAN ID | Required. A number from 1 to 4094, unique in the instance. |
| Name | Required. A short name, such as `management` or `guests`. |
| Description | What the VLAN is for, who uses it. |

The detail page lists the [subnets](../subnets/) on the VLAN. You put a subnet on a VLAN from the subnet's form.

## The list

The list shows the VLAN ID, name, description, how many subnets are on it, its status and last change, ordered by VLAN ID. By default it shows planned and active VLANs. Use the status filter to include decommissioned and archived ones.

## Retiring and deleting

When a VLAN is no longer used, set its status to **Decommissioned** or **Archived** on its detail page. It stays on record and only drops out of the default list.

Delete a VLAN only to fix a mistake, such as a duplicate. A VLAN cannot be deleted while any subnet is on it.
