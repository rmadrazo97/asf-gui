// The Skills & tools screen through the stub factory (src/fixtures/v1-skills.ts), at 1440 and 390 px: the tree, a
// skill opened (on its own view with "‹ Back" at 390 px), the list, the Tools tab, and a 500-skill answer the factory
// cut at its cap (through page.route). Each logs no console error and does not overflow the page.
import { expect, test } from '@playwright/test'
import { SKILLS_ANSWER } from '../src/fixtures/v1-skills.ts'
import type { SkillRow } from '../src/skillsApi.ts'
import { overflowing } from './overflowing.ts'

const SHELL = ['main.page', '.sk', '.sk-top', '.cx-bar']

for (const width of [1440, 390] as const) {
  test.describe(`Skills & tools at ${width} px`, () => {
    test.use({ viewport: { width, height: 900 }, reducedMotion: 'reduce' })

    test('skills, a skill, the list and the tools: no console error, no overflow', async ({ page }) => {
      const errors: string[] = []
      page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
      page.on('pageerror', e => errors.push(String(e)))
      await page.goto('/#app/shop/skills')
      await expect(page.locator('[data-sk-skill="checks"]')).toBeVisible()
      await expect(page.locator('[data-read-only]')).toHaveAttribute('title', "The console only shows skills and tools. Change them with a pull request to the factory's code.")
      await expect(page.locator('[data-nav="skills"]')).toHaveAttribute('aria-current', 'page')
      expect(await overflowing(page, [...SHELL, '.cx-pane'])).toEqual([])

      await page.locator('[data-sk-skill="checks"]').click()
      await expect(page.locator('[data-sk-view] .sk-lead')).toBeVisible()
      await expect(page.locator('[data-sk-github]')).toHaveAttribute('href', SKILLS_ANSWER.skills.find(s => s.id === 'checks')!.url!)
      expect(await overflowing(page, [...SHELL, '.cx-view'])).toEqual([])
      if (width === 390) {
        await expect(page.locator('.cx-pane')).toBeHidden()
        await page.locator('[data-sk-back]').click()
        await expect(page.locator('.cx-pane')).toBeVisible()
      } else {
        await expect(page.locator('[data-sk-back]')).toBeHidden()
      }

      await page.locator('[data-view="list"]').click()
      await page.locator('[data-sort="used"]').click()
      await expect(page.locator('[data-sk-list] [data-sk-skill]').first()).toHaveAttribute('data-sk-skill', 'checks')
      expect(await overflowing(page, [...SHELL, '.cx-pane', '[data-sk-list]'])).toEqual([])

      await page.locator('.sk-top [data-filter="tools"]').click()
      await expect(page.locator('[data-tool="read_ci_log"] [data-allowed="false"]')).toHaveText('Not allowed by ceilings.tools')
      expect(await overflowing(page, ['main.page', '.sk', '.sk-top', '.sk-tl', '.sk-tr'])).toEqual([])
      await expect(page.locator('[data-screen-error]')).toHaveCount(0)
      expect(errors).toEqual([])
    })

    test('500 skills: the tree and a search stay on screen, with no console error', async ({ page }) => {
      const errors: string[] = []
      page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
      page.on('pageerror', e => errors.push(String(e)))
      const base = SKILLS_ANSWER.skills.find(s => s.id === 'checks')!
      const many: SkillRow[] = Array.from({ length: 500 }, (_, i) => ({
        ...base, id: `a-rather-long-skill-name-number-${i}`, pack: i % 2 ? 'core' : 'visual',
        path: `packs/${i % 2 ? 'core' : 'visual'}/ofs/skills/a-rather-long-skill-name-number-${i}/SKILL.md`, body: `# Skill ${i}\n\n${'Some text. '.repeat(80)}`,
      }))
      await page.route('**/v1/skills', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ...SKILLS_ANSWER, skills: many, skillsTruncated: true }) }))
      await page.goto('/#app/shop/skills')
      await expect(page.locator('[data-sk-skill]').first()).toBeVisible()
      await expect(page.locator('[data-sk-count]')).toHaveText('500 skills')
      await expect(page.locator('[data-skills-truncated]')).toHaveText('Only the first 500 skills are listed.')
      await page.locator('[data-sk-search]').fill('number-49')
      await expect(page.locator('[data-sk-count]')).toHaveText('11 skills')
      expect(await overflowing(page, [...SHELL, '.cx-pane'])).toEqual([])
      expect(errors).toEqual([])
    })
  })
}
