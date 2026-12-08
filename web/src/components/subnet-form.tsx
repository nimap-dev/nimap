import { useListBuildings } from '#/api/buildings/buildings'
import type { SubnetResponse } from '#/api/model'
import { useListVlans } from '#/api/vlans/vlans'
import { DetailColumn, DetailGrid } from '#/components/detail-list'
import { FormActions } from '#/components/form/form-actions'
import { SelectField } from '#/components/form/select-field'
import { StatusField } from '#/components/form/status-field'
import { TextField } from '#/components/form/text-field'
import { TextareaField } from '#/components/form/textarea-field'
import { FormRow, FormSection } from '#/components/form-section'
import { Button } from '#/components/ui/button'
import { useAllLocations } from '#/lib/location-tree'
import {
  formatIpPrefix,
  parseIpAddress,
  parseIpPrefix,
  prefixContains,
} from '#/lib/ip'
import { ALL_LIFECYCLE_STATUSES } from '#/lib/lifecycle'
import type { LifecycleStatus } from '#/lib/lifecycle'
import { compareText, optional } from '#/lib/utils'
import { useForm } from '@tanstack/react-form'
import { Building2, LandPlot, Plus, X } from 'lucide-react'
import type { ReactElement } from 'react'
import { useTranslation } from 'react-i18next'

type ReservedRangeValues = {
  first: string
  last: string
  description: string
}

export type SubnetFormValues = {
  prefix: string
  name: string
  purpose: string
  description: string
  vlanId: string
  /** `location:<id>`, `building:<id>`, or empty: a subnet has at most one. */
  place: string
  gateway: string
  dhcpFirst: string
  dhcpLast: string
  reservedRanges: ReservedRangeValues[]
  status: LifecycleStatus
}

export const emptySubnetValues: SubnetFormValues = {
  prefix: '',
  name: '',
  purpose: '',
  description: '',
  vlanId: '',
  place: '',
  gateway: '',
  dhcpFirst: '',
  dhcpLast: '',
  reservedRanges: [],
  status: 'active',
}

/** A saved subnet as the form's values, absent fields as empty text. */
export function subnetToValues(subnet: SubnetResponse): SubnetFormValues {
  return {
    prefix: subnet.prefix,
    name: subnet.name ?? '',
    purpose: subnet.purpose ?? '',
    description: subnet.description ?? '',
    vlanId: subnet.vlan?.id ?? '',
    place: subnet.location
      ? `location:${subnet.location.id}`
      : subnet.building
        ? `building:${subnet.building.id}`
        : '',
    gateway: subnet.gateway ?? '',
    dhcpFirst: subnet.dhcpRange?.first ?? '',
    dhcpLast: subnet.dhcpRange?.last ?? '',
    reservedRanges: subnet.reservedRanges.map((range) => ({
      first: range.first,
      last: range.last,
      description: range.description ?? '',
    })),
    status: subnet.status,
  }
}

/** The fields create and update share; an empty field is left out. */
export function subnetToRequest(values: SubnetFormValues) {
  const [placeKind, placeId] = values.place.split(':')
  const dhcpFirst = optional(values.dhcpFirst)
  const dhcpLast = optional(values.dhcpLast)

  return {
    prefix: values.prefix.trim(),
    name: optional(values.name),
    purpose: optional(values.purpose),
    description: optional(values.description),
    vlanId: optional(values.vlanId),
    locationId: placeKind === 'location' ? placeId : undefined,
    buildingId: placeKind === 'building' ? placeId : undefined,
    gateway: optional(values.gateway),
    dhcpRange:
      dhcpFirst && dhcpLast ? { first: dhcpFirst, last: dhcpLast } : undefined,
    reservedRanges: values.reservedRanges.map((range) => ({
      first: range.first.trim(),
      last: range.last.trim(),
      description: optional(range.description),
    })),
  }
}

/**
 * The subnet form, shared by create and edit. Addresses are checked against
 * the network as it is typed; the server checks them again. The status is
 * only picked on create.
 */
