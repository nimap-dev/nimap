import { CreateVlanBody } from '#/api/endpoints/vlans/vlans.zod'
import type { VLANResponse } from '#/api/model'
import { DetailColumn, DetailGrid } from '#/components/detail-list'
import { FormActions } from '#/components/form/form-actions'
import { NumberField } from '#/components/form/number-field'
import { StatusField } from '#/components/form/status-field'
import { TextField } from '#/components/form/text-field'
import { TextareaField } from '#/components/form/textarea-field'
import { FormRow, FormSection } from '#/components/form-section'
import type { LifecycleStatus } from '#/lib/lifecycle'
import { optional, trimmedText } from '#/lib/utils'
import { useForm } from '@tanstack/react-form'
import type { ReactElement } from 'react'
import { useTranslation } from 'react-i18next'
import * as zod from 'zod'

export type VlanFormValues = {
  number: number | undefined
  name: string
  description: string
  status: LifecycleStatus
}

export const emptyVlanValues: VlanFormValues = {
  number: undefined,
  name: '',
  description: '',
  status: 'active',
}

/** A saved VLAN as the form's values, absent fields as empty text. */
export function vlanToValues(vlan: VLANResponse): VlanFormValues {
  return {
    number: vlan.number,
    name: vlan.name,
    description: vlan.description ?? '',
    status: vlan.status,
  }
}

/** The fields create and update share; an empty field is left out. */
export function vlanToRequest(values: VlanFormValues) {
  return {
    number: values.number ?? 0,
    name: values.name.trim(),
    description: optional(values.description),
  }
}

/**
 * The VLAN form, shared by create and edit. The status is only picked on
 * create; afterwards it changes from the detail page.
 */
export function VlanForm({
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
  defaultValues: VlanFormValues
  withStatus?: boolean
  autoFocus?: boolean
  submit: string
  submitting: string
  cancel: ReactElement
  onSubmit: (values: VlanFormValues) => Promise<void>
}) {
  const { t } = useTranslation('vlans')

  const form = useForm({
    defaultValues,
    onSubmit: ({ value }) => onSubmit(value),
  })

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
            <FormSection title={t('fields.vlan')}>
              <FormRow>
                <form.Field
                  name="number"
                  validators={{
                    onChange: zod
                      .number({ error: () => t('form.numberRange') })
                      .int({ error: () => t('form.numberRange') })
                      .min(1, { error: () => t('form.numberRange') })
                      .max(4094, { error: () => t('form.numberRange') }),
                  }}
                  children={(field) => (
                    <NumberField
                      field={field}
                      label={t('fields.number')}
                      placeholder="10"
                      autoComplete="off"
                      autoFocus={autoFocus}
                    />
                  )}
                />
                {withStatus && (
                  <form.Field
                    name="status"
                    children={(field) => <StatusField field={field} />}
                  />
                )}
              </FormRow>
              <form.Field
                name="name"
                validators={{
                  onChange: trimmedText(CreateVlanBody.shape.name),
                }}
                children={(field) => (
                  <TextField
                    field={field}
                    label={t('fields.name')}
                    placeholder="management"
                    autoComplete="off"
                  />
                )}
              />
            </FormSection>
          </DetailColumn>

          <DetailColumn>
            <FormSection title={t('fields.description')}>
              <form.Field
                name="description"
                children={(field) => (
                  <TextareaField
                    field={field}
                    label={t('fields.description')}
                    hideLabel
                    placeholder={t('fields.descriptionPlaceholder')}
                    rows={6}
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
            dirty={dirty}
            cancel={cancel}
          />
        )}
      />
    </>
  )
}
