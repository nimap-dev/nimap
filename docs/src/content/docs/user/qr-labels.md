---
title: QR labels
description: Print labels with a QR code and short code, and scan them to open a device.
sidebar:
  order: 5
---

A QR label connects a device in front of you with its record in nimap. It carries a QR code, the device's name, its short code and its [inventory number](../devices/#inventory-numbers). Scanning the QR code opens the device.

Anyone who can sign in can print and scan labels. Printing changes nothing on the device, not even its **Physical label** field.

## Printing

- **One device:** open it and choose the printer icon at the top.
- **Several devices:** tick them in the device list and choose **Print QR labels**. The checkbox in the table header ticks every device that matches the current search and filters, on all pages. Up to 500 labels can be printed at once.

Then pick what you print on:

- **Label printer.** Choose a label size or enter your own, from 20 × 12 mm to 150 × 100 mm. The PDF has one page per label.
- **A4 sheet.** Choose a sheet of self-adhesive labels. If the sheet is partly used, click the first free label in the picture.

| Sheet | Label size |
|---|---|
| 3 × 8 | 70 × 37 mm |
| 3 × 7 | 63.5 × 38.1 mm |
| 2 × 7 | 99.1 × 38.1 mm |
| 4 × 10 | 48.5 × 25.4 mm |
| 5 × 13 | 38.1 × 21.2 mm |

The PDF opens in a new tab. Print it at **actual size, 100%**, without fitting to the page, or the labels will not line up. Try plain paper first and hold it against the sheet.

nimap remembers the size or sheet in your browser for next time.

A long name is made smaller, wrapped, and shortened if it still does not fit. The short code and the inventory number are always printed whole. If the label is too small for a readable QR code, nimap says so and you need a bigger one.

If nimap says that the server does not know its public address, the administrator has to set [`SERVICE_BASE_URL`](../../reference/configuration/#service_base_url).

## Scanning

**With the phone's camera app.** Point it at the label and open the link. It opens in the phone's default browser. If you are not signed in there, nimap asks you to sign in and then shows the device.

**In nimap.** Choose **Scan** in the navigation and point the camera at the label. The device opens on its own. The camera needs HTTPS and your permission.

**By hand.** When the QR code is damaged or out of reach, choose **Scan** and type the code from the label, such as `SW-001`, or the inventory number, such as `INV-000042`. Case does not matter. Decommissioned and archived devices are found too. A handheld scanner that types what it reads works in the same field.

## When something changes

A label keeps working when you rename the device, change its code, model or type, or move it. The QR code points at the record itself. The inventory number never changes. The printed name and code stay as they were, so print a new label if they no longer match.

After a device is deleted, its label leads to a page saying that the device does not exist.
