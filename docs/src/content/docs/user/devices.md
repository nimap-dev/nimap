---
title: Devices
description: Keep a list of your devices, each with a model or type and a short code such as SW-001.
sidebar:
  order: 4
---

A device is one physical piece of equipment: a switch in a rack, an access point on a ceiling, a UPS in a closet. Device models describe a product. A device is a particular unit of it, with its own serial number and code.

Open **Devices** in the sidebar to see the list. Anyone who can sign in can view devices. Creating, editing and deleting them needs the editor or administrator role.

## Model or type

Every device is either:

- **a catalogued model.** The device takes its type and manufacturer from the model. If the model is not listed, add it straight from the form; what you have filled in stays.
- **just a type.** Use this for equipment you do not want to catalogue, such as a cheap media converter. The device then has no manufacturer.

You can switch between the two later. The device's code stays the same.

## Start from photos

When you create a device, you can add photos of it and its label first. On a phone or tablet, **Take photo** opens a camera within nimap: take as many photos as you need, then tap **Done**. **Upload photos** picks existing JPEG, PNG or WebP files up to 25 MB.

The quickest way is the camera button at the top of the device list. It opens the camera right away and then the form with the photos in it.

The camera needs your permission and an HTTPS connection. Without them, nimap offers the phone's own camera instead.

nimap reads the barcodes, QR codes and printed text in the photos and fills in what it is sure about:

- **Model**, when a code or the text matches the part number, name or display name of a model in your catalogue. If the label names a model you do not have yet, the form for adding it starts with that name. Fill in part numbers on your [device models](../device-models/) to make this work.
- **Serial number**, when only one value can be it. When there are more, they are offered under the field to pick from. A MAC address is offered but never filled in by itself.

If a serial number or a nimap label in the photo belongs to a device you already have, nimap does not start a new one: from the device list it opens that device, and in the form it offers a link to it. The photos are not saved in that case; add them on the device's **Files** tab if you want to keep them.

Filled-in fields are marked until you change them, so check them before saving. Anything you typed yourself is kept.

All of this happens in your browser. Text is read only when the codes do not give both the model and the serial number; you can keep filling in the form meanwhile. The first time, your browser downloads about 28 MB for it. Printed text can be misread, so compare the serial number with the label. A sharp photo that shows little more than the label works best.

The photos are uploaded when you create the device and end up in its [files](#files).

## Codes

Each device gets a short code made of its type's prefix and a number, such as `SW-001` or `AP-014`. After `999` the number simply grows: `SW-1000`.

When you create a device, leave **Code** empty and the next free code is assigned on save. The field shows that code as a hint. You can also type your own code, for example to match a label that is already on the device:

- A code is unique regardless of case: `sw-001` and `SW-001` are the same code.
- A code you type does not move the numbering. Automatic numbering skips any code already in use.
- Numbers are never reused. Deleting `SW-003` does not make it available again, so an old label cannot end up pointing at a different device.
- Changing the device's model or type never changes its code, because the code may already be printed on a label. You can still edit the code by hand. It cannot be empty.

To put the code on the device itself, print a [QR label](../qr-labels/).

The prefixes are fixed:

| Type | Prefix | Type | Prefix |
|---|---|---|---|
| Switch | `SW` | Media converter | `MC` |
| Router | `RT` | UPS | `UPS` |
| Firewall | `FW` | PDU | `PDU` |
| Access point | `AP` | Camera | `CAM` |
| Antenna | `ANT` | Phone | `TEL` |
| Server | `SRV` | Printer | `PRN` |
| Storage | `STO` | Workstation | `PC` |
| Patch panel | `PP` | Sensor | `SEN` |
| ODF | `ODF` | IoT device | `IOT` |
| Network outlet | `NO` | Other | `X` |

## Inventory numbers

Each device gets an inventory number when it is created, such as `INV-000042`. All types share one series. nimap always assigns the number: you cannot type your own or change it later, not even when the device's code, model or place changes. It is not handed out again after the device is deleted.

The number is on the device's page. You can find a device by it in the list, in the search and when [scanning](../qr-labels/#scanning). The administrator sets the prefix in [`SERVICE_INVENTORY_PREFIX`](../../reference/configuration/#service_inventory_prefix).

Numbers filled in before automatic numbering was introduced stayed as they were and can no longer be edited either.

## Details

| Field | Meaning |
|---|---|
| Name | Required. What the device is called in nimap. |
| Physical label | What is actually written on the device, if it differs from the name. Printing a QR label does not change it. |
| Serial number | Optional. |
| Management IP | One IPv4 or IPv6 address the device is managed on. |
| Hostname | The device's DNS name. It is stored in lowercase. |
| Notes | Anything else worth knowing. |

The device detail shows the [subnet](../subnets/) the management IP falls in, and that subnet's VLAN.

Two devices can have the same management IP, for example behind different NATs or while one replaces the other. The form warns you when another device already uses the address, but lets you save.

## Files

The **Files** tab on the device's page holds photos, service reports, warranty documents and other files about that one unit. Datasheets and manuals that apply to every unit belong on the [device model](../device-models/) instead.

Use **Add files**, or drag files from your computer onto the tab. You can attach JPEG, PNG, GIF, WebP and SVG images up to 25 MB, and PDF documents and MP4 or WebM videos up to 100 MB. Everyone who can view the device can open and download its files. Adding and removing them needs the editor or administrator role, and both show up in the device's history.

## The list

The list shows the code, name, type, model, placement, tags, serial and inventory numbers and status. The search box matches codes, names, labels, models, manufacturers, serial and inventory numbers, IP addresses and hostnames. Filter by type, manufacturer, model, tag, placement or status; each filter takes several values, such as switches and routers together. The filters stay in the address, so you can bookmark or share a filtered list.

By default the list shows planned and active devices. Use the status filter to include decommissioned and archived ones.

## Retiring and deleting

When a device leaves service, set its status to **Decommissioned** or **Archived** on its detail page. It stays on record and only drops out of the default list.

Delete a device only to fix a mistake, such as a duplicate. Its code and inventory number are not handed out again. Its attached files are detached when it is deleted. A device model cannot be deleted while any device uses it.
