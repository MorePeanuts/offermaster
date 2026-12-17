import { useState } from 'react'
import { Button, Modal, Segmented, Table } from 'antd'
import { ChartNoAxesColumn } from 'lucide-react'
import type { Application } from '@offermaster/contracts'
import { summarize } from './logic'

export function ApplicationSummary({
  apps,
  filtered,
}: {
  apps: Application[]
  filtered: Application[]
}) {
  const [open, setOpen] = useState(false)
  const [scope, setScope] = useState<'all' | 'filtered'>('all')
  const [group, setGroup] = useState<'channel' | 'role'>('channel')
  const records = scope === 'all' ? apps : filtered
  const groups = new Map<string, Application[]>()
  for (const app of records) {
    const key = app[group].trim() || '未填写'
    const current = groups.get(key)
    if (current) current.push(app)
    else groups.set(key, [app])
  }
  const rows = [...groups]
    .map(([name, items]) => ({ name, ...summarize(items) }))
    .sort((a, b) => b.sent - a.sent)
  const summary = summarize(records)
  const rate = (n: number, total: number) =>
    total ? n + ' · ' + Math.round((n / total) * 100) + '%' : '—'
  return (
    <>
      <Button
        className="om-stats"
        icon={<ChartNoAxesColumn size={16} />}
        onClick={() => setOpen(true)}
      >
        投递概览
      </Button>
      <Modal
        open={open}
        centered
        width={690}
        title="投递概览"
        onCancel={() => setOpen(false)}
        footer={null}
      >
        <div className="om-overview">
          <Segmented
            value={scope}
            options={[
              { value: 'all', label: '全部申请（含已结束）' },
              { value: 'filtered', label: '当前筛选' },
            ]}
            onChange={setScope}
          />
          <div className="om-totals">
            {Object.entries({
              已投递: summary.sent,
              '测评 / 材料': summary.exam,
              '面试 / 沟通': summary.interview,
              '已获 Offer': summary.offer,
            }).map(([name, value]) => (
              <div key={name}>
                <span>{name}</span>
                <strong>{value}</strong>
              </div>
            ))}
          </div>
          <Segmented
            value={group}
            options={[
              { value: 'channel', label: '按渠道' },
              { value: 'role', label: '按岗位' },
            ]}
            onChange={setGroup}
          />
          <Table
            size="small"
            pagination={false}
            scroll={{ x: 465, y: 230 }}
            dataSource={rows}
            rowKey="name"
            columns={[
              { title: group === 'role' ? '岗位' : '渠道', dataIndex: 'name', ellipsis: true },
              { title: '已投递', dataIndex: 'sent', width: 75 },
              { title: '测评 / 材料', width: 110, render: (_, r) => rate(r.exam, r.sent) },
              { title: '面试 / 沟通', width: 110, render: (_, r) => rate(r.interview, r.sent) },
              { title: 'Offer', dataIndex: 'offer', width: 70 },
            ]}
          />
          <div className="om-toned">
            按当前阶段和保留的环节统计，每份申请在每个阶段只计一次。比例以该组已投递数为分母，跳过的阶段不补计。Offer
            只统计明确记录收到录用或已接受、拒绝、入职的申请。
          </div>
        </div>
      </Modal>
    </>
  )
}
