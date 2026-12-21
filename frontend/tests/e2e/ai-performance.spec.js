import { expect, expectGoodLayout, expectHeading, login, PEOPLE, test } from './helpers.js';

// The page shows the measured figures of each model as the API gives them; nothing is typed into the test.
test('the AI performance page compares the baseline and the model with the measured figures', async ({ page }) => {
  const answer = page.waitForResponse((response) => /\/api\/v1\/ai\/performance$/.test(response.url()) && response.ok());
  await login(page, PEOPLE.superAdmin, { path: '/ai-performance' });
  const { models, live } = await (await answer).json();
  await expectHeading(page, 'AI performance');
  await expect(page.getByRole('button', { name: 'Train candidate' })).toBeVisible();
  await expect(page.getByText(/Training status: (idle|running|completed|failed)/)).toBeVisible();
  await expect(page.getByText('Loading', { exact: true })).toHaveCount(0);
  await expectGoodLayout(page);
  if (models.length === 0) {
    await expect(page.getByText('No model yet')).toBeVisible();
    return;
  }
  for (const model of models) {
    const card = page.locator('section').filter({ hasText: `Model ${model.version}` });
    if (model.offered === false) {
      // An experiment on other inputs (for example the weather model): explained, and it cannot be switched on.
      await expect(card.getByText('Experiment, not usable here')).toBeVisible();
      await expect(card.getByRole('button', { name: 'Use for live estimates' })).toHaveCount(0);
      continue;
    }
    await expect(card.getByText(`${Math.round(model.test.baseline.maeSeconds)} s`, { exact: true })).toBeVisible();
    await expect(card.getByText(`${Math.round(model.test.model.maeSeconds)} s`, { exact: true })).toBeVisible();
    await expect(card.getByText(`${model.test.improvementPercent.toFixed(1)} %`, { exact: true })).toBeVisible();
    await expect(card.getByText(/Simulated trips only|simulated trips only/i).first()).toBeVisible();
  }
  await expect(page.getByText(`Estimates made live (last ${live.days} days)`)).toBeVisible();
});

test('a driver cannot open the AI performance page', async ({ page }) => {
  await login(page, PEOPLE.driver, { path: '/ai-performance' });
  await expectHeading(page, 'No access');
  await expect(page.getByRole('heading', { name: 'AI performance' })).toHaveCount(0);
});
