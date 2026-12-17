import { fixedSession } from '@offermaster/domain'
import { DateTime } from 'luxon'
import type { Activity } from '@offermaster/contracts'
import { activityText } from './logic'

function escapeText(value: string) {
  return value.replace(/([\\,;])/g, '\\$1').replace(/\r\n|\n|\r/g, '\\n')
}

// RFC 5545 folds at 75 octets, not 75 characters. Never split a UTF-8 code point.
function fold(line: string) {
  const encoder = new TextEncoder()
  let out = '',
    bytes = 0
  for (const ch of line) {
    const size = encoder.encode(ch).length
    if (bytes + size > 75) {
      out += '\r\n '
      bytes = 1
    }
    out += ch
    bytes += size
  }
  return out
}

export function calendarFile(item: Activity, company: string) {
  const utc = (date: DateTime) => date.toUTC().toFormat("yyyyMMdd'T'HHmmss'Z'")
  const describe =
    item.kind === 'window' ? activityText(item, item.timezone) + ' · ' + item.timezone : ''
  item = fixedSession(item)
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//OfferMaster//Schedule//ZH',
    'BEGIN:VEVENT',
    'UID:' + escapeText(item.id) + '@offermaster',
    'DTSTAMP:' + utc(DateTime.utc()),
    'SUMMARY:' + escapeText(company + ' · ' + item.title),
    'DESCRIPTION:' + escapeText([describe, item.note, item.url].filter(Boolean).join('\n')),
  ]
  if (item.dateOnly) {
    lines.push('DTSTART;VALUE=DATE:' + item.start.replaceAll('-', ''))
    const exclusive = DateTime.fromISO(item.end || item.start, { zone: 'utc' }).plus({ days: 1 })
    lines.push('DTEND;VALUE=DATE:' + exclusive.toFormat('yyyyMMdd'))
  } else {
    lines.push('DTSTART:' + utc(DateTime.fromISO(item.start)))
    if (item.end) lines.push('DTEND:' + utc(DateTime.fromISO(item.end)))
  }
  if (item.kind !== 'event') lines.push('TRANSP:TRANSPARENT')
  if (item.status === 'cancelled') lines.push('STATUS:CANCELLED')
  return [...lines, 'END:VEVENT', 'END:VCALENDAR', ''].map(fold).join('\r\n')
}

export function downloadEvent(item: Activity, company: string) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(
    new Blob([calendarFile(item, company)], { type: 'text/calendar;charset=utf-8' }),
  )
  link.download = item.title.slice(0, 50).replace(/[^\p{L}\p{N} _-]/gu, '_') + '.ics'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}
