// Wry turns an entire response into a Java byte[] before WebView can read
// it. Bound each JNI allocation independently of the model's full size.
export const modelPartSize = 4 * 1024 * 1024

export function modelPart(path: string, offset: number) {
  return path.slice(0, -5) + '.' + offset / modelPartSize + '.onnx'
}

export async function readModelParts(path: string, size: number) {
  const bytes = new Uint8Array(size)
  for (let offset = 0; offset < size; offset += modelPartSize) {
    const response = await fetch(modelPart(path, offset))
    const expected = Math.min(modelPartSize, size - offset)
    const chunk = response.ok && (await response.arrayBuffer())
    if (!chunk || chunk.byteLength !== expected) throw Error('분석 모델 파일을 확인하세요.')
    bytes.set(new Uint8Array(chunk), offset)
  }
  return bytes
}
