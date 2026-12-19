/** Logical locations: places a device can be in without being on a floor. */
export default {
  codes: {
    storage: 'Storage',
    unknown: 'Location unknown',
    service: 'Service',
    transit: 'In transit',
    ready_to_install: 'Ready to install',
    spare: 'Spare',
  },
  list: {
    title: 'Logical locations',
    description:
      'Places for devices that are not on any floor, such as storage or service.',
    loadFailed: 'Logical locations could not be loaded',
    new: 'New logical location',
    search: 'Search logical locations…',
    name: 'Name',
    devices: 'Devices',
    status: 'Status',
    default: 'default',
    devicesCount_one: '{{count}} device',
    devicesCount_other: '{{count}} devices',
  },
  form: {
    newTitle: 'New logical location',
    editTitle: 'Edit logical location',
    name: 'Name',
    create: 'Create',
    save: 'Save',
    couldNotSave: 'The logical location could not be saved',
    created: '{{name}} was created',
    saved: '{{name}} was saved',
    isDefault:
      'The default place is offered first when devices leave the map. It stays active and cannot be deleted.',
  },
  setDefault: {
    label: 'Make default',
    couldNotSet: 'The default could not be changed',
    done: '{{name}} is now the default',
  },
  status: {
    couldNotChange: 'The status could not be changed',
  },
  delete: {
    label: 'Delete',
    title: 'Delete {{name}}?',
    description:
      'Only a place no device has ever been in can be deleted. Decommission one that was used instead.',
    couldNotDelete: 'The logical location could not be deleted',
    deleted: '{{name}} was deleted',
  },
  move: {
    action: 'Move to…',
    title: 'Where does {{name}} go?',
    titleMany_one: 'Where does {{count}} device go?',
    titleMany_other: 'Where do {{count}} devices go?',
    offMapTitle: 'Take {{name}} off the map?',
    offMapDescription:
      'The device keeps all its data and placement history. Choose where it is now.',
    description:
      'The move ends where the device is now and stays in its placement history.',
    target: 'Logical location',
    nowhere: 'No known place',
    nowhereHint: 'Not entered yet; nothing is recorded about where it is.',
    confirm: 'Move',
    takeOff: 'Take off the map',
    moved: '{{name}} is now in {{place}}',
    movedMany_one: '{{count}} device is now in {{place}}',
    movedMany_other: '{{count}} devices are now in {{place}}',
    couldNotMove: 'The devices could not be moved',
  },
  placement: {
    label: 'Placement',
    onFloor: 'On a floor',
    none: 'No known place',
    any: 'Any placement',
  },
}
