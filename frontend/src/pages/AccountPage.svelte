<script>
  import { t } from '../i18n/index.svelte.js';
  import ActivityList from '../components/ActivityList.svelte';
  import Button from '../components/Button.svelte';
  import Card from '../components/Card.svelte';
  import LanguageSwitch from '../components/LanguageSwitch.svelte';
  import Field from '../components/Field.svelte';
  import Loadable from '../components/Loadable.svelte';
  import NewPassword from '../components/NewPassword.svelte';
  import Notice from '../components/Notice.svelte';
  import PageHeading from '../components/PageHeading.svelte';
  import PhoneAlerts from '../components/PhoneAlerts.svelte';
  import Pages from '../components/Pages.svelte';
  import SecondFactor from '../components/SecondFactor.svelte';
  import { api } from '../services/api.js';
  import { createAction } from '../stores/action.svelte.js';
  import { createResource } from '../stores/resource.svelte.js';
  import { session } from '../stores/session.svelte.js';
  import { formatDateTime } from '../utils/format.js';

  const { user } = session;
  let name = $state(user.name);
  let phone = $state(user.phone ?? '');
  let saved = $state(false);
  const saveProfile = createAction(async () => {
    saved = false;
    session.update(await api.updateMe({ name, phone: phone.trim() || null }));
    saved = true;
  });

  const empty = () => ({ current: '', next: '', valid: false });
  let passwords = $state(empty());
  let formVersion = $state(0);
  let changed = $state(false);
  const savePassword = createAction(async () => {
    changed = false;
    await api.changePassword({ currentPassword: passwords.current, newPassword: passwords.next });
    passwords = empty();
    formVersion += 1; // Also empties the repeated password.
    changed = true;
    sessions.reload();
  });

  const sessions = createResource(api.mySessions);
  let page = $state(1);
  const activity = createResource(() => api.myActivity({ page, limit: 10 }));
  const endSession = createAction(async (id) => {
    await api.endMySession(id);
    await sessions.reload();
  });
  $effect(() => {
    sessions.reload();
  });
  $effect(() => {
    void page;
    activity.reload();
  });
  const submit = (action) => (event) => {
    event.preventDefault();
    action.run();
  };
</script>

<PageHeading title={user.portal === 'parent' ? 'Profile' : 'My account'} text="{user.email}, {user.role.name}" />

<div class="grid items-start gap-5 lg:grid-cols-2">
  <Card title={t('Language')}>
    <p class="mb-3 text-sm text-muted">{t('The screens and your notifications use this language.')}</p>
    <LanguageSwitch />
  </Card>
  <Card title={t('Profile')}>
    <form class="space-y-4" onsubmit={submit(saveProfile)}>
      <Field label={t('Name')} required maxlength="100" autocomplete="name" bind:value={name} error={saveProfile.field('name')} />
      <Field label={t('Phone (optional)')} type="tel" autocomplete="tel" bind:value={phone} error={saveProfile.field('phone')} />
      {#if saved}<Notice tone="good">{t('Your profile is saved.')}</Notice>{/if}
      {#if saveProfile.error && !saveProfile.error.details}<Notice tone="bad">{saveProfile.error.message}</Notice>{/if}
      <Button type="submit" kind="primary" busy={saveProfile.busy}>{t('Save profile')}</Button>
      <p class="text-sm text-muted">{t('Your email address and role can be changed by an administrator.')}</p>
    </form>
  </Card>

  <Card title={t('Change password')}>
    <form class="space-y-4" onsubmit={submit(savePassword)}>
      <!-- Helps password managers to store the new password for the right account. -->
      <input type="email" autocomplete="username" value={user.email} readonly hidden />
      <Field
        label={t('Current password')}
        type="password"
        autocomplete="current-password"
        required
        bind:value={passwords.current}
        error={savePassword.field('currentPassword')}
      />
      {#key formVersion}
        <NewPassword bind:value={passwords.next} bind:valid={passwords.valid} error={savePassword.field('newPassword')} />
      {/key}
      {#if changed}<Notice tone="good">{t('Your password is changed. Your other sessions have ended.')}</Notice>{/if}
      {#if savePassword.error && !savePassword.error.details}<Notice tone="bad">{savePassword.error.message}</Notice>{/if}
      <Button type="submit" kind="primary" busy={savePassword.busy} disabled={!passwords.valid}>{t('Change password')}</Button>
    </form>
  </Card>

  {#if user.portal === 'admin' || user.mfa?.enabled}<SecondFactor />{/if}

  <PhoneAlerts />

  <Card title={t('Where you are logged in')}>
    {#if endSession.error}<Notice tone="bad">{endSession.error.message}</Notice>{/if}
    <Loadable resource={sessions}>
      {#snippet children({ items })}
        <ul class="divide-y divide-line text-sm">
          {#each items as item (item.id)}
            <li class="flex flex-wrap items-center justify-between gap-3 py-3">
              <span>
                <span class="font-medium">{item.device ?? 'Device not recorded'}</span>{item.current ? ' (this device)' : ''}
                <span class="block text-muted">
                  {t('Last used {lastUsedAt}', { lastUsedAt: formatDateTime(item.lastUsedAt) })}
                </span>
              </span>
              {#if !item.current}<Button busy={endSession.busy} onclick={() => endSession.run(item.id)}>
                  {t('Log out')}
                </Button>{/if}
            </li>
          {/each}
        </ul>
      {/snippet}
    </Loadable>
  </Card>

  <Card title={t('Recent activity')}>
    <Loadable resource={activity}>
      {#snippet children({ items, total, limit })}
        <ActivityList {items} who={(item) => !item.byMe && item.action !== 'auth.login' && 'By an administrator'} />
        <div class="mt-3"><Pages bind:page {total} {limit} /></div>
      {/snippet}
    </Loadable>
  </Card>
</div>
