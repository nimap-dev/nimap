/** VLANs: the list, the detail page, creating and editing one. */
export default {
  fields: {
    vlan: 'VLAN',
    number: 'VLAN ID',
    name: 'Name',
    description: 'Description',
    descriptionPlaceholder: 'What the VLAN is for, who uses it…',
    subnets: 'Subnets',
    updated: 'Updated',
  },
  list: {
    title: 'VLANs',
    loadFailed: 'Could not load VLANs',
    new: 'New VLAN',
    search: 'Search VLANs…',
  },
  detail: {
    back: 'Back to VLANs',
    backToVlan: 'Back to VLAN',
    notFound: 'This VLAN does not exist, or you cannot see it.',
    edit: 'Edit VLAN',
    status: 'VLAN status',
    stayed: 'VLAN {{name}} stayed as it was',
    statusChanged: 'VLAN {{name}} is now {{status}}',
  },
  tabs: {
    subnets: 'Subnets',
  },
  subnets: {
    empty: 'No subnet is on this VLAN yet.',
    add: 'Add a subnet',
  },
  delete: {
    label: 'Delete VLAN',
    title: 'Delete VLAN {{name}}?',
    description:
      'Deleting is for fixing mistakes, such as a duplicate. A VLAN that is no longer used should be decommissioned instead. While any subnet is on the VLAN, deleting is refused. This cannot be undone from here.',
    stillThere: 'VLAN {{name}} is still there',
    deleted: 'VLAN {{name}} was deleted',
  },
  new: {
    title: 'New VLAN',
    submit: 'Create VLAN',
    submitting: 'Creating…',
    couldNotCreate: 'Could not create the VLAN',
    notCreated: 'The VLAN was not created',
    created: 'VLAN {{name}} was created',
  },
  edit: {
    title: 'Edit VLAN {{name}}',
    notUpdated: 'Could not update the VLAN',
    updated: 'VLAN updated',
  },
  form: {
    numberRange: 'Enter a whole number from 1 to 4094',
  },
}