export function SubnetForm({
  formId,
  defaultValues,
  withStatus = false,
  autoFocus = false,
  submit,
  submitting,
  cancel,
  onSubmit,
}: {
  formId: string
  defaultValues: SubnetFormValues
  withStatus?: boolean
  autoFocus?: boolean
  submit: string
  submitting: string
  cancel: ReactElement
  onSubmit: (values: SubnetFormValues) => Promise<void>
}) {
  const { t } = useTranslation('subnets')
  const { data: vlansData } = useListVlans({ status: ALL_LIFECYCLE_STATUSES })
  const { data: locationsData } = useAllLocations()
  const { data: buildingsData } = useListBuildings({
    status: ALL_LIFECYCLE_STATUSES,
  })

  const vlanOptions =
    vlansData?.status === 200
      ? vlansData.data.map((vlan) => ({
          value: vlan.id,
          label: `${vlan.number} · ${vlan.name}`,
        }))
      : []

  const placeOptions = [
    ...(locationsData?.status === 200 ? locationsData.data : [])
      .toSorted((a, b) => compareText(a.name, b.name))
      .map((location) => ({
        value: `location:${location.id}`,
        label: location.name,
        icon: <LandPlot />,
      })),
    ...(buildingsData?.status === 200 ? buildingsData.data : [])
      .toSorted((a, b) => compareText(a.name, b.name))
      .map((building) => ({
        value: `building:${building.id}`,
        label: building.name,
        icon: <Building2 />,
      })),
  ]

  const form = useForm({
    defaultValues,
    onSubmit: ({ value }) => onSubmit(value),
  })

  // An address field's error, if any: not an address, or not in the network.
  function checkAddress(value: string, prefixText: string) {
    if (!value.trim()) return undefined

    const address = parseIpAddress(value)
    if (!address) return { message: t('form.invalidAddress') }

    const prefix = parseIpPrefix(prefixText)
    if (prefix && !prefixContains(prefix, address)) {
      return {
        message: t('form.outsidePrefix', { prefix: formatIpPrefix(prefix) }),
      }
    }

    return undefined
  }

  // The last address of a range, checked against the first as well.
  function checkRangeEnd(first: string, last: string, prefixText: string) {
    const error = checkAddress(last, prefixText)
    if (error) return error

    const from = parseIpAddress(first)
    const to = parseIpAddress(last)
    if (from && to && from.version === to.version && to.value < from.value) {
      return { message: t('form.lastBeforeFirst') }
    }

    return undefined
  }

  return (
    <>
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
            <FormSection title={t('fields.subnet')}>
              <FormRow>
                <form.Field
                  name="prefix"
                  validators={{
                    onChange: ({ value }) =>
                      parseIpPrefix(value)
                        ? undefined
                        : { message: t('form.invalidPrefix') },
                    onSubmit: ({ value }) =>
                      parseIpPrefix(value)
                        ? undefined
                        : { message: t('form.invalidPrefix') },
                  }}
                  children={(field) => {
                    const prefix = parseIpPrefix(field.state.value)
                    const normalized = prefix && formatIpPrefix(prefix)

                    return (
                      <TextField
                        field={field}
                        label={t('fields.prefix')}
                        placeholder="10.20.0.0/24"
                        inputMode="url"
                        autoComplete="off"
                        autoFocus={autoFocus}
                        className="font-mono"
                        description={
                          normalized && normalized !== field.state.value.trim()
                            ? t('form.savedAs', { prefix: normalized })
                            : t('fields.prefixHint')
                        }
                      />
                    )
                  }}
                />
                {withStatus && (
                  <form.Field
                    name="status"
                    children={(field) => <StatusField field={field} />}
                  />
                )}
              </FormRow>
              <FormRow>
                <form.Field
                  name="name"
                  children={(field) => (
                    <TextField
                      field={field}
                      label={t('fields.name')}
                      autoComplete="off"
                    />
                  )}
                />
                <form.Field
                  name="purpose"
                  children={(field) => (
                    <TextField
                      field={field}
                      label={t('fields.purpose')}
                      placeholder={t('fields.purposePlaceholder')}
                      autoComplete="off"
                    />
                  )}
                />
              </FormRow>
              <FormRow>
                <form.Field
                  name="vlanId"
                  children={(field) => (
                    <SelectField
                      field={field}
                      label={t('fields.vlan')}
                      emptyLabel={t('form.noVlan')}
                      allowEmpty
                      options={vlanOptions}
                    />
                  )}
                />
                <form.Field
                  name="place"
                  children={(field) => (
                    <SelectField
                      field={field}
                      label={t('fields.place')}
                      emptyLabel={t('form.noPlace')}
                      allowEmpty
                      options={placeOptions}
                    />
                  )}
                />
              </FormRow>
            </FormSection>

            <FormSection title={t('fields.description')}>
              <form.Field
                name="description"
                children={(field) => (
                  <TextareaField
                    field={field}
                    label={t('fields.description')}
                    hideLabel
                    placeholder={t('fields.descriptionPlaceholder')}
                    rows={4}
                  />
                )}
              />
            </FormSection>
          </DetailColumn>

          <DetailColumn>
            <FormSection title={t('fields.network')}>
              <form.Field
                name="gateway"
                validators={{
                  onChangeListenTo: ['prefix'],
                  onChange: ({ value, fieldApi }) =>
                    checkAddress(value, fieldApi.form.getFieldValue('prefix')),
                }}
                children={(field) => (
                  <TextField
                    field={field}
                    label={t('fields.gateway')}
                    placeholder="10.20.0.1"
                    inputMode="url"
                    autoComplete="off"
                    className="font-mono"
                  />
                )}
              />
              <FormRow>
                <form.Field
                  name="dhcpFirst"
                  validators={{
                    onChangeListenTo: ['prefix', 'dhcpLast'],
                    onChange: ({ value, fieldApi }) =>
                      !value.trim() &&
                      fieldApi.form.getFieldValue('dhcpLast').trim()
                        ? { message: t('form.bothEnds') }
                        : checkAddress(
                            value,
                            fieldApi.form.getFieldValue('prefix'),
                          ),
                  }}
                  children={(field) => (
                    <TextField
                      field={field}
                      label={`${t('fields.dhcpRange')} · ${t('fields.dhcpFirst')}`}
                      placeholder="10.20.0.100"
                      inputMode="url"
                      autoComplete="off"
                      className="font-mono"
                    />
                  )}
                />
                <form.Field
                  name="dhcpLast"
                  validators={{
                    onChangeListenTo: ['prefix', 'dhcpFirst'],
                    onChange: ({ value, fieldApi }) => {
                      const first = fieldApi.form.getFieldValue('dhcpFirst')
                      if (!value.trim() && first.trim())
                        return { message: t('form.bothEnds') }

                      return checkRangeEnd(
                        first,
                        value,
                        fieldApi.form.getFieldValue('prefix'),
                      )
                    },
                  }}
                  children={(field) => (
                    <TextField
                      field={field}
                      label={t('fields.dhcpLast')}
                      placeholder="10.20.0.199"
                      inputMode="url"
                      autoComplete="off"
                      className="font-mono"
                    />
                  )}
                />
              </FormRow>
            </FormSection>

            <FormSection title={t('fields.reservedRanges')}>
              <form.Field
                name="reservedRanges"
                mode="array"
                children={(rangesField) => (
                  <div className="grid gap-3">
                    {rangesField.state.value.map((_, i) => (
                      <div key={i} className="grid gap-2 rounded-lg border p-3">
                        <FormRow>
                          <form.Field
                            name={`reservedRanges[${i}].first`}
                            validators={{
                              onChangeListenTo: ['prefix'],
                              onChange: ({ value, fieldApi }) =>
                                value.trim()
                                  ? checkAddress(
                                      value,
                                      fieldApi.form.getFieldValue('prefix'),
                                    )
                                  : { message: t('form.bothEnds') },
                            }}
                            children={(field) => (
                              <TextField
                                field={field}
                                label={t('fields.reservedFirst')}
                                inputMode="url"
                                autoComplete="off"
                                className="font-mono"
                              />
                            )}
                          />
                          <form.Field
                            name={`reservedRanges[${i}].last`}
                            validators={{
                              onChangeListenTo: [
                                'prefix',
                                `reservedRanges[${i}].first`,
                              ],
                              onChange: ({ value, fieldApi }) =>
                                value.trim()
                                  ? checkRangeEnd(
                                      fieldApi.form.getFieldValue(
                                        `reservedRanges[${i}].first`,
                                      ),
                                      value,
                                      fieldApi.form.getFieldValue('prefix'),
                                    )
                                  : { message: t('form.bothEnds') },
                            }}
                            children={(field) => (
                              <TextField
                                field={field}
                                label={t('fields.reservedLast')}
                                inputMode="url"
                                autoComplete="off"
                                className="font-mono"
                              />
                            )}
                          />
                        </FormRow>
                        <div className="flex items-end gap-2">
                          <div className="min-w-0 flex-1">
                            <form.Field
                              name={`reservedRanges[${i}].description`}
                              children={(field) => (
                                <TextField
                                  field={field}
                                  label={t('fields.reservedDescription')}
                                  autoComplete="off"
                                />
                              )}
                            />
                          </div>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label={t('form.removeRange')}
                            onClick={() => rangesField.removeValue(i)}
                          >
                            <X />
                          </Button>
                        </div>
                      </div>
                    ))}
                    <Button
                      type="button"
                      variant="outline"
                      className="justify-self-start"
                      onClick={() =>
                        rangesField.pushValue({
                          first: '',
                          last: '',
                          description: '',
                        })
                      }
                    >
                      <Plus />
                      {t('form.addRange')}
                    </Button>
                  </div>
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
            dirty={dirty}
            cancel={cancel}
          />
        )}
      />
    </>
  )
}
