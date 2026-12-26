import type { Translation } from '#/lib/i18n'
import type en from '../en'
import common from './common'
import nav from './nav'
import account from './account'
import admin from './admin'
import auth from './auth'
import assets from './assets'
import map from './map'
import form from './form'
import deviceModels from './deviceModels'
import devices from './devices'
import manufacturers from './manufacturers'
import buildings from './buildings'
import locations from './locations'
import floors from './floors'
import floorPlans from './floorPlans'
import rooms from './rooms'
import tags from './tags'
import vlans from './vlans'
import subnets from './subnets'
import labels from './labels'
import logicalLocations from './logicalLocations'
import history from './history'
import security from './security'

export default {
  common,
  nav,
  account,
  admin,
  auth,
  assets,
  map,
  form,
  deviceModels,
  devices,
  manufacturers,
  buildings,
  locations,
  floors,
  floorPlans,
  rooms,
  tags,
  vlans,
  subnets,
  labels,
  logicalLocations,
  history,
  security,
} satisfies Translation<typeof en>
