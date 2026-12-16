import { useMemo, useState } from 'react'
import {
  Alert,
  Button,
  Checkbox,
  Collapse,
  Input,
  Modal,
  Popconfirm,
  Select,
  Table,
  Tag,
  Upload,
} from 'antd'
import { options, ZoneSelect } from './controls'
import { Download, Upload as UploadIcon } from 'lucide-react'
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
              <Upload
                accept=".csv,.tsv,.txt"
                disabled={busy}
                maxCount={1}
                showUploadList={false}
                beforeUpload={(file) => {
                  void run(async () => {
                    if (file.size > 5 * 1024 * 1024) throw new Error('文件不能超过 5 MB')
                    const raw = await file.text()
                    if (raw.includes('�')) throw new Error('请将文件另存为 UTF-8 CSV 后重试')
                    setText(raw)
                    setSheet(parseSheet(raw))
                  })
                  return Upload.LIST_IGNORE
                }}
              >
                <Button disabled={busy} icon={<UploadIcon size={16} />}>
                  选择 UTF-8 CSV 文件
                </Button>
              </Upload>
              <Button type="link" onClick={() => download('\uFEFF' + sample, 'OfferMaster-模板')}>
                <Download size={15} />
                下载模板
              </Button>
            </div>
            <label>
              或从 Excel 复制包含表头的单元格
              <Input.TextArea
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
              <Button
                type="primary"
                disabled={busy || !text.trim()}
                onClick={() => run(async () => setSheet(parseSheet(text)))}
              >
                预览导入
              </Button>
            </div>
            {groups.size > 0 && (
              <Collapse
                size="small"
                items={[
                  {
                    key: 'batches',
                    label: '已导入的批次（' + groups.size + '）',
                    children: (
                      <>
                        <p>撤销将删除本批次未编辑的申请和日程，之后修改过的申请会保留。</p>
                        {[...groups].map(([id, g]) => (
                          <div key={id} className="shell-row batch-row">
                            <span>
                              {new Date(g.at).toLocaleString('zh-CN', { timeZone: timezone })} ·{' '}
                              {g.count} 条
                            </span>
                            <Popconfirm
                              title="撤销这批导入？"
                              description="仅删除未编辑的申请及其日程。"
                              okText="确认撤销"
                              okButtonProps={{ danger: true }}
                              disabled={busy}
                              onConfirm={() =>
                                run(async () => {
                                  const { deleted, skipped } = await undo(id)
                                  notify(
                                    '已撤销 ' + deleted + ' 条，保留已编辑的 ' + skipped + ' 条',
                                  )
                                  close()
                                })
                              }
                            >
                              <Button disabled={busy}>撤销该批次</Button>
                            </Popconfirm>
                          </div>
                        ))}
                      </>
                    ),
                  },
                ]}
              />
            )}
          </>
        ) : (
          <>
            <div className="shell-row">
              <b>核对字段映射</b>
              <Button type="link" disabled={busy} onClick={reset}>
                返回修改原文
              </Button>
            </div>
            <div className="map-grid">
              {sheet.names.map((name, i) => (
                <label key={i}>
                  {name}
                  <Select<Column>
                    aria-label={name}
                    disabled={busy}
                    value={sheet.mapping[i]}
                    showSearch={{ optionFilterProp: 'label' }}
                    options={Object.entries(labels).map(([value, label]) => ({
                      value: value as Column,
                      label,
                    }))}
                    onChange={(value) =>
                      setSheet({
                        ...sheet,
                        mapping: sheet.mapping.map((key, n) => (n === i ? value : key)),
                      })
                    }
                  />
                </label>
              ))}
              <label>
                日期时区
                <ZoneSelect label="日期时区" value={zone} onChange={setZone} />
              </label>
              {review?.unknown?.map((raw) => (
                <label key={raw}>
                  阶段「{raw}」
                  <Select<Stage>
                    aria-label={'阶段「' + raw + '」'}
                    placeholder="选择对应阶段"
                    options={options(stages)}
                    value={Object.hasOwn(map, raw) ? map[raw] : undefined}
                    onChange={(value) => setMap({ ...map, [raw]: value })}
                  />
                </label>
              ))}
            </div>
            {review?.error && <Alert type="error" title={review.error} showIcon />}
            {!!repeats && (
              <Checkbox checked={keep} onChange={(e) => setKeep(e.target.checked)}>
                同时导入 {repeats} 条疑似重复申请
              </Checkbox>
            )}
            {review?.preview && (
              <Table<Row & { line: number }>
                aria-label="导入预览"
                size="small"
                rowKey="line"
                dataSource={review.preview.map((r, i) => ({ ...r, line: i + 2 }))}
                pagination={false}
                scroll={{ y: '28dvh' }}
                columns={[
                  { title: '行号', dataIndex: 'line', width: 60 },
                  {
                    title: '申请',
                    render: (_, r) =>
                      r.item &&
                      [r.item.company, r.item.role, r.item.stage].filter(Boolean).join(' · '),
                  },
                  {
                    title: '导入结果',
                    render: (_, r) =>
                      r.error ? (
                        <span role="alert">{r.error}</span>
                      ) : r.duplicate && !keep ? (
                        <Tag color="orange">重复，跳过</Tag>
                      ) : (
                        (r.item?.activities.length || 0) + ' 项日程'
                      ),
                  },
                ]}
              />
            )}
            <div className="shell-row">
              <small>
                共 {sheet.rows.length} 行，跳过 {sheet.rows.length - valid.length}{' '}
                行。确认后按日程配置生成提醒。
              </small>
              <Button
                type="primary"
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
              </Button>
            </div>
          </>
        )}
        {error && <Alert type="error" title={error} showIcon />}
      </div>
    </Modal>
  )
}
