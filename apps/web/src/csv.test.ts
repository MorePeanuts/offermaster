import { withNamedStep } from '@offermaster/domain'
import { describe, it, expect } from 'vitest'
import { emptyDraft, type Stage } from '@offermaster/contracts'
import { convert, parseSheet, writeCsv, fingerprint } from './csv'
function parse(text: string, zone = 'Asia/Shanghai', stages: Record<string, Stage> = {}) {
  const { rows, names, mapping } = parseSheet(text)
  return rows.map((row) => convert(row, names, mapping, zone, stages))
}

describe('表格迁移', () => {
  it('读取常见的 Excel 单位数月份、日期和小时，避免猜测未提供的年份', () => {
    const [a] = parse('公司,面试时间\n天禾,2027/3/7 9:00')
    expect(a.activities[0].start).toBe('2027-03-07T01:00:00.000Z')
    expect(() => parse('公司,面试时间\n天禾,3/7 9:00')).toThrow('格式无效')
  })
  it('识别剪贴板的制表符和额外表头，区分同公司多岗位及批次', () => {
    const rows = parse(
      '公司\t岗位\t批次\t招聘编号\n天禾\t前端\t秋\t001\n天禾\t产品\t秋\t\n天禾\t前端\t春\t002',
    )
    expect(rows[0].extra).toEqual({ 招聘编号: '001' })
    expect(new Set(rows.map(fingerprint)).size).toBe(3)
    expect(fingerprint(rows[0])).toBe(
      fingerprint({ ...rows[0], company: '天禾 ', notes: '新备注' }),
    )
  })
  it('要求用户映射未知阶段，保留原环节并按所选时区解析多项安排', () => {
    const text = '公司,阶段,面试时间,跟进日期\n天禾,主管加面,2027-02-09 10:30,2027-02-10'
    expect(() => parse(text)).toThrow('需要映射阶段')
    const [item] = parse(text, undefined, { 主管加面: '面试 / 沟通' })
    expect(item.step).toBe('主管加面')
    expect(item.activities[0].start).toBe('2027-02-09T02:30:00.000Z')
    expect(item.activities[1]).toMatchObject({
      start: '2027-02-10',
      dateOnly: true,
      kind: 'followup',
    })
  })
  it('拒绝缺失公司、非法日期、时区跳变和不安全的链接', () => {
    expect(() => parse('公司,岗位\n,算法')).toThrow('缺少公司')
    expect(() => parse('公司,面试日期\n天禾,2027-02-29')).toThrow('格式无效')
    expect(() => parse('公司,笔试时间\n天禾,2027-03-14 02:30', 'America/New_York')).toThrow(
      '格式无效',
    )
    expect(() => parse('公司,链接\n天禾,javascript:alert(1)')).toThrow('链接')
    expect(() => parseSheet('公司\n' + '天禾\n'.repeat(501))).toThrow('500')
  })
  it('能从 CSV 还原标签、补充字段、带换行的引号和完整日程', () => {
    const [item] = parse('公司,笔试时间,自定义\n星屿,2027-04-09 13:00,允许远程')
    item.tags = ['校招,春季', 'AI']
    item.notes = '“技术”\n会场 "B"'
    expect(parse(writeCsv([item]))).toEqual([item])
  })
  it('保留独立环节、待办归属和自动下一步设置', () => {
    const [base] = parse('公司,阶段,面试时间\n星屿,二面,2031-08-05 10:00')
    const id = crypto.randomUUID()
    const draft = withNamedStep(base, '2026-12-17T08:00:00.000Z', id)
    draft.activities[0].stepId = id
    expect(parse(writeCsv([draft]))).toEqual([draft])
  })
  it('阻止在表格中把用户输入解释为公式', () => {
    const csv = writeCsv([{ ...emptyDraft(), company: '=1+1', notes: '  @SUM(B2)' }])
    expect(csv).toContain("'=1+1")
    expect(csv).toContain("'  @SUM")
  })
})
