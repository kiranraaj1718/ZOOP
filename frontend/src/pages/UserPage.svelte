<script>
  import UserDetails from '../components/UserDetails.svelte';

  let { params } = $props();
</script>

<!-- A new person starts with a new page, so a one-time link never stays visible under another name. -->
{#key params.id}
  <UserDetails id={params.id} />
{/key}
