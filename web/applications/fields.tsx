import { useId } from 'react'
import { Plus, X } from 'lucide-react'

const examples: Record<string, string[]> = {
  校招: ['毕业届别', '第一志愿', '网申编号'],
  社招: ['推荐人', '薪酬备注', '可到岗日期'],
  实习: ['每周天数', '实习起止', '转正机会'],
  项目申请: ['推荐人', '材料清单', '提交编号'],
}

export type FieldPair = [name: string, value: string]

export function validateFields(fields: FieldPair[]) {
  const keys = new Set<string>()
  for (const [raw, value] of fields) {
    const key = raw.trim()
    if (!key && !value.trim()) continue
    if (!key) return '请为补充信息填写字段名'
    if (key === '__proto__') return '请使用其他字段名'
    if (key.length > 500 || value.length > 20000)
      return '字段名最多 500 个字符，内容最多 20000 个字符'
    if (keys.has(key)) return '字段名「' + key + '」重复了，请合并或重命名'
    keys.add(key)
  }
  return ''
}

export function ExtraFields({
  type,
  fields,
  change,
}: {
  type: string
  fields: FieldPair[]
  change: (fields: FieldPair[]) => void
}) {
  const list = useId()
  return (
    <section className="om-fields">
      <div className="om-inline">
        <strong>补充信息</strong>
        <button type="button" className="om-link" onClick={() => change([...fields, ['', '']])}>
          <Plus size={14} />
          添加字段
        </button>
      </div>
      <datalist id={list}>
        {(examples[type] || []).map((key) => (
          <option key={key} value={key} />
        ))}
      </datalist>
      {fields.map(([name, value], i) => (
        <div key={i} className="om-field-pair">
          <input
            aria-label={'字段名 ' + (i + 1)}
            list={list}
            value={name}
            placeholder={examples[type]?.[0] || '字段名'}
            onChange={(e) =>
              change(fields.map((pair, j) => (j === i ? [e.target.value, value] : pair)))
            }
          />
          <textarea
            rows={1}
            aria-label={'字段内容 ' + (i + 1)}
            value={value}
            placeholder="字段内容"
            onChange={(e) =>
              change(fields.map((pair, j) => (j === i ? [name, e.target.value] : pair)))
            }
          />
          <button
            type="button"
            aria-label={'移除字段 ' + (i + 1)}
            className="om-icon"
            onClick={() => change(fields.filter((_, j) => i !== j))}
          >
            <X size={15} />
          </button>
        </div>
      ))}
    </section>
  )
}
