// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { BarList } from './BarList.tsx'
import { BarWeeks } from './BarWeeks.tsx'
import { barRows, stepRows } from './cards.ts'
import { axisLabels, axisShown, axisTicks, formatValue, nullNote, scaleTop, wholeDollars, xAt } from './chart.ts'
import { Help } from './chips.tsx'
import { KpiCard } from './KpiCard.tsx'
import { LineWeeks } from './LineWeeks.tsx'
import { Spark } from './Spark.tsx'
import { StackWeeks } from './StackWeeks.tsx'
import type { WeekPoint } from './types.ts'

// PRD §6: the charts are hand SVG and their tooltips and quiet-week marks are plain attributes, so static markup is
// enough to test them. The numbers are made up.
const LABELS = ['Oct 27', 'Nov 3', 'Nov 10', 'Nov 17', 'Nov 24', 'Dec 1', 'Dec 8', 'Dec 15']
const weeks = (values: (number | null)[], quiet: number[] = []): WeekPoint[] =>
  values.map((value, i) => ({ label: LABELS[i], value, ...(quiet.includes(i) ? { quiet: true } : {}) }))

/** Every number a chart writes into its markup must be finite. */
const finite = (html: string) => {
  expect(html).not.toMatch(/NaN|Infinity/)
  return html
}
const doc = (html: string) => new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html').body
const num = (el: Element, attr: string) => Number(el.getAttribute(attr))
/** The y-axis labels of a chart, bottom to top. */
const tickLabels = (b: HTMLElement) => [...b.querySelectorAll('[data-tick]')].map(t => t.getAttribute('data-tick'))
/** The y of each tick label's gridline, bottom to top. */
const tickYs = (b: HTMLElement) => [...b.querySelectorAll('[data-tick] line')].map(l => num(l, 'y1'))

describe('chart helpers', () => {
  it('formats each unit; ratio is 0..1 and percent is 0..100', () => {
    expect(formatValue(3.1, 'usd')).toBe('$3.10')
    expect(formatValue(143.6, 'usd')).toBe('$144')
    expect(formatValue(9.25, 'hours')).toBe('9.3 h')
    expect(formatValue(31, 'hours')).toBe('31 h')
    expect(formatValue(0.3, 'hours')).toBe('18 min')
    expect(formatValue(0.04, 'hours')).toBe('2.4 min')
    expect(formatValue(0, 'hours')).toBe('0 h')
    expect(formatValue(21, 'minutes')).toBe('21 min')
    expect(formatValue(0.06, 'ratio')).toBe('6%')
    expect(formatValue(6, 'percent')).toBe('6%')
    expect(formatValue(14, 'count')).toBe('14')
    expect(formatValue(1.25, 'count')).toBe('1.3')
  })

  it('never divides by zero', () => {
    expect(scaleTop([])).toBe(1)
    expect(scaleTop([0, 0])).toBe(1)
    expect(xAt(0, 1, 0, 100)).toBe(50)
    expect([0, 1, 2].map(i => axisShown(i, 3))).toEqual([true, true, true])
    expect(Array.from({ length: 26 }, (_, i) => axisShown(i, 26)).filter(Boolean)).toHaveLength(13)
    expect(axisShown(25, 26)).toBe(true)
  })

  it('puts the axis ticks on a 1/2/5 step, whole for counts and percents, topped by the first tick over the max', () => {
    const labels = (values: number[], unit: Parameters<typeof formatValue>[1]) => axisTicks(values, unit).ticks.map(v => formatValue(v, unit))
    expect(labels([0.02], 'ratio')).toEqual(['0%', '1%', '2%'])
    expect(labels([0.03], 'ratio')).toEqual(['0%', '1%', '2%', '3%'])
    expect(labels([0.07], 'ratio')).toEqual(['0%', '2%', '4%', '6%', '8%'])
    expect(labels([0.25, 0.18], 'ratio')).toEqual(['0%', '10%', '20%', '30%'])
    expect(labels([1], 'count')).toEqual(['0', '1'])
    expect(labels([3, 4, 6], 'count')).toEqual(['0', '2', '4', '6'])
    expect(labels([31, 28], 'hours')).toEqual(['0 h', '10 h', '20 h', '30 h', '40 h'])
    expect(labels([0.3], 'hours')).toEqual(['0 h', '6 min', '12 min', '18 min'])
    expect(labels([6.1], 'usd')).toEqual(['$0.00', '$2.00', '$4.00', '$6.00', '$8.00'])
    expect(labels([0.004], 'usd')).toEqual(['$0.00', '$0.01'])
    expect(axisTicks([6], 'count').top).toBe(6)
    // Nothing above 0: four of the unit's smallest whole steps, so the grid and its labels still draw.
    expect(axisTicks([0, 0], 'ratio')).toEqual({ ticks: [0, 0.01, 0.02, 0.03, 0.04], top: 0.04 })
    expect(axisLabels(axisTicks([0, 0], 'ratio').ticks, 'ratio')).toEqual(['0%', '1%', '2%', '3%', '4%'])
    expect(axisTicks([], 'count')).toEqual({ ticks: [0, 1, 2, 3, 4], top: 4 })
  })

  it('writes the axis compact and alike, as the mock does, with only the decimals the step needs', () => {
    const labels = (values: number[], unit: Parameters<typeof formatValue>[1]) => axisLabels(axisTicks(values, unit).ticks, unit)
    expect(labels([250], 'usd')).toEqual(['$0', '$100', '$200', '$300'])
    expect(labels([6.1], 'usd')).toEqual(['$0', '$2', '$4', '$6', '$8'])
    expect(labels([1.2], 'usd')).toEqual(['$0', '$0.5', '$1', '$1.5'])
    expect(labels([0.004], 'usd')).toEqual(['$0', '$0.01'])
    expect(labels([31, 28], 'hours')).toEqual(['0h', '10h', '20h', '30h', '40h'])
    expect(labels([1.6], 'hours')).toEqual(['0h', '0.5h', '1h', '1.5h', '2h'])
    // Under an hour the whole axis is in minutes: no "30 min" between "0 h" and "1 h".
    expect(labels([0.3], 'hours')).toEqual(['0m', '6m', '12m', '18m'])
    expect(labels([0.25, 0.18], 'ratio')).toEqual(['0%', '10%', '20%', '30%'])
    expect(labels([3, 4, 6], 'count')).toEqual(['0', '2', '4', '6'])
    expect(labels([2.4], 'count')).toEqual(['0', '1', '2', '3'])
  })

  it('writes distinct labels and covers the max, whatever the max', () => {
    for (const unit of ['count', 'usd', 'hours', 'minutes', 'percent', 'ratio'] as const) {
      for (const max of [0.001, 0.004, 0.02, 0.07, 0.5, 1, 1.5, 3, 7, 9.9, 10, 13, 99, 101, 250, 1234]) {
        const { ticks, top } = axisTicks([max], unit)
        const text = ticks.map(v => formatValue(v, unit))
        expect(new Set(text).size, `${unit} ${max}: ${text}`).toBe(text.length)
        const axis = axisLabels(ticks, unit)
        expect(new Set(axis).size, `${unit} ${max}: ${axis}`).toBe(axis.length)
        expect(top, `${unit} ${max}`).toBeGreaterThanOrEqual(max)
        expect(ticks.length, `${unit} ${max}`).toBeLessThanOrEqual(6)
      }
    }
  })
})

