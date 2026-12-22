import { useListDeviceModels } from '#/api/device-models/device-models'
import { useListDeviceTypes } from '#/api/device-types/device-types'
import { useListManufacturers } from '#/api/manufacturers/manufacturers'
import { ListDeviceModelsStatusItem } from '#/api/model'
import type { DeviceModelResponse } from '#/api/model'
import { DeviceTypeIcon } from '#/components/device-type-icon'
import { FilterSelect } from '#/components/filter-select'
import { TagFilter } from '#/components/tag-filter'
import { formatModelFullName } from '#/lib/device-models'
import { compareText } from '#/lib/utils'
import { keepPreviousData } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'

export type DeviceFilterValue = {
  deviceTypeId?: string[]
  deviceModelId?: string[]
  manufacturerId?: string[]
  tagId?: string[]
}

/**
 * The type, manufacturer, model and tag filters shared by the device list
 * and the floor map. Picking types or manufacturers lets go of the chosen models
 * that have none of them, so the filters never contradict each other.
 */
export function DeviceFilters({
  value,
  onChange,
}: {
  value: DeviceFilterValue
  onChange: (patch: Partial<DeviceFilterValue>) => void
}) {
  const { t } = useTranslation('devices')
  const { deviceTypeId, deviceModelId, manufacturerId, tagId } = value

  const { data: types } = useListDeviceTypes()
  const { data: manufacturers } = useListManufacturers()
  const { data: models } = useListDeviceModels(
    {
      status: Object.values(ListDeviceModelsStatusItem),
      deviceTypeId,
      manufacturerId,
    },
    { query: { placeholderData: keepPreviousData } },
  )

  const typeOptions =
    types?.status === 200
      ? types.data.map((type) => ({
          value: type.id,
          label: type.name,
          icon: <DeviceTypeIcon type={type} />,
        }))
      : []
  const manufacturerOptions =
    manufacturers?.status === 200
      ? manufacturers.data.map((manufacturer) => ({
          value: manufacturer.id,
          label: manufacturer.name,
        }))
      : []
  const modelOptions =
    models?.status === 200
      ? models.data
          .map((model) => ({
            value: model.id,
            label: formatModelFullName(model),
          }))
          .sort((a, b) => compareText(a.label, b.label))
      : []

  function keptModels(keeps: (model: DeviceModelResponse) => boolean) {
    if (models?.status !== 200) return deviceModelId

    const kept = models.data
      .filter((model) => deviceModelId?.includes(model.id) && keeps(model))
      .map((model) => model.id)

    return kept.length > 0 ? kept : undefined
  }

  return (
    <>
      <FilterSelect
        label={t('list.filterType')}
        anyLabel={t('list.anyType')}
        value={deviceTypeId}
        onChange={(next) =>
          onChange({
            deviceTypeId: next,
            deviceModelId: keptModels(
              (model) => !next || next.includes(model.deviceType.id),
            ),
          })
        }
        options={typeOptions}
      />
      <FilterSelect
        label={t('list.filterManufacturer')}
        anyLabel={t('list.anyManufacturer')}
        value={manufacturerId}
        onChange={(next) =>
          onChange({
            manufacturerId: next,
            deviceModelId: keptModels(
              (model) => !next || next.includes(model.manufacturer.id),
            ),
          })
        }
        options={manufacturerOptions}
      />
      <FilterSelect
        label={t('list.filterModel')}
        anyLabel={t('list.anyModel')}
        value={deviceModelId}
        onChange={(next) => onChange({ deviceModelId: next })}
        options={modelOptions}
      />
      <TagFilter
        kind="device"
        value={tagId}
        onChange={(next) => onChange({ tagId: next })}
      />
    </>
  )
}
