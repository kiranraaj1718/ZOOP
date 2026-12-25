<script>
  import { t } from '../i18n/index.svelte.js';
  import Field from './Field.svelte';

  /** The extra details that a driver, an attendant or an office user has. */
  let { type, profile = $bindable(), action } = $props();
</script>

{#if type === 'driver'}
  <Field
    label={t('Licence number')}
    required
    maxlength="30"
    bind:value={profile.licenceNumber}
    error={action.field('licenceNumber')}
  />
  <Field
    label={t('Licence valid until')}
    type="date"
    required
    bind:value={profile.licenceExpiry}
    error={action.field('licenceExpiry')}
  />
{:else if type === 'attendant'}
  <Field
    label={t('Gender')}
    required
    options={[
      { value: 'female', label: 'Female' },
      { value: 'male', label: 'Male' },
      { value: 'other', label: 'Other' },
    ]}
    bind:value={profile.gender}
    error={action.field('gender')}
  />
  <Field label={t('ID number (optional)')} maxlength="30" bind:value={profile.idNumber} error={action.field('idNumber')} />
{:else if type === 'staff'}
  <Field
    label={t('Employee code')}
    required
    maxlength="30"
    bind:value={profile.employeeCode}
    error={action.field('employeeCode')}
  />
  <Field label={t('Job title')} required maxlength="60" bind:value={profile.jobTitle} error={action.field('jobTitle')} />
{:else if type === 'student'}
  <p class="sm:col-span-2 text-sm text-muted">
    {t('This creates a student portal login account. It can be linked to a student record afterwards.')}
  </p>
{/if}