describe('BarWeeks', () => {
  it('draws the current week dark and every value in a pill', () => {
    const html = finite(renderToStaticMarkup(<BarWeeks title="Merged" unit="count" points={weeks([3, 4, 0, 6])} />))
    const b = doc(html)
    expect(b.querySelectorAll('[data-week]')).toHaveLength(4)
    const current = b.querySelector('[data-current]')!
    expect(current.getAttribute('data-week')).toBe('Nov 17')
    expect(current.querySelector(':scope > rect')!.getAttribute('fill')).toBe('var(--d-ink)')
    expect(b.querySelector('[data-week="Oct 27"] > rect')!.getAttribute('fill')).toBe('var(--d-bar)')
    expect([...b.querySelectorAll('[data-pill] text')].map(t => t.textContent)).toEqual(['3', '4', '0', '6'])
    expect(b.querySelector('[data-week="Nov 10"] title')!.textContent).toBe('Merged, Nov 10: 0')
  })

  it('draws bar heights in proportion to the values, and no height for a 0 week', () => {
    const b = doc(renderToStaticMarkup(<BarWeeks title="Merged" unit="count" points={weeks([3, 4, 0, 6])} />))
    const h = [...b.querySelectorAll('[data-week] > rect')].map(r => num(r, 'height'))
    expect(h[2]).toBe(0)
    expect(h[0] / h[3]).toBeCloseTo(3 / 6, 2)
    expect(h[1] / h[3]).toBeCloseTo(4 / 6, 2)
    // Every bar stands on the same baseline.
    expect(new Set([...b.querySelectorAll('[data-week] > rect')].map(r => num(r, 'y') + num(r, 'height'))).size).toBe(1)
  })

  it('marks another current week when asked', () => {
    const b = doc(renderToStaticMarkup(<BarWeeks title="Merged" unit="count" points={weeks([3, 4, 5])} current={1} />))
    expect(b.querySelector('[data-current]')!.getAttribute('data-week')).toBe('Nov 3')
  })

  it('draws a null week as "—" with its reason, not as a 0 bar', () => {
    const points = weeks([3, null, 5])
    points[1].reason = 'this week failed to load'
    const b = doc(finite(renderToStaticMarkup(<BarWeeks title="Merged" unit="count" points={points} />)))
    const gap = b.querySelector('[data-week="Nov 3"]')!
    expect(gap.hasAttribute('data-null')).toBe(true)
    expect(gap.querySelector('rect')).toBeNull()
    expect(gap.querySelector('text')!.textContent).toBe('—')
    expect(gap.querySelector('title')!.textContent).toBe('Merged, Nov 3: — this week failed to load')
    expect(b.querySelectorAll('[data-pill]')).toHaveLength(2)
  })

  it('draws a quiet week hollow and dashed with "4-week window"', () => {
    const b = doc(renderToStaticMarkup(<BarWeeks title="Cost" unit="usd" points={weeks([6.1, 5.8], [0])} />))
    const q = b.querySelector('[data-quiet]')!
    const bar = q.querySelector(':scope > rect')!
    expect(bar.getAttribute('fill')).toBe('var(--panel)')
    expect(bar.getAttribute('stroke-dasharray')).toBe('4 3')
    expect(q.querySelector('title')!.textContent).toBe('Cost, Oct 27: $6.10 (4-week window)')
  })

  it('above 13 weeks keeps only the pills that fit and keeps every value in the tooltips', () => {
    const points = Array.from({ length: 26 }, (_, i) => ({ label: `W${i + 1}`, value: i }))
    const b = doc(finite(renderToStaticMarkup(<BarWeeks title="Merged" unit="count" points={points} />)))
    // Every week has a value, so pills alternate: no two neighbours both carry one, and the current week always does.
    const pilled = [...b.querySelectorAll('[data-pill]')].map(p => p.parentElement!.getAttribute('data-week'))
    expect(pilled[pilled.length - 1]).toBe('W26')
    expect(pilled.length).toBeGreaterThan(5)
    expect(pilled.length).toBeLessThan(14)
    expect(b.querySelector('[data-week="W26"] title')!.textContent).toBe('Merged, W26: 25')
    // With no pills the bar is the only mark: the other weeks take a fill that reaches 3:1 on the panel.
    expect(b.querySelector('[data-week="W1"] > rect')!.getAttribute('fill')).toBe('var(--faint)')
    expect(b.querySelector('[data-week="W26"] > rect')!.getAttribute('fill')).toBe('var(--d-ink)')
  })

  it('says so for empty data, and draws all-null and all-zero weeks without NaN', () => {
    expect(renderToStaticMarkup(<BarWeeks title="Merged" unit="count" points={[]} />)).toContain('data-chart-empty')
    const nulls = doc(finite(renderToStaticMarkup(<BarWeeks title="Merged" unit="count" points={weeks([null, null])} />)))
    expect(nulls.querySelectorAll('[data-null]')).toHaveLength(2)
    const zeros = doc(finite(renderToStaticMarkup(<BarWeeks title="Merged" unit="count" points={weeks([0, 0])} />)))
    expect([...zeros.querySelectorAll('[data-pill] text')].map(t => t.textContent)).toEqual(['0', '0'])
    finite(renderToStaticMarkup(<BarWeeks title="Merged" unit="count" points={weeks([7])} />))
  })
})

