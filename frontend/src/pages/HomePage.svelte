<script>
  import DriverHome from '../components/DriverHome.svelte';
  import ParentHome from '../components/ParentHome.svelte';
  import PageHeading from '../components/PageHeading.svelte';
  import { session } from '../stores/session.svelte.js';

  const homes = { driver: DriverHome, parent: ParentHome };
  const { user } = session;
  const Home = homes[user.portal];
</script>

<PageHeading
  title={user.portal === 'admin' ? 'Dashboard' : 'Home'}
  text="Welcome, {user.name}. You are logged in as {user.role.name}."
/>
{#if Home}
  <Home {user} />
{:else}
  {#await import('../components/AdminHome.svelte') then { default: AdminHome }}<AdminHome />{/await}
{/if}
