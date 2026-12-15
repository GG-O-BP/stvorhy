// Only while the studio is open. Ignore camera changes and list reordering,
// but keep the first device (system default) distinct for each direction.
export function audioPorts(devices: Pick<MediaDeviceInfo, 'kind' | 'deviceId' | 'groupId'>[]) {
  return JSON.stringify(
    ['audioinput', 'audiooutput'].map((kind) => {
      const ports = devices
        .filter((d) => d.kind === kind && d.deviceId)
        .map((d) => [d.deviceId, d.groupId].join('/'))
      return ports.length ? [ports[0], ...ports.slice(1).sort()] : []
    }),
  )
}

export function watchAudioPorts(changed: () => void) {
  const media = navigator.mediaDevices
  if (!media?.enumerateDevices) return
  let last: string | undefined,
    request = 0
  const refresh = async (event?: Event) => {
    const current = ++request
    try {
      const devices = await media.enumerateDevices()
      if (current !== request) return
      const next = audioPorts(devices)
      // The initial microphone grant reveals previously anonymized devices.
      const known = last && last !== '[[],[]]'
      if (known && next !== last) changed()
      else if (!known && event?.type === 'devicechange' && next === last) changed()
      last = next
    } catch {
      if (current === request && event?.type === 'devicechange') changed()
    }
  }
  void refresh()
  media.addEventListener?.('devicechange', refresh)
  window.addEventListener('focus', refresh)
  return refresh
}
