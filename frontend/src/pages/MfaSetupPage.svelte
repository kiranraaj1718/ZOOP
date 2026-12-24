<script>
  import Button from '../components/Button.svelte';
  import SecondFactor from '../components/SecondFactor.svelte';
  import { session } from '../stores/session.svelte.js';

  /**
   * Shown instead of the application to a person whose role must use a second factor and has none yet
   * (Super Admin): the server allows nothing else until it is set up.
   */
</script>

<svelte:head><title>Set up your second factor · School Transport</title></svelte:head>

<main class="mx-auto max-w-xl space-y-4 px-4 py-10">
  <h1 class="text-xl font-semibold">Set up your second factor</h1>
  <p class="text-sm">
    Your account ({session.user.email}, {session.user.role.name}) can change everything in School Transport, so it needs a code
    from your phone as well as your password. Until this is set up, nothing else can be opened.
  </p>
  <!-- After the recovery codes are kept, the session is read again and becomes a full one. -->
  <SecondFactor onenabled={() => session.start()} />
  <Button onclick={() => session.logout()}>Log out</Button>
</main>
