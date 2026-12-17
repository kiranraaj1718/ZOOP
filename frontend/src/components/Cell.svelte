<script>
  /** One cell of a DataTable. The label is shown on small screens, where there are no column headings. */
  let { label, children } = $props();
</script>

<td role="cell" class="px-4 py-3 max-lg:block max-lg:px-0 max-lg:py-1">
  {#if label}<span class="text-muted lg:hidden">{label}:&nbsp;</span>{/if}{@render children()}
</td>
