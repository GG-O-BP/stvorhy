import { ui, type Key } from './index.ts'

// Only presentation changes. Keep column order, units, decimal points, and
// the original machine headers available for existing analysis pipelines.
const headings = {
  track: '트랙',
  time_s: '시각 (초)',
  f0_Hz: '기본 주파수 (Hz)',
  F0_Hz: '기본 주파수 (Hz)',
  rms_dBFS: '평균 음량 (dBFS)',
  peak_dBFS: '최대 음량 (dBFS)',
  guide_Hz: '가이드 음높이 (Hz)',
  guide_dBFS: '가이드 음량 (dBFS)',
  technique: '발성 테크닉',
  pitch_confidence: '음높이 신뢰도',
  distortion_score: '왜곡 점수',
  ring_ratio: '링 대역 비율',
  centroid_Hz: '스펙트럼 중심 (Hz)',
  vibrato_Hz: '비브라토 속도 (Hz)',
  belt_score: '벨팅 점수',
  breathy_score: '브레시 점수',
  timbre_belt: '음색 모델 벨팅 점수',
  timbre_breathy: '음색 모델 브레시 점수',
  mid_ratio: '중역 비율',
  air_ratio: '고역 비율',
  voicing: '유성 신뢰도',
  support_of_3: '일치한 분석기 수 (3개 중)',
  engine: '분석 엔진',
  gate_dBFS: '입력 감지 기준 (dBFS)',
  from_s: '시작 (초)',
  to_s: '끝 (초)',
  low_Hz: '하한 (Hz)',
  high_Hz: '상한 (Hz)',
  axis: '가로축',
  position: '위치',
  partial: '배음 번호',
} as const satisfies Record<string, Key>
export function csvHeader(original: string, technical: boolean) {
  if (technical) return original
  return original
    .split(',')
    .map((id) => {
      if (Object.hasOwn(headings, id)) return ui(headings[id as keyof typeof headings])
      return id.replace('_Hz', ' (Hz)').replace(/^fft$/, 'FFT')
    })
    .join(',')
}
