export default {
  fields: {
    vlan: 'VLAN',
    number: 'VLAN ID',
    name: 'Název',
    description: 'Popis',
    descriptionPlaceholder: 'K čemu VLAN slouží, kdo ji používá…',
    subnets: 'Podsítě',
    updated: 'Upraveno',
  },
  list: {
    title: 'VLAN',
    loadFailed: 'VLAN se nepodařilo načíst',
    new: 'Nová VLAN',
    search: 'Hledat VLAN…',
  },
  detail: {
    back: 'Zpět na VLAN',
    backToVlan: 'Zpět na VLAN',
    notFound: 'Tato VLAN neexistuje, nebo k ní nemáte přístup.',
    edit: 'Upravit VLAN',
    status: 'Stav VLAN',
    stayed: 'VLAN {{name}} zůstala beze změny',
    statusChanged: 'Stav VLAN {{name}} změněn na: {{status}}',
  },
  tabs: {
    subnets: 'Podsítě',
  },
  subnets: {
    empty: 'Na této VLAN zatím není žádná podsíť.',
    add: 'Přidat podsíť',
  },
  delete: {
    label: 'Smazat VLAN',
    title: 'Smazat VLAN {{name}}?',
    description:
      'Mazání slouží k opravě chyb, třeba duplicity. VLAN, která se už nepoužívá, se má vyřadit. Dokud je na VLAN nějaká podsíť, smazání se odmítne. Odsud to nelze vrátit.',
    stillThere: 'VLAN {{name}} stále existuje',
    deleted: 'VLAN {{name}} byla smazána',
  },
  new: {
    title: 'Nová VLAN',
    submit: 'Vytvořit VLAN',
    submitting: 'Vytvářím…',
    couldNotCreate: 'VLAN se nepodařilo vytvořit',
    notCreated: 'VLAN nebyla vytvořena',
    created: 'VLAN {{name}} byla vytvořena',
  },
  edit: {
    title: 'Upravit VLAN {{name}}',
    notUpdated: 'VLAN se nepodařilo upravit',
    updated: 'VLAN upravena',
  },
  form: {
    numberRange: 'Zadejte celé číslo od 1 do 4094',
  },
}
