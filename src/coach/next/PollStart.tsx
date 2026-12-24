import { useContext } from 'react'
import { ClassEntry } from '../Classroom.tsx'
import { ClassroomJoin, PollInfo } from './Poll.tsx'
import { tr } from '../tools/catalog.ts'
export default function PollStart() {
  const join = useContext(ClassroomJoin)
  return (
    <>
      <p>
        {tr(
          '학생이 입장하면 강사 화면에 박자와 리듬 질문이 나타납니다. 시범을 들려준 뒤 하나를 고르고 전원에게 보내세요. 투표에는 영상·음성이 필요 없습니다.',
          'After students join, choose a beat or rhythm poll and send it to everyone. Polls do not use camera or microphone.',
          '生徒の入室後、拍かリズムの質問を選んで全員に送信。投票に映像や音声は不要です。',
        )}
      </p>
      {join && <ClassEntry join={join} />}
      <PollInfo />
    </>
  )
}
