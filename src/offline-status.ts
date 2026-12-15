type Update = 'ready' | 'waiting'

// Browser events can arrive between updates to the worker's state and the
// registration's installing/waiting/active properties. Observe both sources.
export function observeRegistration(
  reg: ServiceWorkerRegistration,
  service: ServiceWorkerContainer,
  status: (value: Update) => void,
  signal: AbortSignal,
) {
  const options = { signal }
  const watched = new WeakSet<ServiceWorker>()
  let installed: ServiceWorker | undefined
  const read = (event?: Event) => {
    if (signal.aborted) return
    for (const worker of [reg.installing, reg.waiting, reg.active]) {
      if (!worker || watched.has(worker)) continue
      watched.add(worker)
      worker.addEventListener('statechange', read, options)
    }
    if (event?.type === 'statechange') {
      const changed = event.target as ServiceWorker
      if (changed.state === 'installed') installed = changed
    }
    const update = [reg.waiting, reg.installing, installed].find(
      (w) => w && w !== reg.active && w.state === 'installed',
    )
    if (reg.active && update) status('waiting')
    else if (reg.active?.state === 'activated' && !reg.installing) status('ready')
  }
  reg.addEventListener('updatefound', read, options)
  service.addEventListener('controllerchange', read, options)
  read()
}