describe('LineWeeks', () => {
  it('draws one point per week and a solid line between strict weeks', () => {
    const b = doc(finite(renderToStaticMarkup(<LineWeeks title="Request to live" unit="hours" points={weeks([31, 28, 26])} />)))
    expect(b.querySelectorAll('circle')).toHaveLength(3)
    expect([...b.querySelectorAll('[data-segment]')].map(s => s.getAttribute('data-segment'))).toEqual(['week', 'week'])
    expect(b.querySelector('[data-week="Nov 3"] title')!.textContent).toBe('Request to live, Nov 3: 28 h')
    expect(b.querySelector('[data-area]')).toBeNull()
  })

  it('places the points by value and writes the axis ticks on their own gridlines', () => {
    const b = doc(renderToStaticMarkup(<LineWeeks title="Request to live" unit="hours" points={weeks([31, 28, 26, 35])} />))
    const cy = [...b.querySelectorAll('circle')].map(c => num(c, 'cy'))
    // Higher values sit higher (smaller y): 35 > 31 > 28 > 26.
    expect(cy[3]).toBeLessThan(cy[0])
    expect(cy[0]).toBeLessThan(cy[1])
    expect(cy[1]).toBeLessThan(cy[2])
    expect(tickLabels(b)).toEqual(['0h', '10h', '20h', '30h', '40h'])
    const ys = tickYs(b)
    // The 30 h gridline sits between the 28 h and 31 h points, the 40 h one (the top) above them all.
    expect(ys[3]).toBeGreaterThan(cy[0])
    expect(ys[3]).toBeLessThan(cy[1])
    expect(ys[4]).toBeLessThan(cy[3])
    // Equal steps: the gridlines are evenly spaced.
    expect(ys[0] - ys[1]).toBeCloseTo(ys[3] - ys[4], 0)
  })

  it('writes small rates as whole, distinct percents and an all-zero line on the 0 baseline of a default axis', () => {
    const small = doc(renderToStaticMarkup(<LineWeeks title="Change fail rate" unit="ratio" points={weeks([0, 0.02, 0.01])} />))
    expect(tickLabels(small)).toEqual(['0%', '1%', '2%'])
    const cy = [...small.querySelectorAll('circle')].map(c => num(c, 'cy'))
    expect(cy[0]).toBe(tickYs(small)[0])
    expect(cy[1]).toBe(tickYs(small)[2])
    expect(cy[2]).toBe(tickYs(small)[1])
    for (const unit of ['ratio', 'count'] as const) {
      const zeros = doc(finite(renderToStaticMarkup(<LineWeeks title="Change fail rate" unit={unit} points={weeks([0, 0, 0])} />)))
      // The axis keeps four steps of the unit, so the grid draws; the line sits on the 0 baseline.
      expect(tickLabels(zeros)).toEqual(unit === 'ratio' ? ['0%', '1%', '2%', '3%', '4%'] : ['0', '1', '2', '3', '4'])
      for (const c of zeros.querySelectorAll('circle')) expect(num(c, 'cy')).toBe(tickYs(zeros)[0])
    }
  })

  it('draws quiet points hollow and dashed, titled "4-week window", joined by dashed lines (not a gap)', () => {
    const b = doc(renderToStaticMarkup(<LineWeeks title="Change fail rate" unit="ratio" tone="bad" points={weeks([0.25, 0.2, 0.18], [1])} />))
    const q = b.querySelector('circle[data-quiet]')!
    expect(q.getAttribute('fill')).toBe('var(--panel)')
    expect(q.getAttribute('stroke-dasharray')).toBe('2 2')
    expect(q.querySelector('title')!.textContent).toBe('Change fail rate, Nov 3: 20% (4-week window)')
    expect(b.querySelectorAll('circle')).toHaveLength(3)
    const segs = [...b.querySelectorAll('[data-segment]')]
    expect(segs.map(s => s.getAttribute('data-segment'))).toEqual(['quiet', 'quiet'])
    expect(segs[0].getAttribute('stroke-dasharray')).toBe('5 5')
    expect(b.querySelector('circle:not([data-quiet])')!.getAttribute('fill')).toBe('var(--bad)')
  })

  it('breaks the line at a null week and writes "—" with the reason', () => {
    const points = weeks([2.4, null, 2.2, 2.0])
    points[1].reason = 'this week failed to load'
    const b = doc(finite(renderToStaticMarkup(<LineWeeks title="Times needed" unit="count" area points={points} />)))
    expect(b.querySelectorAll('circle')).toHaveLength(3)
    expect(b.querySelectorAll('[data-segment]')).toHaveLength(1)
    const gap = b.querySelector('[data-null]')!
    expect(gap.textContent).toContain('—')
    expect(gap.querySelector('title')!.textContent).toBe('Times needed, Nov 3: — this week failed to load')
    // The area covers the reported run of two weeks only; the lone first week has none.
    expect(b.querySelectorAll('[data-area]')).toHaveLength(1)
  })

  it('says so for empty and all-null data, and draws one point or all zeros without NaN', () => {
    expect(renderToStaticMarkup(<LineWeeks title="x" unit="count" points={[]} />)).toContain('data-chart-empty')
    const nulls = renderToStaticMarkup(<LineWeeks title="x" unit="count" points={[{ label: 'Dec 15', value: null, reason: 'needs the owner token' }]} />)
    expect(nulls).toContain('data-chart-null')
    expect(nulls).toContain('needs the owner token')
    const one = doc(finite(renderToStaticMarkup(<LineWeeks title="x" unit="count" area points={weeks([4])} />)))
    expect(one.querySelectorAll('circle')).toHaveLength(1)
    finite(renderToStaticMarkup(<LineWeeks title="x" unit="percent" area points={weeks([0, 0, 0])} />))
  })
})

