import { createContext, use } from 'react'

/**
 * Put in front of the ids of every field below it, for a form that is on the
 * page together with another one that has fields of the same name.
 */
export const FieldIdPrefix = createContext('')

export function useFieldId(name: string): string {
  return use(FieldIdPrefix) + name
}
