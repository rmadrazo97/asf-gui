import { describe, expect, it } from 'vitest'
import { DEPLOY_SUB, deployLine, readDeploy } from './line.ts'

const SHA = 'a91c3e0'.padEnd(40, '4')
const REPO = 'example-org/example-shop'

describe('the deploy line', () => {
  it.each([
    ['passed', 'ok', 'Deploy passed'],
    ['failed', 'bad', 'Deploy failed or cancelled'],
    ['pending', 'pend', 'Deploying'],
    ['skipped', 'mute', 'Deploy skipped'],
    ['none', 'mute', 'No deploy set up'],
    ['unknown', 'unk', 'Deploy state unknown'],
  ] as const)('%s: tone %s, "%s"', (state, tone, label) => {
    const v = deployLine({ state, sha: SHA }, REPO)!
    expect([v.state, v.tone, v.label, v.short]).toEqual([state, tone, label, 'a91c3e0'])
  })

  it('links the merge commit\'s checks, and Run again on passed and failed only', () => {
    expect(deployLine({ state: 'passed', sha: SHA }, REPO)).toMatchObject({
      checks: `https://github.com/${REPO}/commit/${SHA}/checks`, runAgain: `https://github.com/${REPO}/actions/workflows/deploy.yml`, setUp: false,
    })
    expect(deployLine({ state: 'failed', sha: SHA }, REPO)!.runAgain).not.toBeNull()
    for (const state of ['pending', 'skipped', 'unknown'] as const) {
      const v = deployLine({ state, sha: SHA }, REPO)!
      expect([v.runAgain, v.setUp]).toEqual([null, false])
      expect(v.checks).toBe(`https://github.com/${REPO}/commit/${SHA}/checks`)
    }
  })

  it('none: no checks link, and Set up deploy when the repo is known', () => {
    expect(deployLine({ state: 'none', sha: SHA }, REPO)).toMatchObject({ checks: null, runAgain: null, setUp: true })
    expect(deployLine({ state: 'none', sha: SHA }, null)).toMatchObject({ checks: null, runAgain: null, setUp: false })
  })

  it('with no repo (or one no link can be built from) the line shows, with no links', () => {
    for (const repo of [null, 'not a repo', '../x', 'a/b/c', 'evil.example/..']) {
      const v = deployLine({ state: 'passed', sha: SHA }, repo)!
      expect([v.label, v.checks, v.runAgain]).toEqual(['Deploy passed', null, null])
    }
  })

  it('shows nothing when the factory sends no deploy, or one it would not send', () => {
    for (const x of [undefined, null, 'passed', [], {}, { state: 'passed' }, { state: 'live', sha: SHA }, { state: 'passed', sha: 'a91c3e0' },
      { state: 'passed', sha: SHA.toUpperCase() }, { state: 'toString', sha: SHA }, { state: 'passed', sha: `${SHA}/../x` }]) {
      expect(readDeploy(x)).toBeNull()
      expect(deployLine(x, REPO)).toBeNull()
    }
    expect(readDeploy({ state: 'passed', sha: SHA.padEnd(64, 'f') })).toEqual({ state: 'passed', sha: SHA.padEnd(64, 'f') })
  })

  it('never says passed or live for anything but passed', () => {
    for (const state of ['failed', 'pending', 'skipped', 'none', 'unknown'] as const) {
      const words = [deployLine({ state, sha: SHA }, REPO)!.label, ...DEPLOY_SUB[state]('a91c3e0').map(p => (typeof p === 'string' ? p : p.code))].join(' ')
      expect(words.replace('It is never shown as passed.', '')).not.toMatch(/\bpassed\b|\blive\b/i)
    }
  })
})
