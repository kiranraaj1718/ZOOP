<script>
  import Button from '../components/Button.svelte';
  import Field from '../components/Field.svelte';
  import Notice from '../components/Notice.svelte';
  import EntryLayout from '../layouts/EntryLayout.svelte';
  import { createAction } from '../stores/action.svelte.js';
  import { session } from '../stores/session.svelte.js';

  let email = $state('');
  let password = $state('');
  let simulated = $state(false);
  // Second step for accounts with a second factor: the challenge from the password step, and the code.
  let challenge = $state(null);
  let code = $state('');
  let useRecovery = $state(false);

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

<EntryLayout title={challenge ? 'Enter your code' : 'Log in'}>
  {#if challenge}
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
          ? 'Type one of your recovery codes. Each code works once.'
          : 'Open the authenticator app on your phone and type the 6-digit code shown for School Transport.'}
      </p>
      {#if useRecovery}
        <Field label="Recovery code" autocomplete="off" required minlength="10" maxlength="20" bind:value={code} />
      {:else}
        <Field
          label="Code from the app"
          inputmode="numeric"
          autocomplete="one-time-code"
          pattern={'[0-9]{6}'}
          maxlength="6"
          required
          bind:value={code}
        />
      {/if}
      <Button type="submit" kind="primary" busy={second.busy} style="width: 100%">Continue</Button>
      <div class="flex flex-wrap justify-between gap-2 text-sm">
        <button type="button" class="min-h-11 text-brand-700 underline" onclick={() => (useRecovery = !useRecovery)}>
          {useRecovery ? 'Use the code from the app' : 'Lost your phone? Use a recovery code'}
        </button>
        <button
          type="button"
          class="min-h-11 text-brand-700 underline"
          onclick={() => {
            challenge = null;
            second.clear();
          }}
        >
          Back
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
        label="Password"
        type="password"
        autocomplete="current-password"
        required
        bind:value={password}
        error={login.field('password')}
      />
      <label class="flex min-h-11 items-center gap-3 text-sm">
        <input type="checkbox" class="size-5 accent-brand-700" bind:checked={simulated} />
        Use simulated data (for demonstrations)
      </label>
      <Button type="submit" kind="primary" busy={login.busy} style="width: 100%">Log in</Button>
      <p class="text-sm text-muted">Forgot your password, or no account yet? Ask your school's transport office.</p>
    </form>
  {/if}
</EntryLayout>
