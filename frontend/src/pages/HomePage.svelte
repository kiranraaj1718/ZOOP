<script>
  import AdminHome from '../components/AdminHome.svelte';
  import DriverHome from '../components/DriverHome.svelte';
  import ParentHome from '../components/ParentHome.svelte';
  import PageHeading from '../components/PageHeading.svelte';
  import { session } from '../stores/session.svelte.js';

  const homes = { admin: AdminHome, driver: DriverHome, parent: ParentHome };
  const { user } = session;
  const Home = homes[user.portal];
</script>

<PageHeading title="Home" text="Welcome, {user.name}. You are logged in as {user.role.name}." />
<Home {user} />
