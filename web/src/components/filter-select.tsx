import { Button } from '#/components/ui/button'
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ComboboxTrigger,
} from '#/components/ui/combobox'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

type FilterOption<T extends string> = {
  value: T
  label: string
  icon?: ReactNode
}

/**
 * A filter for a table toolbar that takes any number of its options, with a
 * search for long lists. Nothing picked means no narrowing, and reports
 * undefined, which is what the generated list hooks take for "don't filter on
 * this".
 */
export function FilterSelect<T extends string>({
  label,
  anyLabel,
  value = [],
  onChange,
  options,
}: {
  /** Names the control for screen readers, e.g. "Filter by type". */
  label: string
  /** Shown when nothing is picked, e.g. "Any type". */
  anyLabel: string
  value: T[] | undefined
  onChange: (value: T[] | undefined) => void
  options: Array<FilterOption<T>>
}) {
  const { t } = useTranslation()
  const picked = options.filter((option) => value.includes(option.value))
  // Until the options have loaded the list can't show what is picked, so a
  // change keeps it rather than dropping what it can't see.
  const unseen = value.filter(
    (item) => !options.some((option) => option.value === item),
  )
  const shown = picked.length > 0 ? picked[0].label : anyLabel
  const more = picked.length > 1 ? `+${picked.length - 1}` : undefined

  return (
    <Combobox<FilterOption<T>, true>
      multiple
      items={options}
      value={picked}
      itemToStringLabel={(option) => option.label}
      isItemEqualToValue={(a, b) => a.value === b.value}
      onValueChange={(next) => {
        const values = [...unseen, ...next.map((option) => option.value)]
        onChange(values.length > 0 ? values : undefined)
      }}
    >
      <ComboboxTrigger
        aria-label={[label, ': ', shown, more && ` ${more}`].join('')}
        render={<Button variant="outline" className="max-w-56 font-normal" />}
      >
        <span className="truncate">{shown}</span>
        {more && (
          <span className="text-muted-foreground tabular-nums">{more}</span>
        )}
      </ComboboxTrigger>
      <ComboboxContent className="w-auto max-w-80 min-w-56">
        <ComboboxInput
          showTrigger={false}
          placeholder={t('table.search')}
          aria-label={label}
        />
        <ComboboxEmpty>{t('table.noResults')}</ComboboxEmpty>
        <ComboboxList>
          {(option: FilterOption<T>) => (
            <ComboboxItem key={option.value} value={option}>
              {option.icon}
              <span className="truncate">{option.label}</span>
            </ComboboxItem>
          )}
        </ComboboxList>
        {value.length > 0 && (
          <div className="border-t p-1">
            <Button
              variant="ghost"
              size="sm"
              className="w-full"
              onClick={() => onChange(undefined)}
            >
              {t('table.clearSelection')}
            </Button>
          </div>
        )}
      </ComboboxContent>
    </Combobox>
  )
}
