export const layouts = ['pitch', 'spectrum', 'combined'] as const
export type Layout = (typeof layouts)[number]
export const layoutNames = {
  pitch: '피치-볼륨',
  spectrum: '스펙트로그램-파형',
  combined: '통합',
}
