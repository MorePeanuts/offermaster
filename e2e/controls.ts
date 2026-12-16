import { expect, type Page } from '@playwright/test'

export function selection(page: Page, name: string) {
  return page
    .locator('.ant-select')
    .filter({ has: page.getByRole('combobox', { name, exact: true }) })
}

export async function choose(page: Page, name: string, label: string) {
  const select = selection(page, name)
  await select.click()
  await clickOption(page, label)
  await expect(select).toContainText(label)
}

export async function clickOption(page: Page, label: string) {
  // Virtual lists expose a separate invisible accessibility tree.
  await page
    .locator('.ant-select-dropdown:visible .ant-select-item-option-content')
    .and(page.getByText(label, { exact: true }))
    .click()
}

export async function fillPicker(page: Page, name: string, time: string) {
  const field = page.getByRole('textbox', { name, exact: true })
  await field.fill(time)
  await field.press('Enter')
  await expect(field).toHaveValue(time)
}
