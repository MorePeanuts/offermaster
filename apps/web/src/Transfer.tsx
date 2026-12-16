import { useMemo, useState } from 'react'
import { Modal } from 'antd'
import { Download, Upload } from 'lucide-react'
import { stages, type Application, type Draft, type Stage } from '@offermaster/contracts'
import { convert, fingerprint, labels, parseSheet, parseStage, writeCsv, type Column } from './csv'
import { messageOf } from './client'

function download(text: string, name: string) {
  const anchor = document.createElement('a')
  anchor.download = name + '.csv'
  anchor.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }))
  anchor.click()
  setTimeout(() => URL.revokeObjectURL(anchor.href), 1000)
}
export function exportCsv(items: Draft[]) {
  download(writeCsv(items), 'OfferMaster-申请及日程')
}

interface Props {
  apps: Application[]
  timezone: string
  close: () => void
  notify: (text: string) => void
  apply: (items: Draft[]) => Promise<{ importId: string }>
  undo: (id: string) => Promise<{ deleted: number; skipped: number }>
}
type Sheet = ReturnType<typeof parseSheet>
type Row = { item?: Draft; duplicate?: boolean; error?: string }
const sample =
  '公司,岗位,类型,阶段,面试时间,计划,城市\r\n星屿科技,数据分析,实习,二面,2027-03-23 14:00,春季实习,上海'
