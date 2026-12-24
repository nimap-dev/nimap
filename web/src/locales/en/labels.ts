/** QR labels: printing them and scanning them. Never just "tags". */
export default {
  print: {
    action: 'Print QR labels',
    title: 'Print QR labels',
    description_one: 'A PDF with a label for {{count}} device.',
    description_other: 'A PDF with labels for {{count}} devices.',
    tooMany:
      'At most {{max}} labels can be printed at once. Select fewer devices.',
    target: 'Print on',
    roll: 'Label printer',
    sheet: 'A4 sheet',
    size: 'Label size',
    sizeOption: '{{width}} × {{height}} mm',
    customSize: 'Custom size',
    width: 'Width (mm)',
    height: 'Height (mm)',
    sizeRange:
      'Enter a width from {{minWidth}} to {{maxWidth}} mm and a height from {{minHeight}} to {{maxHeight}} mm.',
    sheetFormat: 'Sheet',
    sheetOption: '{{columns}} × {{rows}} labels, {{width}} × {{height}} mm',
    startAt: 'First label',
    startAtHint: 'Pick where to start on a partly used sheet.',
    position: 'Label {{position}}',
    scaleHint: 'Print at actual size, 100%, without fitting to the page.',
    submit: 'Create PDF',
    submitting: 'Creating…',
    failed: 'The labels could not be created',
    noAddress:
      'The server does not know its public address, so the QR codes would lead nowhere. Ask the administrator to set SERVICE_BASE_URL.',
    tooSmall:
      'The label is too small for a readable QR code. Pick a bigger one.',
  },
  scan: {
    title: 'Scan a QR label',
    hint: 'Point the camera at the QR code on a device.',
    starting: 'Starting the camera…',
    notLabel: 'This QR code is not a NIMAP label.',
    insecure:
      'The camera only works over HTTPS. Type the code from the label instead.',
    noCamera: 'No camera was found. Type the code from the label instead.',
    blocked:
      'The camera could not be started. Allow it in the browser for this site, or type the code from the label.',
    retry: 'Try again',
    code: 'Code or inventory number from the label',
    codePlaceholder: 'SW-001',
    open: 'Open',
    notFound: 'There is no device with the code or inventory number {{code}}.',
    failed: 'The device could not be looked up, try again.',
  },
}
