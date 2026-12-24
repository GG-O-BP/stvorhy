import { Classroom, ClassEntry } from './Classroom.tsx'
import { Today, Training } from './Training.tsx'
import { SongPractice } from './SongPractice.tsx'
import { Review } from './Review.tsx'
import { Lessons } from './Lessons.tsx'
import type { pages } from './session.ts'

export { Toolbox } from './tools/Toolbox.tsx'
export { Classroom, ClassEntry }
export const panels = {
  오늘: Today,
  훈련: Training,
  '곡 연습': SongPractice,
  복습: Review,
  레슨: Lessons,
} satisfies Record<(typeof pages)[number], typeof Today>