export function Transfer({ apps, timezone, apply, undo, close, notify }: Props) {
  const [text, setText] = useState('')
  const [sheet, setSheet] = useState<Sheet>()
  const [map, setMap] = useState<Record<string, Stage>>({})
  const [keep, setKeep] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [confirmId, setConfirmId] = useState('')
  const [zone, setZone] = useState(timezone)
  const groups = new Map<string, { count: number; at: string }>()
  for (const a of apps) {
    if (!a.importId) continue
    groups.set(a.importId, { count: 1 + (groups.get(a.importId)?.count || 0), at: a.createdAt })
  }
  const review = useMemo(() => {
    if (!sheet) return
    const { names, rows, mapping } = sheet
    const cols = mapping.filter((k) => !['custom', 'ignore'].includes(k))
    if (!cols.includes('company')) return { error: '请指定一列作为公司或申请名称' }
    if (new Set(cols).size < cols.length) return { error: '多个表头映射到了同一字段，请调整' }
    const stageIndex = mapping.indexOf('stage')
    const unknown = new Set<string>()
    const seen = new Set(apps.map(fingerprint))
    const preview = rows.map((row): Row => {
      const raw = row[stageIndex]?.trim()
      if (raw && !parseStage(raw)) unknown.add(raw)
      try {
        const item = convert(row, names, mapping, zone, map)
        const key = fingerprint(item)
        const duplicate = seen.has(key)
        seen.add(key)
        return { item, duplicate }
      } catch (e) {
        return { error: messageOf(e) }
      }
    })
    return { preview, unknown: [...unknown] }
  }, [sheet, apps, map, zone])

  const valid =
    review?.preview?.flatMap((row) => (row.item && (!row.duplicate || keep) ? [row.item] : [])) ??
    []
  const repeats = review?.preview?.filter((r) => r.duplicate).length
  async function run(fn: () => Promise<void>) {
    setBusy(true)
    setError('')
    try {
      await fn()
    } catch (e) {
      setError(messageOf(e))
    } finally {
      setBusy(false)
    }
  }
  function reset() {
    setSheet(undefined)
    setMap({})
    setKeep(false)
    setConfirmId('')
    setError('')
  }
  return (
    <Modal
      centered
      open
      width={760}
      title="从表格导入"
      footer={null}
      closable={!busy}
      onCancel={() => {
        if (!busy) close()
      }}
    >
      <div className="stack transfer">
        {!sheet ? (
          <>
            <div className="shell-row">
              <label className="shell-btn file-btn">
                <Upload size={16} />
                选择 UTF-8 CSV 文件
                <input
                  type="file"
                  accept=".csv,.tsv,.txt"
                  disabled={busy}
                  onChange={(e) => {
                    const file = e.target.files?.[0]
                    e.target.value = ''
                    if (file)
                      void run(async () => {
                        if (file.size > 5 * 1024 * 1024) throw new Error('文件不能超过 5 MB')
                        const raw = await file.text()
                        if (raw.includes('�')) throw new Error('请将文件另存为 UTF-8 CSV 后重试')
                        setText(raw)
                        setSheet(parseSheet(raw))
                      })
                  }}
                />
              </label>
              <button
                className="link-btn"
                onClick={() => download('\uFEFF' + sample, 'OfferMaster-模板')}
              >
                <Download size={15} />
                下载模板
              </button>
            </div>
            <label>
              或从 Excel 复制包含表头的单元格
              <textarea
                rows={5}
                placeholder={sample}
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
            </label>
            <small>
              首行是表头，每次最多 500 条。日期格式为 YYYY-MM-DD，时间格式为 YYYY-MM-DD HH:mm。
            </small>
            <div>
              <button
                className="shell-btn primary"
                disabled={busy || !text.trim()}
                onClick={() => run(async () => setSheet(parseSheet(text)))}
              >
                预览导入
              </button>
            </div>
            {groups.size > 0 && (
              <details>
                <summary>已导入的批次（{groups.size}）</summary>
                <p>撤销将删除本批次未编辑的申请和日程，之后修改过的申请会保留。</p>
                {[...groups].map(([id, g]) => (
                  <div key={id} className="shell-row batch-row">
                    <span>
                      {new Date(g.at).toLocaleString('zh-CN', { timeZone: timezone })} · {g.count}{' '}
                      条
                    </span>
                    {confirmId !== id ? (
                      <button className="shell-btn" onClick={() => setConfirmId(id)}>
                        撤销该批次
                      </button>
                    ) : (
                      <button
                        className="shell-btn"
                        disabled={busy}
                        onClick={() =>
                          run(async () => {
                            const r = await undo(id)
                            notify('已撤销 ' + r.deleted + ' 条，保留已编辑的 ' + r.skipped + ' 条')
                            close()
                          })
                        }
                      >
                        确认撤销
                      </button>
                    )}
                  </div>
                ))}
              </details>
            )}
          </>
        ) : (
          <>
            <div className="shell-row">
              <b>核对字段映射</b>
              <button className="link-btn" disabled={busy} onClick={reset}>
                返回修改原文
              </button>
            </div>
            <div className="map-grid">
              {sheet.names.map((name, i) => (
                <label key={i}>
                  {name}
                  <select
                    disabled={busy}
                    value={sheet.mapping[i]}
                    onChange={(e) => {
                      setSheet({
                        ...sheet,
                        mapping: sheet.mapping.map((key, n) =>
                          n === i ? (e.target.value as Column) : key,
                        ),
                      })
                    }}
                  >
                    {Object.entries(labels).map(([key, title]) => (
                      <option value={key} key={key}>
                        {title}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
              <label>
                日期时区
                <select value={zone} onChange={(e) => setZone(e.target.value)}>
                  {[...new Set([timezone, 'UTC', ...Intl.supportedValuesOf('timeZone')])].map(
                    (z) => (
                      <option key={z}>{z}</option>
                    ),
                  )}
                </select>
              </label>
              {review?.unknown?.map((raw) => (
                <label key={raw}>
                  阶段「{raw}」
                  <select
                    value={Object.hasOwn(map, raw) ? map[raw] : ''}
                    onChange={(e) => setMap({ ...map, [raw]: e.target.value as Stage })}
                  >
                    <option value="">选择对应阶段</option>
                    {stages.map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
            {review?.error && (
              <div role="alert" className="form-error">
                {review.error}
              </div>
            )}
            {!!repeats && (
              <label className="tick">
                <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} />
                同时导入 {repeats} 条疑似重复申请
              </label>
            )}
            <div className="preview-list">
              {review?.preview?.map((r, i) => (
                <div key={i} className="shell-row">
                  <span>
                    第 {i + 2} 行　
                    {r.item &&
                      [r.item.company, r.item.role, r.item.stage].filter(Boolean).join(' · ')}
                  </span>
                  {r.error ? (
                    <span className="form-error">{r.error}</span>
                  ) : (
                    <small>
                      {r.duplicate && !keep
                        ? '重复，跳过'
                        : (r.item?.activities.length || 0) + ' 项日程'}
                    </small>
                  )}
                </div>
              ))}
            </div>
            <div className="shell-row">
              <small>
                共 {sheet.rows.length} 行，跳过 {sheet.rows.length - valid.length}{' '}
                行。确认后按日程配置生成提醒。
              </small>
              <button
                className="shell-btn primary"
                disabled={busy || !valid.length}
                onClick={() =>
                  run(async () => {
                    await apply(valid)
                    notify('已导入 ' + valid.length + ' 条申请，可在导入窗口撤销')
                    close()
                  })
                }
              >
                确认导入 {valid.length} 条
              </button>
            </div>
          </>
        )}
        {error && (
          <div role="alert" className="form-error">
            {error}
          </div>
        )}
      </div>
    </Modal>
  )
}
