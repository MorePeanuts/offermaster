import { AutoComplete, DatePicker, Input, Select } from 'antd'
import luxon from '@rc-component/picker/generate/luxon'
import { useMemo, type KeyboardEvent } from 'react'
import { DateTime } from 'luxon'
import { timezoneChoices, zoneLabel } from './schedule/dates'

export function options<T extends string>(values: readonly T[]) {
  return values.map((value) => ({ value, label: value }))
}

// Enter confirms the picker input. Do not also submit the surrounding form.
export function confirmPicker(event: KeyboardEvent) {
  if (event.key === 'Enter') event.preventDefault()
}

export function pickerValue(iso: string) {
  if (!iso) return null
  const parsed = DateTime.fromISO(iso, { zone: 'utc' })
  return parsed.isValid ? parsed : null
}

// A picker edits wall-clock fields. Resolve the actual zone (and ambiguous offsets)
// only in buildActivity, even when the browser is in a different DST transition.
export const CalendarPicker = DatePicker.generatePicker<DateTime>({
  ...luxon,
  locale: {
    ...luxon.locale,
    parse: (locale, text, formats) => {
      for (const format of formats) {
        const parsed = DateTime.fromFormat(text, format, {
          locale: locale.replace('_', '-'),
          zone: 'utc',
        })
        if (parsed.isValid) return parsed
      }
      return null
    },
  },
})

export function ZoneSelect({
  label,
  value,
  onChange,
  className,
}: {
  label: string
  value: string
  onChange: (zone: string) => void
  className?: string
}) {
  const zones = useMemo(
    () =>
      timezoneChoices(value).map((zone) => {
        const name = zoneLabel(zone)
        return { value: zone, label: name === zone ? zone : name + ' · ' + zone }
      }),
    [value],
  )
  return (
    <Select
      aria-label={label}
      className={className}
      showSearch={{ optionFilterProp: 'label' }}
      value={value}
      onChange={onChange}
      options={zones}
    />
  )
}

export function Suggestions({
  label,
  value,
  onChange,
  choices,
  placeholder,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  choices: readonly string[]
  placeholder?: string
}) {
  return (
    <AutoComplete
      value={value}
      onChange={onChange}
      options={options(choices)}
      showSearch={{
        filterOption: (text, option) =>
          String(option?.value).toLowerCase().includes(text.toLowerCase()),
      }}
    >
      <Input aria-label={label} maxLength={500} placeholder={placeholder} />
    </AutoComplete>
  )
}
