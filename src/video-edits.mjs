// The edit list is portable data. It never stores a path or instructs the app
// to open a source. The user re-selects the source and it must match exactly.
export const maxClip = 24 * 1024 * 1024
export const maxList = 64 * 1024
export const us = seconds => Math.round(seconds * 1e6)
export const seconds = micros => micros / 1e6
export const stamp = micros => {
  const t = Math.max(0, Math.floor(micros / 1000))
  return [Math.floor(t/3600000), Math.floor(t/60000)%60, Math.floor(t/1000)%60]
    .map(x => String(x).padStart(2, '0')).join(':') + '.' + String(t%1000).padStart(3, '0')
}
const time = value => Number.isSafeInteger(value) && value >= 0
const invalid = () => { throw Error('请核对原片、入出点和字幕时间。') }
function original(source) {
  const {sha256, bytes, durationUs} = source || {}
  if (typeof sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(sha256)
    || !Number.isSafeInteger(bytes) || bytes < 12 || bytes > maxClip
    || !time(durationUs) || durationUs < 1) invalid()
  return {sha256, bytes, durationUs}
}
export function editList({source, startUs, endUs, muted, cues}) {
  source = original(source)
  if (!time(startUs) || !time(endUs) || startUs >= endUs || endUs > source.durationUs
    || typeof muted !== 'boolean' || !Array.isArray(cues) || cues.length > 60) invalid()
  let prev = 0
  const rows = cues.map(c => {
    if (!c || !time(c.atUs) || c.atUs < prev || c.atUs >= source.durationUs
      || typeof c.text !== 'string' || !c.text.trim() || c.text.length > 180
      || /[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(c.text)) invalid()
    prev = c.atUs + 1
    return {atUs:c.atUs, text:c.text.trim()}
  })
  return {format:'techcode-clip/v1', source, startUs, endUs, muted, cues:rows}
}
export function readList(value, source) {
  const origin = original(source)
  if (value?.format !== 'techcode-clip/v1') invalid()
  const result = editList(value)
  if (origin.sha256 !== result.source.sha256 || origin.bytes !== result.source.bytes
    || origin.durationUs !== result.source.durationUs) throw Error('这份清单与当前原片不匹配。')
  return result
}
export function checkCut(plan) {
  const {startUs, endUs} = editList(plan)
  const length = endUs - startUs
  if (length < 250000 || length > 60000000) throw Error('请选择 0.25 到 60 秒的片段，或只保存清单。')
  return {start:seconds(startUs), end:seconds(endUs), length:seconds(length)}
}
export async function identify(blob, durationUs) {
  if (blob.size < 12 || blob.size > maxClip) invalid()
  const hash = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())
  const sha256 = Array.from(new Uint8Array(hash), v => v.toString(16).padStart(2,'0')).join('')
  return original({sha256, bytes:blob.size, durationUs})
}
// A varying frame rate is normal. Compare the actual ordered timestamps, not
// frameCount * an average interval. WebM time codes have millisecond precision.
export function checkTimeline(before, after, length) {
  if (!before.length || before.length !== after.length || !Number.isFinite(length)
    || before.some((t,i) => !Number.isFinite(t) || !Number.isFinite(after[i])
        || t < 0 || t >= length || (i && (t <= before[i-1] || after[i] <= after[i-1]))
        || Math.abs(t-after[i]) > 0.002)) throw Error('片段的帧时间与原片不一致。')
}
