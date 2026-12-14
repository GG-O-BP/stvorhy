import { useEffect, useState } from 'react'
import { FolderOpen, Music2, Pencil, Save, Trash2, Users } from 'lucide-react'
import { seconds } from './audio/core.ts'
import { songList, type SongInfo } from './library.ts'
import type { Studio } from './studio.ts'

export function SongLibrary({ s }: { s: Studio }) {
  const [items, setItems] = useState<SongInfo[]>()
  const [error, setError] = useState(false)
  const [revision, refresh] = useState(0)
  const [query, search] = useState('')
  const [editing, edit] = useState('')
  const [deleting, confirm] = useState('')
  const [title, rename] = useState('')
  const [busy, setBusy] = useState(false)
  const profile = s.prefs.profile
  const saving = s.library?.state === 'saving'
  useEffect(() => {
    let active = true
    if (!saving)
      songList(profile)
        .then((list) => {
          if (active) {
            setItems(list)
            setError(false)
          }
        })
        .catch(() => {
          if (active) setError(true)
        })
    return () => {
      active = false
    }
  }, [profile, revision, s.library])
  async function update(job: () => Promise<void>) {
    setBusy(true)
    try {
      await job()
      edit('')
      confirm('')
      refresh((n) => n + 1)
    } catch {
      s.notify('보관함을 변경하지 못했습니다. 저장 공간과 권한을 확인하세요.')
    } finally {
      setBusy(false)
    }
  }
  const matches = items?.filter((item) => item.name.toLowerCase().includes(query.trim().toLowerCase()))
  return (
    <>
      <button className="list-row" onClick={() => s.open('profiles')}>
        <Users />
        {profile}
        <small>수강생 변경</small>
      </button>
      <p>불러온 곡과 편집한 발음은 이 기기에 자동 저장됩니다. 녹음은 레슨 기록에서 따로 열 수 있습니다.</p>
      {s.canSaveSong && s.library?.state !== 'saved' && (
        <button
          className="primary full"
          disabled={saving || busy}
          onClick={() => {
            search('')
            void s.keepSong(true)
          }}
        >
          <Save />
          {saving ? '저장 중…' : s.library ? '현재 곡 다시 저장' : '현재 곡 저장'}
        </button>
      )}
      {error ? (
        <div className="stack">
          <p role="alert">곡 보관함을 읽지 못했습니다. 기기의 저장 공간과 권한을 확인하세요.</p>
          <button className="mini" onClick={() => refresh((n) => n + 1)}>
            다시 시도
          </button>
        </div>
      ) : !items ? (
        <small>곡 목록을 불러오는 중…</small>
      ) : items.length === 0 ? (
        <div className="empty">
          <Music2 />
          <h3>아직 저장한 곡이 없어요</h3>
          <button className="mini active" onClick={() => s.open('import')}>
            새 곡 불러오기
          </button>
        </div>
      ) : (
        <>
          {(items.length > 4 || query) && (
            <input
              type="search"
              aria-label="곡 이름 검색"
              placeholder="곡 이름 검색"
              value={query}
              onChange={(e) => {
                search(e.target.value)
                edit('')
                confirm('')
              }}
            />
          )}
          {!matches?.length && <p>일치하는 곡이 없습니다.</p>}
          {matches?.map((item) => (
            <article className="record saved-song" key={item.id}>
              <div className="row spread">
                <strong>{item.name}</strong>
                {s.library?.id === item.id && s.library.state === 'saved' && (
                  <small className="current-song">현재 곡</small>
                )}
              </div>
              <p>
                {[
                  seconds(item.duration),
                  item.hasGuide && '가이드',
                  item.hasBacking && '반주',
                  item.lyrics && '한글 발음',
                  item.tempo !== 1 && item.tempo + '×',
                  item.key && (item.key > 0 ? '+' : '') + item.key + '키',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
              <small>
                {new Date(item.updated).toLocaleString('ko-KR', { dateStyle: 'short', timeStyle: 'short' })}{' '}
                저장
              </small>
              {editing === item.id ? (
                <form
                  className="row"
                  onSubmit={(e) => {
                    e.preventDefault()
                    void update(() => s.renameSong(item, title.trim()))
                  }}
                >
                  <input
                    aria-label="곡 이름"
                    value={title}
                    onChange={(e) => rename(e.target.value)}
                    maxLength={180}
                  />
                  <button className="mini active" disabled={busy || !title.trim()}>
                    이름 저장
                  </button>
                  <button type="button" className="mini" disabled={busy} onClick={() => edit('')}>
                    취소
                  </button>
                </form>
              ) : deleting === item.id ? (
                <>
                  <p>보관함에서 이 곡을 삭제할까요? 레슨 기록은 유지됩니다.</p>
                  <div className="row">
                    <button className="mini" disabled={busy} onClick={() => confirm('')}>
                      취소
                    </button>
                    <button
                      className="mini delete"
                      disabled={busy}
                      onClick={() =>
                        update(async () => {
                          await s.deleteSong(item.id)
                          s.notify('곡을 삭제했습니다.')
                        })
                      }
                    >
                      삭제 확인
                    </button>
                  </div>
                </>
              ) : (
                <div className="row">
                  <button
                    className="mini active"
                    disabled={saving || busy}
                    onClick={() => s.loadSong(item.id)}
                  >
                    <FolderOpen />
                    열기
                  </button>
                  <button
                    className="mini"
                    disabled={saving || busy}
                    onClick={() => {
                      rename(item.name)
                      edit(item.id)
                      confirm('')
                    }}
                  >
                    <Pencil />
                    이름 변경
                  </button>
                  <button
                    title="곡 삭제"
                    className="delete"
                    disabled={saving || busy}
                    onClick={() => {
                      confirm(item.id)
                      edit('')
                    }}
                  >
                    <Trash2 />
                  </button>
                </div>
              )}
            </article>
          ))}
        </>
      )}
    </>
  )
}
