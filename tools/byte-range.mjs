// A single file range for media decoders. Ignore unsupported units and multipart requests.
export function byteRange(header, size) {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header?.trim() ?? '')
  if (!match || (!match[1] && !match[2])) return
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]))
  const end = match[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1
  if (start >= size || start > end)
    return { status: 416, headers: { 'Content-Range': 'bytes */' + size, 'Content-Length': '0' } }
  return {
    start,
    end,
    status: 206,
    headers: {
      'Content-Range': 'bytes ' + start + '-' + end + '/' + size,
      'Content-Length': String(end - start + 1),
    },
  }
}
