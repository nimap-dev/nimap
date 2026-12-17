/**
 * The device a QR label leads to, from the address in its code. The host is
 * ignored, so labels keep working here after the server's address changes.
 */
export function deviceIdFromLabel(text: string): string | undefined {
  if (!URL.canParse(text)) return undefined

  return /\/api\/q\/d\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i.exec(
    new URL(text).pathname,
  )?.[1]
}
