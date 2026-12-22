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

  const login = createAction(async () => {
    try {
      await session.login({ email, password, environment: simulated ? 'simulation' : 'live' });
    } finally {
      password = '';
    }
  });
</script>

<EntryLayout title="Log in">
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
</EntryLayout>
