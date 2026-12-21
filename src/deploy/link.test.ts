import { describe, expect, it } from 'vitest'
import { DEPLOY_DOCS_HREF, DEPLOY_HOSTS, deployLinks, MAX_LINK_LENGTH, repoParts, templateHref, WORKFLOW_PATH } from './link.ts'
import { CLOUDFLARE_WORKERS_YML, DEPLOY_HOOK_YML } from './templates.ts'

const [cf, hook] = DEPLOY_HOSTS

describe('deployLinks', () => {
  it('builds the environments page, the filled editor and the runs page on github.com', () => {
    const l = deployLinks('example/shop', cf)!
    expect(l.environments).toBe('https://github.com/example/shop/settings/environments')
    expect(l.runs).toBe('https://github.com/example/shop/actions/workflows/deploy.yml')
    expect(l.addWorkflowEmpty).toBe('https://github.com/example/shop/new/main?filename=.github%2Fworkflows%2Fdeploy.yml')
    const u = new URL(l.addWorkflow!)
    expect(u.origin).toBe('https://github.com')
    expect(u.pathname).toBe('/example/shop/new/main')
    expect(u.searchParams.get('filename')).toBe(WORKFLOW_PATH)
    // The editor gets the kit's file exactly.
    expect(u.searchParams.get('value')).toBe(CLOUDFLARE_WORKERS_YML)
    expect(new URL(deployLinks('example/shop', hook)!.addWorkflow!).searchParams.get('value')).toBe(DEPLOY_HOOK_YML)
  })

  it.each([null, undefined, '', 'shop', 'a/b/c', '../x', 'example/..', 'example/.', 'ex ample/shop', 'example/shop?x=1', 'example/shop#x',
    'https://evil.example/x', '@evil.example/x', `${'a'.repeat(101)}/b`, 42, { owner: 'example', name: 'shop' }])('refuses %j', repo => {
    expect(deployLinks(repo, cf)).toBeNull()
  })

  it('splits a repo into its two checked parts', () => {
    expect(repoParts('Example-Org/shop.web_1')).toEqual({ owner: 'Example-Org', name: 'shop.web_1' })
    expect(repoParts('a/')).toBeNull()
  })

  it('keeps each filled link under the length GitHub opens', () => {
    for (const h of DEPLOY_HOSTS) expect(deployLinks('example/shop', h)!.addWorkflow!.length).toBeLessThanOrEqual(MAX_LINK_LENGTH)
  })

  it('links the guide and the templates in the factory repo', () => {
    expect(DEPLOY_DOCS_HREF).toMatch(/^https:\/\/github\.com\/[^/]+\/[^/]+\/blob\/main\/docs\/getting-started\/09-deploy\.md$/)
    expect(templateHref(hook)).toMatch(/\/blob\/main\/packs\/kit\/ci\/deploy\/deploy-hook\.yml$/)
  })
})

describe('the vendored templates hold the shape the factory reads', () => {
  it.each(DEPLOY_HOSTS.map(h => [h.label, h] as const))('%s: a job named deploy, on main and by hand, in production, with its secret named', (_, h) => {
    const t = h.template
    expect(t).toMatch(/^name: deploy$/m)
    expect(t).toMatch(/^jobs:\n {2}deploy:\n {4}name: deploy$/m)
    expect(t).toMatch(/^ {4}environment: production$/m)
    expect(t).toMatch(/^on:\n {2}push:\n {4}branches: \[main\]\n {2}workflow_dispatch:$/m)
    expect(t).not.toMatch(/pull_request/)
    // It names its secret and holds no value: the only reference is the secrets expression.
    expect(t).toContain(`\${{ secrets.${h.secret} }}`)
    expect(t.match(/secrets\./g)).toHaveLength(1)
    // Actions are pinned to a full commit.
    for (const m of t.matchAll(/uses: (\S+)/g)) expect(m[1]).toMatch(/@[0-9a-f]{40}$/)
  })
})
