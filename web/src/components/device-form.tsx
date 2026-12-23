import { trimmedText } from '#/lib/utils'
import { useListDeviceModels } from '#/api/device-models/device-models'
import { useListDeviceTypes } from '#/api/device-types/device-types'
import { useListDevices } from '#/api/devices/devices'
import { useListManufacturers } from '#/api/manufacturers/manufacturers'
import { CreateDeviceBody } from '#/api/endpoints/devices/devices.zod'
import { DetailColumn, DetailGrid } from '#/components/detail-list'
import { DevicePhotos } from '#/components/device-photos'
import type { DevicePhoto } from '#/components/device-photos'
import { DeviceTypeIcon } from '#/components/device-type-icon'
import { ChoiceField } from '#/components/form/choice-field'
import { FormActions } from '#/components/form/form-actions'
import { SelectField } from '#/components/form/select-field'
import { StatusField } from '#/components/form/status-field'
import { TextField } from '#/components/form/text-field'
import { TagsField } from '#/components/form/tags-field'
import { TextareaField } from '#/components/form/textarea-field'
import { FormRow, FormSection } from '#/components/form-section'
import { NewDeviceModelDialog } from '#/components/new-device-model-dialog'
import { Button } from '#/components/ui/button'
import { findRecordedDevices, suggestDevice } from '#/lib/device-photo'
import { formatModelFullName } from '#/lib/device-models'
import { isHostname } from '#/lib/devices'
import { isIpAddress } from '#/lib/ip'
import type { DeviceFormValues } from '#/lib/devices'
import {
  ALL_LIFECYCLE_STATUSES,
  useLifecycleStatusLabels,
} from '#/lib/lifecycle'
import { useForm } from '@tanstack/react-form'
import { Boxes, ScanLine, Shapes } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import { Trans, useTranslation } from 'react-i18next'

/** The fields that photos can fill in. */
type PhotoField = 'deviceModelId' | 'serialNumber'

/**
 * The device form, shared by create and edit. On create the code may stay
 * empty, and the server assigns the next code of the device's type; on edit it
 * is required, since a device always has one. The status is only asked for on
 * create: changing it later has its own control on the detail page.
 */