describe('StackWeeks', () => {
  const series = [{ name: 'Model A', tone: 'accent' as const }, { name: 'Model B', tone: 'info' as const }, { name: 'No model', tone: 'warn' as const }]

  it('stacks the bands in series order with a legend and a per-week tooltip', () => {
    const html = finite(renderToStaticMarkup(<StackWeeks title="Spend" unit="usd" series={series} weeks={[
      { label: 'Dec 1', values: [14, 9, 1] }, { label: 'Dec 8', values: [15, 9] }, { label: 'Dec 15', values: [16, 10, 1] },
    ]} />))
    const b = doc(html)
    expect([...b.querySelectorAll('[data-legend] span')].map(s => s.textContent)).toEqual(['Model A', 'Model B', 'No model'])
    expect([...b.querySelectorAll('[data-band]')].map(g => g.getAttribute('data-band'))).toEqual(['Model A', 'Model B', 'No model'])
    expect(b.querySelector('[data-week="Dec 8"] title')!.textContent).toBe('Spend, Dec 8: Model A $15.00, Model B $9.00, No model $0.00, total $24.00')
  })

  it('leaves a not-reported week as a gap in every band, with "—" and the reason', () => {
    const b = doc(finite(renderToStaticMarkup(<StackWeeks title="Spend" unit="usd" series={series} weeks={[
      { label: 'Dec 1', values: [14, 9, 1] }, { label: 'Dec 8', values: null, reason: 'not reported by this factory' }, { label: 'Dec 15', values: [16, 10, 1] },
    ]} />)))
    // Two lone weeks: each is a stacked bar, one rect per band; nothing spans the gap.
    expect(b.querySelectorAll('rect[data-band]')).toHaveLength(6)
    expect(b.querySelectorAll('path')).toHaveLength(0)
    const gap = b.querySelector('[data-week="Dec 8"]')!
    expect(gap.hasAttribute('data-null')).toBe(true)
    expect(gap.querySelector('title')!.textContent).toBe('Spend, Dec 8: — not reported by this factory')
  })

  it('stacks each band on the one below, up to the total, on whole ticks', () => {
    const b = doc(renderToStaticMarkup(<StackWeeks title="Spend" unit="usd" series={series} weeks={[{ label: 'Dec 15', values: [6, 3, 1] }]} />))
    const rects = [...b.querySelectorAll('rect[data-band]')]
    expect(rects.map(r => r.getAttribute('data-band'))).toEqual(['Model A', 'Model B', 'No model'])
    // Band j starts where band j-1 ends: no gap, no overlap.
    expect(num(rects[1], 'y') + num(rects[1], 'height')).toBeCloseTo(num(rects[0], 'y'), 1)
    expect(num(rects[2], 'y') + num(rects[2], 'height')).toBeCloseTo(num(rects[1], 'y'), 1)
    const h = rects.map(r => num(r, 'height'))
    expect(h[0] / h[1]).toBeCloseTo(2, 1)
    expect(h[0] / h[2]).toBeCloseTo(6, 0)
    // The top of the stack is the total: $10.00, the top tick here.
    expect(tickLabels(b)).toEqual(['$0', '$5', '$10'])
    expect(num(rects[2], 'y')).toBeCloseTo(tickYs(b)[2], 1)
    expect(num(rects[0], 'y') + h[0]).toBeCloseTo(tickYs(b)[0], 1)
  })

  it('says so for empty and all-null data, and draws all zeros without NaN', () => {
    expect(renderToStaticMarkup(<StackWeeks title="Spend" unit="usd" series={series} weeks={[]} />)).toContain('data-chart-empty')
    expect(renderToStaticMarkup(<StackWeeks title="Spend" unit="usd" series={[]} weeks={[{ label: 'Dec 15', values: [] }]} />)).toContain('data-chart-empty')
    const nulls = renderToStaticMarkup(<StackWeeks title="Spend" unit="usd" series={series} weeks={[{ label: 'Dec 15', values: null }]} />)
    expect(nulls).toContain('data-chart-null')
    expect(nulls).toContain('data-legend')
    finite(renderToStaticMarkup(<StackWeeks title="Spend" unit="usd" series={series} weeks={[{ label: 'Dec 8', values: [0, 0, 0] }, { label: 'Dec 15', values: [0, 0, 0] }]} />))
  })
})

