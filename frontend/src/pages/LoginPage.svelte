<script>
  import { t } from '../i18n/index.svelte.js';
  import Button from '../components/Button.svelte';
  import Field from '../components/Field.svelte';
  import Notice from '../components/Notice.svelte';
  import EntryLayout from '../layouts/EntryLayout.svelte';
  import { api } from '../services/api.js';
  import { createAction } from '../stores/action.svelte.js';
  import { session } from '../stores/session.svelte.js';

  let email = $state('');
  let password = $state('');
  let simulated = $state(false);
  // Second step for accounts with a second factor: the challenge from the password step, and the code.
  let challenge = $state(null);
  let code = $state('');
  let useRecovery = $state(false);
  // "Forgot password": offered only when the server can send email; null while unknown.
  let canRecover = $state(null);
  let forgot = $state(null);
  api
    .forgotPasswordState()
    .then((answer) => (canRecover = answer.available))
    .catch(() => (canRecover = false));
  const recover = createAction(async () => {
    await api.forgotPassword({ email, environment: simulated ? 'simulation' : 'live' });
    forgot = 'sent';
  });

  const login = createAction(async () => {
    try {
      const answer = await session.login({ email, password, environment: simulated ? 'simulation' : 'live' });
      if (answer?.mfaRequired) challenge = answer.challenge;
    } finally {
      password = '';
    }
  });
  const second = createAction(async () => {
    try {
      await session.completeMfa(useRecovery ? { challenge, recoveryCode: code } : { challenge, code });
    } catch (error) {
      // An expired challenge starts the login again.
      if (error.code === 'CHALLENGE_EXPIRED') challenge = null;
      throw error;
    } finally {
      code = '';
    }
  });
</script>

<EntryLayout title={challenge ? 'Enter your code' : forgot ? 'Reset your password' : 'Log in'}>
  {#if forgot === 'sent'}
    <div class="space-y-4">
      <Notice tone="good">
        {t('If this address belongs to a school office account, a link is on its way. It works for 30 minutes.')}
      </Notice>
      <p class="text-sm text-muted">
        {t(
          "Parents, students and drivers: your school's transport office gives you a new link. Nothing changes until the link is used.",
        )}
      </p>
      <Button kind="primary" style="width: 100%" onclick={() => (forgot = null)}>{t('Back to log in')}</Button>
    </div>
  {:else if forgot === 'form'}
    <form
      class="space-y-4"
      onsubmit={(event) => {
        event.preventDefault();
        recover.run();
      }}
    >
      {#if recover.error}<Notice tone="bad">{recover.error.message}</Notice>{/if}
      <p class="text-sm">{t('Type the email address of your account. Office staff get a link by email.')}</p>
      <Field label={t('Email')} type="email" autocomplete="username" required bind:value={email} error={recover.field('email')} />
      <Button type="submit" kind="primary" busy={recover.busy} style="width: 100%">{t('Send the link')}</Button>
      <button type="button" class="min-h-11 text-sm text-brand-700 underline" onclick={() => (forgot = null)}>{t('Back')}</button>
    </form>
  {:else if challenge}
    <form
      class="space-y-4"
      onsubmit={(event) => {
        event.preventDefault();
        second.run();
      }}
    >
      {#if second.error}<Notice tone="bad">{second.error.message}</Notice>{/if}
      <p class="text-sm">
        {useRecovery
          ? t('Type one of your recovery codes. Each code works once.')
          : t('Open the authenticator app on your phone and type the 6-digit code shown for School Transport.')}
      </p>
      {#if useRecovery}
        <Field label={t('Recovery code')} autocomplete="off" required minlength="10" maxlength="20" bind:value={code} />
      {:else}
        <Field
          label={t('Code from the app')}
          inputmode="numeric"
          autocomplete="one-time-code"
          pattern={'[0-9]{6}'}
          maxlength="6"
          required
          bind:value={code}
        />
      {/if}
      <Button type="submit" kind="primary" busy={second.busy} style="width: 100%">{t('Continue')}</Button>
      <div class="flex flex-wrap justify-between gap-2 text-sm">
        <button type="button" class="min-h-11 text-brand-700 underline" onclick={() => (useRecovery = !useRecovery)}>
          {useRecovery ? t('Use the code from the app') : t('Lost your phone? Use a recovery code')}
        </button>
        <button
          type="button"
          class="min-h-11 text-brand-700 underline"
          onclick={() => {
            challenge = null;
            second.clear();
          }}
        >
          {t('Back')}
        </button>
      </div>
    </form>
  {:else}
    <form
      class="space-y-4"
      onsubmit={(event) => {
        event.preventDefault();
        login.run();
      }}
    >
      {#if login.error && !login.field('email') && !login.field('password')}
        <Notice tone="bad">{login.error.message}</Notice>
      {:else if session.notice}
        <Notice>{session.notice}</Notice>
      {/if}
      <Field
        label={simulated ? 'Email or username' : 'Email'}
        type={simulated ? 'text' : 'email'}
        autocomplete="username"
        required
        bind:value={email}
        error={login.field('email')}
      />
      <Field
        label={t('Password')}
        type="password"
        autocomplete="current-password"
        required
        bind:value={password}
        error={login.field('password')}
      />
      <label class="flex min-h-11 items-center gap-3 text-sm">
        <input type="checkbox" class="size-5 accent-brand-700" bind:checked={simulated} />
        {t('Use simulated data (for demonstrations)')}
      </label>
      <Button type="submit" kind="primary" busy={login.busy} style="width: 100%">{t('Log in')}</Button>
      {#if canRecover}
        <p class="text-sm text-muted">
          <button
            type="button"
            class="min-h-11 text-brand-700 underline"
            onclick={() => {
              forgot = 'form';
              recover.clear();
            }}
          >
            {t('Forgot your password?')}
          </button>
          {t("No account yet? Ask your school's transport office.")}
        </p>
      {:else}
        <p class="text-sm text-muted">{t("Forgot your password, or no account yet? Ask your school's transport office.")}</p>
      {/if}
    </form>
  {/if}
</EntryLayout>