export function DeviceForm({
  formId,
  defaultValues,
  deviceId,
  submit,
  submitting,
  cancel,
  onSubmit,
}: {
  formId: string
  defaultValues: DeviceFormValues
  /** The device being edited; leave it out on create. */
  deviceId?: string
  submit: string
  submitting: string
  cancel: ReactElement
  /** The photos are those added on create, to attach once the device exists. */
  onSubmit: (values: DeviceFormValues, photos: File[]) => Promise<void>
}) {
  const { t } = useTranslation(['devices', 'common', 'tags'])
  const creating = deviceId === undefined
  const statusLabels = useLifecycleStatusLabels()
  const { data: types } = useListDeviceTypes()
  const { data: models } = useListDeviceModels({
    status: ALL_LIFECYCLE_STATUSES,
  })
  const { data: manufacturers } = useListManufacturers()
  const { data: devices } = useListDevices({ status: ALL_LIFECYCLE_STATUSES })

  const typeList = types?.status === 200 ? types.data : []
  const modelList = models?.status === 200 ? models.data : []
  const deviceList = devices?.status === 200 ? devices.data : []

  const typeOptions = typeList.map((type) => ({
    value: type.id,
    label: type.name,
    icon: <DeviceTypeIcon type={type} />,
  }))
  const modelOptions = modelList
    .filter(
      (model) =>
        model.status !== 'archived' || model.id === defaultValues.deviceModelId,
    )
    .map((model) => ({
      value: model.id,
      label:
        model.status === 'active'
          ? formatModelFullName(model)
          : `${formatModelFullName(model)} (${statusLabels[model.status]})`,
      icon: <DeviceTypeIcon type={model.deviceType} />,
    }))

  const [photos, setPhotos] = useState<DevicePhoto[]>([])
  const filled = useRef<Partial<Record<PhotoField, string>>>({})
  const [addingModel, setAddingModel] = useState(false)

  const form = useForm({
    defaultValues,
    onSubmit: ({ value }) =>
      onSubmit(
        value,
        photos.map((photo) => photo.file),
      ),
  })

  const readings = photos.flatMap(({ codes, text = '' }) =>
    codes ? [{ codes, text }] : [],
  )
  const suggestion = suggestDevice(
    readings,
    modelList.filter((model) => model.status !== 'archived'),
    manufacturers?.status === 200 ? manufacturers.data : [],
  )

  // What the photos say goes into a field only while it is empty or still
  // holds what they said before, so nothing the user typed is overwritten.
  useEffect(() => {
    function fill(name: PhotoField, value = '') {
      const before = filled.current[name] ?? ''
      if (value === before) return
      if (form.getFieldValue(name) !== before) return

      filled.current[name] = value
      form.setFieldValue(name, value)
    }

    if (form.getFieldValue('kind') === 'model') {
      fill('deviceModelId', suggestion.modelId)
    }
    fill('serialNumber', suggestion.serialNumber)
  }, [form, suggestion.modelId, suggestion.serialNumber])

  function fromPhoto(name: PhotoField, value: string) {
    return (
      value !== '' &&
      value === filled.current[name] && (
        <span className="flex items-center gap-1">
          <ScanLine className="size-3.5 shrink-0" />
          {t('photos.fromPhoto')}
        </span>
      )
    )
  }

  /** The next code of the type the form currently points at, as a preview. */
  function nextCode(values: DeviceFormValues): string | undefined {
    const typeId =
      values.kind === 'model'
        ? modelList.find((model) => model.id === values.deviceModelId)
            ?.deviceType.id
        : values.deviceTypeId

    return typeList.find((type) => type.id === typeId)?.nextCode
  }

  /** Codes of the other devices that already have this value, for a warning. */
  function devicesWith(
    key: 'managementIp' | 'serialNumber' | 'inventoryNumber',
    value: string,
  ): string[] {
    const query = value.trim().toLowerCase()
    if (!query) return []

    return deviceList
      .filter(
        (device) =>
          device.id !== deviceId && device[key]?.toLowerCase() === query,
      )
      .map((device) => device.code)
  }

  function inUseWarning(
    message: 'form.ipInUse' | 'form.serialInUse' | 'form.inventoryInUse',
    others: string[],
  ) {
    return (
      others.length > 0 && (
        <span className="text-amber-700 dark:text-amber-400">
          {t(message, { devices: others.join(', ') })}
        </span>
      )
    )
  }

  return (
    <>
      {creating && (
        <DevicePhotos
          photos={photos}
          recorded={findRecordedDevices(readings, deviceList)}
          onChange={setPhotos}
        />
      )}
      <form
        noValidate
        id={formId}
        onSubmit={(e) => {
          e.preventDefault()
          form.handleSubmit()
        }}
      >
        <DetailGrid>
          <DetailColumn>
            <FormSection title={t('form.device')}>
              <form.Field
                name="kind"
                children={(field) => (
                  <ChoiceField
                    field={field}
                    label={t('form.kind')}
                    options={[
                      {
                        value: 'model',
                        label: t('form.withModel'),
                        icon: <Boxes />,
                      },
                      {
                        value: 'type',
                        label: t('form.withoutModel'),
                        hint: t('form.withoutModelHint'),
                        icon: <Shapes />,
                      },
                    ]}
                  />
                )}
              />
              <form.Subscribe
                selector={(state) => state.values.kind}
                children={(kind) => (
                  <>
                    <div hidden={kind !== 'model'}>
                      <form.Field
                        name="deviceModelId"
                        validators={{
                          onChangeListenTo: ['kind'],
                          onChange: ({ value, fieldApi }) =>
                            fieldApi.form.getFieldValue('kind') === 'model' &&
                            !value
                              ? { message: t('form.pickModel') }
                              : undefined,
                          onSubmit: ({ value, fieldApi }) =>
                            fieldApi.form.getFieldValue('kind') === 'model' &&
                            !value
                              ? { message: t('form.pickModel') }
                              : undefined,
                        }}
                        children={(field) => (
                          <SelectField
                            field={field}
                            label={t('fields.model')}
                            emptyLabel={t('form.pickModel')}
                            options={modelOptions}
                            description={
                              <>
                                {fromPhoto('deviceModelId', field.state.value)}
                                <Candidates
                                  label={t('photos.candidates')}
                                  options={suggestion.modelCandidates.map(
                                    (model) => ({
                                      value: model.id,
                                      label: formatModelFullName(model),
                                    }),
                                  )}
                                  value={field.state.value}
                                  onPick={field.handleChange}
                                />
                                {suggestion.unlistedModel && (
                                  <span className="block">
                                    {t('photos.unlistedModel', {
                                      name: suggestion.unlistedModel.name,
                                    })}
                                  </span>
                                )}
                                <Trans
                                  t={t}
                                  i18nKey="form.modelNotListed"
                                  components={{
                                    add: (
                                      <button
                                        type="button"
                                        className="cursor-pointer underline underline-offset-4 hover:text-primary"
                                        onClick={() => setAddingModel(true)}
                                      />
                                    ),
                                  }}
                                />
                              </>
                            }
                          />
                        )}
                      />
                    </div>
                    <div hidden={kind !== 'type'}>
                      <form.Field
                        name="deviceTypeId"
                        validators={{
                          onChangeListenTo: ['kind'],
                          onChange: ({ value, fieldApi }) =>
                            fieldApi.form.getFieldValue('kind') === 'type' &&
                            !value
                              ? { message: t('form.pickType') }
                              : undefined,
                          onSubmit: ({ value, fieldApi }) =>
                            fieldApi.form.getFieldValue('kind') === 'type' &&
                            !value
                              ? { message: t('form.pickType') }
                              : undefined,
                        }}
                        children={(field) => (
                          <SelectField
                            field={field}
                            label={t('fields.type')}
                            emptyLabel={t('form.pickType')}
                            options={typeOptions}
                          />
                        )}
                      />
                    </div>
                  </>
                )}
              />
              <form.Field
                name="name"
                validators={{
                  onChange: trimmedText(CreateDeviceBody.shape.name),
                  onSubmit: trimmedText(CreateDeviceBody.shape.name),
                }}
                children={(field) => (
                  <TextField
                    field={field}
                    label={t('fields.name')}
                    placeholder="Core switch"
                    autoComplete="off"
                  />
                )}
              />
              <form.Subscribe
                selector={(state) => nextCode(state.values)}
                children={(next) => (
                  <form.Field
                    name="code"
                    validators={
                      creating
                        ? undefined
                        : {
                            onChange: ({ value }) =>
                              value.trim()
                                ? undefined
                                : { message: t('form.codeRequired') },
                          }
                    }
                    children={(field) => (
                      <TextField
                        field={field}
                        label={t('fields.code')}
                        placeholder={
                          creating ? (next ?? t('form.codeAuto')) : undefined
                        }
                        description={
                          creating
                            ? t('form.codeDescription')
                            : t('form.codeEditDescription')
                        }
                        autoComplete="off"
                      />
                    )}
                  />
                )}
              />
              {creating && (
                <form.Field
                  name="status"
                  children={(field) => <StatusField field={field} />}
                />
              )}
            </FormSection>

            <FormSection title={t('fields.notes')}>
              <form.Field
                name="notes"
                children={(field) => (
                  <TextareaField
                    field={field}
                    label={t('fields.notes')}
                    hideLabel
                    placeholder={t('form.notesPlaceholder')}
                    rows={4}
                  />
                )}
              />
            </FormSection>

            <FormSection title={t('tags:label')}>
              <form.Field
                name="tagIds"
                children={(field) => (
                  <TagsField field={field} kind="device" hideLabel />
                )}
              />
            </FormSection>
          </DetailColumn>

          <DetailColumn>
            <FormSection title={t('fields.identification')}>
              <form.Field
                name="physicalLabel"
                children={(field) => (
                  <TextField
                    field={field}
                    label={t('fields.physicalLabel')}
                    placeholder={t('common:states.optional')}
                    description={t('form.physicalLabelDescription')}
                    autoComplete="off"
                  />
                )}
              />
              <FormRow>
                <form.Field
                  name="serialNumber"
                  children={(field) => (
                    <TextField
                      field={field}
                      label={t('fields.serialNumber')}
                      placeholder={t('common:states.optional')}
                      autoComplete="off"
                      description={
                        <>
                          {fromPhoto('serialNumber', field.state.value)}
                          <Candidates
                            label={t('photos.candidates')}
                            options={suggestion.serialCandidates.map(
                              (value) => ({ value, label: value }),
                            )}
                            value={field.state.value}
                            onPick={field.handleChange}
                          />
                          {inUseWarning(
                            'form.serialInUse',
                            devicesWith('serialNumber', field.state.value),
                          )}
                        </>
                      }
                    />
                  )}
                />
                <form.Field
                  name="inventoryNumber"
                  children={(field) => (
                    <TextField
                      field={field}
                      label={t('fields.inventoryNumber')}
                      placeholder={t('common:states.optional')}
                      autoComplete="off"
                      description={inUseWarning(
                        'form.inventoryInUse',
                        devicesWith('inventoryNumber', field.state.value),
                      )}
                    />
                  )}
                />
              </FormRow>
            </FormSection>

            <FormSection title={t('fields.network')}>
              <form.Field
                name="managementIp"
                validators={{
                  onChange: ({ value }) =>
                    value.trim() && !isIpAddress(value.trim())
                      ? { message: t('form.invalidIp') }
                      : undefined,
                }}
                children={(field) => (
                  <TextField
                    field={field}
                    label={t('fields.managementIp')}
                    placeholder="192.168.1.10"
                    inputMode="url"
                    autoComplete="off"
                    description={inUseWarning(
                      'form.ipInUse',
                      devicesWith('managementIp', field.state.value),
                    )}
                  />
                )}
              />
              <form.Field
                name="hostname"
                validators={{
                  onChange: ({ value }) =>
                    value.trim() && !isHostname(value.trim())
                      ? { message: t('form.invalidHostname') }
                      : undefined,
                }}
                children={(field) => (
                  <TextField
                    field={field}
                    label={t('fields.hostname')}
                    placeholder="sw1.example.com"
                    inputMode="url"
                    autoComplete="off"
                  />
                )}
              />
            </FormSection>
          </DetailColumn>
        </DetailGrid>
      </form>

      <form.Subscribe
        selector={(state) =>
          [state.canSubmit, state.isSubmitting, !state.isDefaultValue] as const
        }
        children={([canSubmit, isSubmitting, dirty]) => (
          <FormActions
            formId={formId}
            submit={submit}
            submitting={submitting}
            isSubmitting={isSubmitting}
            disabled={!canSubmit}
            dirty={dirty || photos.length > 0}
            cancel={cancel}
          />
        )}
      />

      <NewDeviceModelDialog
        open={addingModel}
        onOpenChange={setAddingModel}
        suggested={suggestion.unlistedModel}
        onCreated={(model) => form.setFieldValue('deviceModelId', model.id)}
      />
    </>
  )
}

/** Other values the photos offer for a field, each picked with a click. */
function Candidates({
  label,
  options,
  value,
  onPick,
}: {
  label: string
  options: Array<{ value: string; label: string }>
  /** What the field holds, which is not offered again. */
  value: string
  onPick: (value: string) => void
}) {
  const offered = options.filter((option) => option.value !== value)
  if (offered.length === 0) return null

  return (
    <span className="my-1 flex flex-wrap items-center gap-1">
      {label}
      {offered.map((option) => (
        <Button
          key={option.value}
          type="button"
          variant="outline"
          size="xs"
          onClick={() => onPick(option.value)}
        >
          {option.label}
        </Button>
      ))}
    </span>
  )
}
