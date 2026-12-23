import { Field, FieldLabel } from '#/components/ui/field'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '#/components/ui/select'
import { roles, useRoleLabels } from '#/lib/roles'
import { useTranslation } from 'react-i18next'
import type { Role } from '#/lib/roles'
import { useFieldId } from '#/components/form/field-id'

type RoleFieldApi = {
  name: string
  state: { value: Role }
  handleChange: (value: Role) => void
}

// The role picker as a form field.
export function RoleField({
  field,
  hideLabel = false,
}: {
  field: RoleFieldApi
  /** Keeps the label for screen readers only, under a section already named Role. */
  hideLabel?: boolean
}) {
  const id = useFieldId(field.name)
  const { t } = useTranslation()
  const roleLabels = useRoleLabels()

  return (
    <Field className="relative">
      <FieldLabel htmlFor={id} className={hideLabel ? 'sr-only' : undefined}>
        {t('roles.label')}
      </FieldLabel>
      <Select
        items={roleLabels}
        value={field.state.value}
        onValueChange={(value) => field.handleChange(value as Role)}
      >
        <SelectTrigger id={id} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {roles.map((role) => (
            <SelectItem key={role} value={role}>
              {roleLabels[role]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  )
}