describe('Spark', () => {
  it('draws one path on its own scale and breaks it at nulls; a lone value is a dot', () => {
    const b = doc(finite(renderToStaticMarkup(<Spark title="Build, median minutes" values={[34, 33, null, 31, null, 28]} tone="info" />)))
    expect(b.querySelector('svg')!.getAttribute('aria-label')).toBe('Build, median minutes')
    expect(b.querySelectorAll('path')).toHaveLength(1)
    expect(b.querySelectorAll('circle')).toHaveLength(2)
    expect(b.querySelector('path')!.getAttribute('stroke')).toBe('var(--info)')
  })

  it('puts the lowest value at the bottom and the highest at the top', () => {
    const b = doc(renderToStaticMarkup(<Spark title="x" values={[30, 34, 28, 31]} />))
    const ys = b.querySelector('path')!.getAttribute('d')!.split(/[ML]/).filter(Boolean).map(p => Number(p.split(',')[1]))
    expect(ys[2]).toBe(25)
    expect(ys[1]).toBe(3)
    expect(ys[0]).toBeGreaterThan(ys[3])
  })

  it('shows "—" when nothing was reported, and a flat line without NaN', () => {
    expect(renderToStaticMarkup(<Spark title="x" values={[]} />)).toContain('data-spark-empty')
    expect(renderToStaticMarkup(<Spark title="x" values={[null, null]} />)).toContain('—')
    finite(renderToStaticMarkup(<Spark title="x" values={[5, 5, 5]} />))
    finite(renderToStaticMarkup(<Spark title="x" values={[5]} />))
  })
})

