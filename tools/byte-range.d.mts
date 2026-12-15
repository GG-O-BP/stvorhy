export function byteRange(
  header: string | null | undefined,
  size: number,
):
  | { status: 206; start: number; end: number; headers: Record<string, string> }
  | { status: 416; start?: undefined; end?: undefined; headers: Record<string, string> }
  | undefined
