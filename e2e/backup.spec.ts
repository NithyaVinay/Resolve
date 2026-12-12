import { expect, test } from '@playwright/test'
import { BACKUP_FORMAT } from '../src/domain/backup'

test.beforeEach(async ({ page }) => {
  await page.goto('/')
})

test('exports a backup and restores it cleanly across reload', async ({ page }) => {
  await page.getByRole('link', { name: 'Resolutions', exact: true }).click()
  await page.getByRole('link', { name: 'New resolution' }).click()
  await page.getByLabel('Title').fill('Learn Rust')
  await page.getByLabel('Unit').fill('chapters')
  await page.getByLabel('Target').fill('20')
  await page.getByRole('button', { name: 'Save resolution' }).click()
  await page.getByLabel('Amount').fill('4')
  await page.getByRole('button', { name: 'Add entry' }).click()

  await page.getByRole('link', { name: 'Settings' }).click()
  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download backup' }).click()
  const download = await downloadPromise
  const stream = await download.createReadStream()
  const chunks: Buffer[] = []
  for await (const chunk of stream) {
    chunks.push(Buffer.from(chunk))
  }
  const backupJson = Buffer.concat(chunks).toString('utf8')
  const parsed = JSON.parse(backupJson) as { format: string; resolutions: { title: string }[]; entries: { value: number }[] }
  expect(parsed.format).toBe(BACKUP_FORMAT)
  expect(parsed.resolutions[0]?.title).toBe('Learn Rust')
  expect(parsed.entries[0]?.value).toBe(4)

  // Clear local IndexedDB and restore from the downloaded backup
  await page.evaluate(async () => {
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.deleteDatabase('resolve-database')
      req.onsuccess = () => resolve()
      req.onerror = () => reject(req.error)
      req.onblocked = () => resolve()
    })
  })
  await page.reload()

  await page.getByRole('link', { name: 'Resolutions', exact: true }).click()
  await expect(page.getByText('Learn Rust')).not.toBeVisible()

  await page.getByRole('link', { name: 'Settings' }).click()
  await page.locator('input[type="file"]').setInputFiles({
    name: 'resolve-backup.json',
    mimeType: 'application/json',
    buffer: Buffer.from(backupJson, 'utf8'),
  })

  const preview = page.getByRole('region', { name: 'Backup recovery preview' })
  await expect(preview).toBeVisible()
  await expect(preview.getByText('New', { exact: true }).locator('..')).toContainText('1')
  await expect(preview.getByText('Dependent', { exact: true }).locator('..')).toContainText('1')

  await page.getByRole('button', { name: 'Confirm recovery' }).click()
  await expect(page.getByText(/Recovery applied: 2 record\(s\) saved/)).toBeVisible()

  await page.reload()
  await page.getByRole('link', { name: 'Resolutions', exact: true }).click()
  await expect(page.getByText('Learn Rust')).toBeVisible()
  await expect(page.getByText('4 of 20 chapters')).toBeVisible()
})

test('supports preview conflict resolution, cancellation, and malformed backup rejection', async ({ page }) => {
  const conflictBackup = {
    format: BACKUP_FORMAT,
    version: 1,
    resolutions: [
      {
        id: 'res-conflict',
        title: 'Local Version Title',
        description: '',
        category: 'Study',
        target: 10,
        unit: 'modules',
        startDate: '2026-01-01',
        deadline: '2026-12-31',
        archived: false,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ],
    entries: [],
    habits: [],
    checkIns: [],
    reviews: [],
  }

  // Reject malformed JSON without modifying storage
  await page.getByRole('link', { name: 'Settings' }).click()
  await page.locator('input[type="file"]').setInputFiles({
    name: 'broken.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{not valid json', 'utf8'),
  })
  await expect(page.getByText('Selected file is not valid JSON.')).toBeVisible()

  // Seed initial record via valid backup import, then test cancellation on a second file
  await page.locator('input[type="file"]').setInputFiles({
    name: 'seed.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(conflictBackup), 'utf8'),
  })
  await page.getByRole('button', { name: 'Confirm recovery' }).click()
  await expect(page.getByText(/Recovery applied: 1 record\(s\) saved/)).toBeVisible()

  const updatedBackup = {
    ...conflictBackup,
    resolutions: [
      {
        ...conflictBackup.resolutions[0],
        title: 'Imported Updated Title',
        updatedAt: '2026-06-01T00:00:00.000Z',
      },
    ],
  }

  // Cancel import leaves local version untouched
  await page.locator('input[type="file"]').setInputFiles({
    name: 'conflict.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(updatedBackup), 'utf8'),
  })
  const preview = page.getByRole('region', { name: 'Backup recovery preview' })
  await expect(preview).toBeVisible()
  await expect(preview.getByText('Conflicting').locator('..')).toContainText('1')

  await page.getByRole('button', { name: 'Cancel import' }).click()
  await expect(page.getByText('Import canceled. No local records were changed.')).toBeVisible()

  await page.getByRole('link', { name: 'Resolutions', exact: true }).click()
  await expect(page.getByText('Local Version Title')).toBeVisible()
  await expect(page.getByText('Imported Updated Title')).not.toBeVisible()

  // Re-open conflict preview, explicitly choose Use imported, and confirm
  await page.getByRole('link', { name: 'Settings' }).click()
  await page.locator('input[type="file"]').setInputFiles({
    name: 'conflict.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(updatedBackup), 'utf8'),
  })
  const conflictGroup = page.getByRole('group', { name: 'Resolve Resolution: Imported Updated Title' })
  await conflictGroup.getByRole('button', { name: 'Use imported' }).click()
  await page.getByRole('button', { name: 'Confirm recovery' }).click()
  await expect(page.getByText(/Recovery applied: 1 record\(s\) saved/)).toBeVisible()

  await page.reload()
  await page.getByRole('link', { name: 'Resolutions', exact: true }).click()
  await expect(page.getByText('Imported Updated Title')).toBeVisible()
})
