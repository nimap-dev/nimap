/** A calendar day as a date input and the address bar hold it. */
export const DAY = /^\d{4}-\d{2}-\d{2}$/

/** The start of a calendar day in local time, as the API takes it. */
export function dayStart(day: string, offset = 0) {
  const [year, month, date] = day.split('-').map(Number)
  return new Date(year, month - 1, date + offset).toISOString()
}
