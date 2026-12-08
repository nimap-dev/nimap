---
title: Subnets
description: Keep track of your subnets, what they are for, what is on them and what is free.
sidebar:
  order: 6
---

A subnet records an IPv4 or IPv6 network: what it is for, which VLAN it is on, its gateway and DHCP range, and which addresses are taken. nimap does not hand out addresses or manage DHCP or DNS. It only keeps the record.

Open **Network → Subnets** in the sidebar to see them. Anyone who can sign in can view subnets. Creating, editing and deleting them needs the editor or administrator role.

## Details

| Field | Meaning |
|---|---|
| Network | Required. The network in CIDR notation, such as `10.20.0.0/24` or `2001:db8::/48`. Unique in the instance. |
| Name, purpose | Optional, such as `office` and `printers`. |
| Description | Anything else worth knowing. |
| VLAN | The [VLAN](../vlans/) the subnet is on. |
| Location or building | Where the subnet is used, if it belongs to one place. |
| Gateway | One address inside the subnet. |
| DHCP range | The first and last address the DHCP server hands out. |
| Reserved ranges | Ranges kept free for a purpose, such as printers. One address is a range whose first and last address are the same. Reserved ranges must not overlap. |

If you type an address with host bits, such as `10.20.0.5/24`, it is saved as the network `10.20.0.0/24`. The form shows what will be saved.

The gateway, DHCP range and reserved ranges must lie inside the subnet. In an IPv4 subnet up to `/30`, the network and broadcast address cannot be used.

## Hierarchy

Subnets nest by their networks: `10.20.1.0/24` and `10.20.2.0/24` sit inside `10.20.0.0/16`. You do not pick the parent; nimap works it out from the networks. The list shows subnets as a tree you can fold.

The same network cannot be recorded twice. Two networks either nest or do not overlap at all, so there is never doubt which subnet an address belongs to.

## Device addresses

A device's management IP belongs to the smallest subnet that contains it. You do not enter it twice: the device detail shows its subnet and the subnet's VLAN, and the subnet's **Addresses** tab lists the device.

Only planned and active devices count as taking an address.

Devices whose management IP falls in no recorded subnet are listed under the tree, as **Addresses outside any subnet**.

## Usage

Each subnet shows how full it is. Its addresses are split into:

- **devices and gateway**,
- **smaller subnets** inside it,
- **reserved** ranges,
- the **DHCP** range,
- **free** addresses.

An address counts once: a device inside the DHCP range counts as a device. The **Addresses** tab lists all of these in address order, with the free ranges between them. Very large IPv6 counts are shown as powers of two.

## Retiring and deleting

When a subnet is no longer used, set its status to **Decommissioned** or **Archived** on its detail page. It stays on record and only drops out of the default list.

Delete a subnet only to fix a mistake, such as a mistyped network. Its reserved ranges are deleted with it. Smaller subnets and device addresses inside it then belong to the next larger subnet.
