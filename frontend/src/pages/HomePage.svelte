<script>
  import { t } from '../i18n/index.svelte.js';
  import AttendantHome from '../components/AttendantHome.svelte';
  import DriverHome from '../components/DriverHome.svelte';
  import ParentHome from '../components/ParentHome.svelte';
  import StudentHome from '../components/StudentHome.svelte';
  import PageHeading from '../components/PageHeading.svelte';
  import { session } from '../stores/session.svelte.js';

  const homes = { driver: DriverHome, attendant: AttendantHome, parent: ParentHome, student: StudentHome };
  const { user } = session;
  const Home = homes[user.portal];
</script>

<PageHeading
  title={user.portal === 'admin' || user.portal === 'student' ? 'Dashboard' : 'Home'}
  text={t('Welcome, {name}. You are logged in as {role}.', { name: user.name, role: t(user.role.name) })}
/>
{#if Home}
  <Home {user} />
{:else}
  {#await import('../components/AdminHome.svelte') then { default: AdminHome }}<AdminHome />{/await}
{/if}
