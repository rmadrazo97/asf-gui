import { describe, expect, it } from 'vitest'
import { githubBlobHref, githubHref } from './links.ts'

describe('githubHref (PRD §9: links go to GitHub only)', () => {
  it('keeps an https://github.com/ address', () => {
    expect(githubHref('https://github.com/example/shop/pull/12')).toBe('https://github.com/example/shop/pull/12')
    expect(githubHref('https://github.com/example/shop/tree/run/SHOP-8')).toBe('https://github.com/example/shop/tree/run/SHOP-8')
  })

  it.each([
    'http://github.com/example/shop', 'https://github.com.evil.example/x', 'https://github.com@evil.example/x', 'https://user:pw@github.com/x',
    'https://api.github.com/repos/x', 'https://github.com:444/x', 'javascript:alert(1)', 'data:text/html,hi', '//github.com/x', '/inbox', '',
    'not a url',
  ])('refuses %s', url => {
    expect(githubHref(url)).toBeNull()
  })

  it('refuses anything that is not a string', () => {
    for (const x of [null, undefined, 5, {}, ['https://github.com/x']]) expect(githubHref(x)).toBeNull()
  })
})

describe('githubBlobHref: a context file at one commit', () => {
  const sha = 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0'
  it('links the repo-relative path at the commit, once, each segment encoded', () => {
    expect(githubBlobHref({ owner: 'example', name: 'shop' }, sha, 'apps/web/context/a b.md'))
      .toBe(`https://github.com/example/shop/blob/${sha}/apps/web/context/a%20b.md`)
  })
  it.each([
    [null, sha, 'AGENTS.md'], [{ owner: 'ex/ample', name: 'shop' }, sha, 'AGENTS.md'], [{ owner: 'example', name: 'shop' }, 'main', 'AGENTS.md'],
    [{ owner: 'example', name: 'shop' }, sha, ''], [{ owner: 'example', name: 'shop' }, sha, '../x.md'], [{ owner: 'example', name: 'shop' }, sha, '/x.md'],
  ])('refuses %j %s %s', (repo, commit, path) => {
    expect(githubBlobHref(repo, commit, path)).toBeNull()
  })
})
