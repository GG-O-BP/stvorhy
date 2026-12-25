import { modelVersions, appVersion } from './installed.generated.ts'
const files: Record<string, string[]> = {
  solo: ['swift-f0'],
  swift: ['swift-f0'],
  SwiftF0: ['swift-f0'],
  rmvpe: ['rmvpe'],
  fcpe: ['fcpe'],
  mftfa: ['mftfa_b'],
  split: ['mamba_b', 'mftfa_b'],
}
export function detector(method?: string) {
  const name = method || 'DSP'
  return [
    name === 'solo' || name === 'swift' ? 'SwiftF0' : name,
    'Stvorhy ' + appVersion,
    ...(files[name] ?? []).map((f) => f + '@' + (modelVersions[f] ?? '?')),
  ].join(' · ')
}
