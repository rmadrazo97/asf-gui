import { describe, expect, it } from 'vitest'
import { githubHref } from './links.ts'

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