describe('BarList', () => {
  it('draws label, bar, value and sub-value on one scale', () => {
    const b = doc(finite(renderToStaticMarkup(<BarList title="Spend by app" unit="usd" rows={[
      { label: 'example/web', value: 60, sub: '$3.33/change' }, { label: 'example/api', value: 30, tone: 'warn' },
    ]} />)))
    const rows = [...b.querySelectorAll('[data-row]')]
    expect(rows.map(r => r.getAttribute('data-row'))).toEqual(['example/web', 'example/api'])
    expect((rows[0].querySelector('[data-bar]') as HTMLElement).style.width).toBe('100%')
    expect((rows[1].querySelector('[data-bar]') as HTMLElement).style.width).toBe('50%')
    // Whole dollars in every row; the per-change cost keeps its cents.
    expect(rows[0].textContent).toBe('example/web$60 · $3.33/change')
    expect((rows[1].querySelector('[data-bar]') as HTMLElement).style.background).toBe('var(--warn)')
  })

  it('sizes the tracks once on the list, so every row has the same bar track whatever its value text', () => {
    const b = doc(renderToStaticMarkup(<BarList title="Spend by app" unit="usd" rows={[
      { label: 'example/web', value: 60, sub: '$3.33/change' }, { label: 'example/api', value: 30 }, { label: 'example/docs', value: null },
    ]} />))
    expect(b.querySelector('ul')!.className).toContain('grid-cols-[minmax(0,150px)_1fr_auto]')
    for (const li of b.querySelectorAll('li')) {
      expect(li.className).toContain('grid-cols-subgrid')
      expect(li.className).toContain('col-span-3')
      expect(li.className).not.toMatch(/grid-cols-\[/)
    }
  })

  it('shows a null row as "—" with its reason and no bar, never 0', () => {
    const b = doc(renderToStaticMarkup(<BarList title="Why runs failed" unit="count" rows={[
      { label: 'timed out', value: 2 }, { label: 'harness error', value: null, reason: 'not reported by this factory' },
    ]} />))
    const gap = b.querySelector('[data-null]')!
    expect(gap.querySelector('[data-bar]')).toBeNull()
    expect(gap.textContent).toBe('harness error— not reported by this factory')
  })

  it('says so for empty data and all zeros draw no NaN', () => {
    expect(renderToStaticMarkup(<BarList title="x" unit="count" rows={[]} empty="No refusals in this period." />)).toContain('No refusals in this period.')
    const b = doc(finite(renderToStaticMarkup(<BarList title="x" unit="count" rows={[{ label: 'a', value: 0 }]} />)))
    expect((b.querySelector('[data-bar]') as HTMLElement).style.width).toBe('0%')
  })
})

describe('KpiCard', () => {
  it('shows label, value, a good delta, the note and the source chip', () => {
    const b = doc(renderToStaticMarkup(<KpiCard label="Cost per merged change" value={3.1} unit="usd" note="list price, not a bill"
      delta={{ percent: -18.4, good: true, versus: 'vs previous 6 weeks' }} source="Factory digest" sourceDetail="heartbeat 6" help="Harness-reported cost / merges" />))
    expect(b.querySelector('[data-kpi-value]')!.textContent).toBe('$3.10')
    const d = b.querySelector('[data-delta]')!
    expect(d.getAttribute('data-delta')).toBe('good')
    // The direction and whether it is good are in the text too, not only in the icon and the colour.
    expect(d.textContent).toBe('down 18%, better')
    expect(d.querySelector('.sr-only')!.textContent).toBe('down ')
    expect(d.className).toContain('text-[var(--d-up)]')
    expect(d.getAttribute('title')).toBe('vs previous 6 weeks')
    expect(d.querySelector('svg')!.getAttribute('class')).toContain('lucide-arrow-down')
    expect(b.textContent).toContain('vs previous 6 weeks')
    // The card's own note takes the line after the badge (the mock's); the comparison stays in the text for screen readers.
    expect(b.querySelector('[data-kpi-note]')!.textContent).toBe('list price, not a bill')
    expect(b.querySelector('[data-kpi-versus]')).toBeNull()
    expect(b.querySelector('[data-source]')!.getAttribute('title')).toBe('Factory digest: heartbeat 6')
    expect(b.querySelector('[data-help]')!.getAttribute('title')).toBe('Harness-reported cost / merges')
    expect(b.querySelector('[data-all-apps]')).toBeNull()
    expect(b.querySelector('[data-new-field]')).toBeNull()
  })

  it('colours a bad rise red and a flat change neutral', () => {
    const bad = doc(renderToStaticMarkup(<KpiCard label="Failed runs" value={7} unit="count" source="Factory digest"
      delta={{ percent: 40, good: false, versus: 'vs previous 2 weeks' }} />)).querySelector('[data-delta]')!
    expect(bad.getAttribute('data-delta')).toBe('bad')
    expect(bad.className).toContain('text-[var(--d-down)]')
    expect(bad.querySelector('svg')!.getAttribute('class')).toContain('lucide-arrow-up')
    expect(bad.textContent).toBe('up 40%, worse')
    const flat = doc(renderToStaticMarkup(<KpiCard label="Merged" value={7} unit="count" source="Factory digest"
      delta={{ percent: 0.3, good: true, versus: 'vs previous 6 weeks' }} />)).querySelector('[data-delta]')!
    expect(flat.getAttribute('data-delta')).toBe('flat')
    expect(flat.textContent).toBe('flat 0%')
  })

  it('with no note of its own, the line after the badge says what it compares', () => {
    const b = doc(renderToStaticMarkup(<KpiCard label="Changes merged" value={89} unit="count" source="Factory digest"
      delta={{ percent: 107, good: true, versus: 'vs previous 6 weeks' }} />))
    expect(b.querySelector('[data-kpi-versus]')!.textContent).toBe('vs previous 6 weeks')
    expect(b.querySelector('[data-kpi-note]')).toBeNull()
  })

  it('a used/cap pair draws a meter in place of the note', () => {
    const b = doc(renderToStaticMarkup(<KpiCard label="Runs today" value={7} unit="count" of="/ 20 cap" meter={{ ratio: 0.35 }} note="today" source="Factory status" />))
    expect(b.querySelector('[data-kpi-value]')!.textContent).toBe('7 / 20 cap')
    expect((b.querySelector('[data-meter] b') as HTMLElement).style.width).toBe('35%')
    expect(b.querySelector('[data-kpi-note]')).toBeNull()
    const none = doc(renderToStaticMarkup(<KpiCard label="Runs today" value={null} unit="count" meter={{ ratio: 0 }} reason="/v1/status did not answer" source="Factory status" />))
    expect(none.querySelector('[data-meter]')).toBeNull()
  })

  it('shows no badge for a change from a zero half (an infinite or undefined percent)', () => {
    for (const percent of [Infinity, -Infinity, NaN]) {
      const html = renderToStaticMarkup(<KpiCard label="Failed runs" value={3} unit="count" source="Factory digest" note="last 12 weeks"
        delta={{ percent, good: false, versus: 'vs previous 6 weeks' }} />)
      expect(html).not.toMatch(/NaN|Infinity|vs previous/)
      expect(doc(html).querySelector('[data-kpi-note]')!.textContent).toBe('last 12 weeks')
    }
  })

  it('shows "all apps", "new field" and the cap after the value', () => {
    const b = doc(renderToStaticMarkup(<KpiCard label="Runs today" value={7} unit="count" of="/ 20 cap" source="Factory status" allApps newField />))
    expect(b.querySelector('[data-kpi-value]')!.textContent).toBe('7 / 20 cap')
    expect(b.querySelector('[data-all-apps]')!.textContent).toBe('all apps')
    expect(b.querySelector('[data-new-field]')!.textContent).toBe('new field')
  })

  it('shows a null value as "—" with the reason, never 0, and no delta', () => {
    const b = doc(renderToStaticMarkup(<KpiCard label="Times you were needed" value={null} unit="count" reason="hidden: fewer than 3 reviewers"
      delta={{ percent: 10, good: false, versus: 'vs previous 6 weeks' }} note="per merged change" source="Factory digest" />))
    expect(b.querySelector('[data-kpi-value]')!.textContent).toBe('—')
    expect(b.querySelector('[data-kpi-reason]')!.textContent).toBe('hidden: fewer than 3 reviewers')
    expect(b.querySelector('[data-delta]')).toBeNull()
    expect(b.querySelector('[data-kpi-note]')).toBeNull()
    expect(b.textContent).not.toMatch(/\b0\b/)
  })
})

describe('Help', () => {
  it('is a button, so focus and a tap open its text; the text is also its name and tooltip', () => {
    render(<Help text="list price, not a bill. Read from /v1/digest" />)
    const b = document.querySelector('[data-help]') as HTMLElement
    expect(b.tagName).toBe('BUTTON')
    expect(b.getAttribute('aria-label')).toBe('list price, not a bill. Read from /v1/digest')
    expect(b.getAttribute('title')).toBe('list price, not a bill. Read from /v1/digest')
    expect(document.querySelector('[data-help-text]')).toBeNull()
    act(() => { fireEvent.click(b) })
    expect(document.querySelector('[data-help-text]')?.textContent).toBe('list price, not a bill. Read from /v1/digest')
    cleanup()
  })
})

describe('stepRows', () => {
  it('orders the steps as the mock does, then the other kinds, kinds with no median this week last', () => {
    const row = (kind: string, median: number | null = 1) => ({ kind, median })
    const rows = [row('triage'), row('spec'), row('build'), row('fix'), row('verify'), row('onboard'), row('ask'), row('undo', null)]
    expect(stepRows(rows).map(r => r.kind)).toEqual(['build', 'verify', 'fix', 'spec', 'triage', 'onboard', 'ask', 'undo'])
    expect(stepRows([row('build', null), row('triage')]).map(r => r.kind)).toEqual(['triage', 'build'])
  })
})

describe('review fixes (overnight QA)', () => {
  it('wholeDollars writes whole dollars, and keeps the cents of an amount under a dollar', () => {
    expect([wholeDollars(113.4), wholeDollars(91.08), wholeDollars(4.05), wholeDollars(0), wholeDollars(0.4)]).toEqual(['$113', '$91', '$4', '$0', '$0.40'])
  })

  it('bars are never wider than at 12 weeks', () => {
    const width = (n: number) => Number(doc(renderToStaticMarkup(<BarWeeks title="Merged" unit="count" points={weeks(Array.from({ length: n }, () => 5))} />))
      .querySelector('[data-week] > rect')!.getAttribute('width'))
    expect(width(4)).toBe(width(12))
    expect(width(26)).toBeLessThan(width(12))
  })

  it('at 26 weeks the non-zero weeks keep a pill where it fits; zero weeks never take one', () => {
    const values = Array.from({ length: 26 }, (_, i) => (i % 5 === 0 ? 3 : 0))
    const b = doc(renderToStaticMarkup(<BarWeeks title="Merged" unit="count" points={weeks(values)} />))
    const pilled = [...b.querySelectorAll('[data-pill]')].map(p => p.parentElement!.getAttribute('data-week'))
    // Weeks 0, 5, 10, 15, 20, 25 have a value and are far apart; the current week (25) always has its pill.
    expect(pilled).toHaveLength(6)
  })

  it('a null week\'s "—" sits under the zero line, and most weeks null add one line that says why', () => {
    const pts = weeks([null, null, null, 0.2, 0]).map((p, i) => (i < 3 ? { ...p, reason: 'too few merged changes' } : p))
    const b = doc(renderToStaticMarkup(<LineWeeks title="Fail rate" unit="ratio" points={pts} />))
    const zero = Number(b.querySelector('[data-tick="0%"] line')!.getAttribute('y1'))
    for (const d of b.querySelectorAll('[data-null]')) expect(Number(d.getAttribute('y'))).toBeGreaterThan(zero)
    expect(b.querySelector('[data-null-note]')?.textContent).toBe('3 of 5 weeks: too few merged changes')
    expect(nullNote(weeks([1, null, 2]))).toBeNull()
  })

  it('refusals past the fourth row are grey, so no colour repeats', () => {
    const rows = Array.from({ length: 6 }, (_, i) => ({ label: `check-${i}`, value: 6 - i }))
    const tones = barRows({ id: 'refusals', title: 'Refusals by check', kind: 'bars', unit: 'count', rows, reason: null, allApps: false, notes: [], source: { chip: 'digest · refusals', scope: 'factory' } }).map(r => r.tone)
    expect(tones).toEqual(['red', 'orange', 'violet', 'grey', 'grey', 'grey'])
  })

  it('spend by app shows each app\'s display name, keeping the id as the row\'s label; other cards are untouched', () => {
    const rows = [{ label: 'web-shop', value: 3 }, { label: 'docs-site', value: 1 }]
    const card = (id: 'spendByApp' | 'refusals') => ({ id, title: 'x', kind: 'bars' as const, unit: 'usd' as const, rows, reason: null, allApps: false, notes: [], source: { chip: 'digest', scope: 'factory' as const } })
    const labelOf = (a: string) => (a === 'web-shop' ? 'Web Shop' : a)
    expect(barRows(card('spendByApp'), undefined, labelOf).map(r => [r.label, r.text])).toEqual([['web-shop', 'Web Shop'], ['docs-site', undefined]])
    expect(barRows(card('refusals'), undefined, labelOf).map(r => r.text)).toEqual([undefined, undefined])
  })

  it('a KPI keeps its chips and "?" together after the label, can keep two label lines, and dollars can be whole', () => {
    const b = doc(renderToStaticMarkup(<KpiCard label="Cost per merged change" value={290.4} unit="usd" whole tallLabel allApps help="what it is" source="Factory digest" />))
    expect(b.querySelector('[data-kpi-label]')!.className).toContain('min-h-[38px]')
    const marks = b.querySelector('[data-kpi-marks]')!
    expect(marks.querySelector('[data-all-apps]')).not.toBeNull()
    expect(marks.querySelector('[data-help]')).not.toBeNull()
    expect(marks.className).toContain('shrink-0')
    expect(b.querySelector('[data-kpi-value]')?.textContent).toBe('$290')
  })
})
