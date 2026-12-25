<script>
  import { t } from '../i18n/index.svelte.js';
  import Button from '../components/Button.svelte';
  import Dialog from '../components/Dialog.svelte';
  import Field from '../components/Field.svelte';
  import Message from '../components/Message.svelte';
  import { api } from '../services/api.js';
  import { session } from '../stores/session.svelte.js';
  import { formatDate } from '../utils/format.js';

  /**
   * Shown instead of the application to a parent while a school has published a privacy notice version the parent has
   * not accepted yet (harden-security-and-recovery 6.1). The server allows nothing else until then, except asking for
   * a child's data to be deleted, which is how a parent withdraws.
   */
  let notices = $state(null);
  let failure = $state(null);
  let busy = $state(null);
  let asking = $state(false);
  let child = $state(null);
  let reason = $state('');
  let askError = $state(null);
  let sent = $state([]);

  async function load() {
    failure = null;
    try {
      notices = (await api.pendingPrivacyNotices()).items;
      if (!notices.length) await session.start();
    } catch (error) {
      failure = error;
    }
  }
  load();

  async function accept(notice) {
    busy = `${notice.school.id}.${notice.version}`;
    failure = null;
    try {
      notices = (await api.acknowledgePrivacyNotice({ schoolId: notice.school.id, version: notice.version })).items;
      // All read: the session is read again and the application opens.
      if (!notices.length) await session.start();
    } catch (error) {
      failure = error;
    } finally {
      busy = null;
    }
  }

  async function askDeletion() {
    askError = null;
    busy = 'deletion';
    try {
      await api.requestDeletion(child.id, { reason });
      sent = [...sent, child.id];
      reason = '';
      return true;
    } catch (error) {
      askError = error;
      return false;
    } finally {
      busy = null;
    }
  }
</script>

<svelte:head><title>{t('Privacy notice · School Transport')}</title></svelte:head>

<main class="mx-auto max-w-2xl space-y-6 px-4 py-10">
  <h1 class="text-xl font-semibold">{t('Please read the privacy notice')}</h1>
  <p class="text-sm">
    {t(
      "Your child's school has published a privacy notice about the transport data it keeps. Please read it before you continue. You will see each version only once.",
    )}
  </p>
  {#if failure}
    <Message tone="bad" title={t('Something went wrong')} text={failure.message} action={{ label: 'Try again', run: load }} />
  {/if}
  {#if notices === null && !failure}
    <p class="text-sm text-muted" role="status">{t('Loading')}</p>
  {/if}
  {#each notices ?? [] as notice (`${notice.school.id}.${notice.version}`)}
    <article class="space-y-3 rounded-lg border border-line p-4" aria-labelledby="notice-{notice.school.id}">
      <h2 id="notice-{notice.school.id}" class="text-lg font-semibold">{notice.title}</h2>
      <p class="text-sm text-muted">
        {t('{school} · version {version} · published {publishedAt} · for {audience}', {
          school: notice.school.name,
          version: notice.version,
          publishedAt: formatDate(notice.publishedAt),
          audience: notice.children.map((child) => child.name).join(', '),
        })}
      </p>
      <div class="text-sm whitespace-pre-line">{notice.text}</div>
      <div class="flex flex-wrap gap-2">
        <Button kind="primary" busy={busy === `${notice.school.id}.${notice.version}`} onclick={() => accept(notice)}>
          {t('I have read this notice')}
        </Button>
        {#each notice.children as one (one.id)}
          {#if sent.includes(one.id)}
            <p class="text-sm text-muted" role="status">
              {t('Deletion request for {child} sent to the office.', { child: one.name })}
            </p>
          {:else}
            <Button kind="danger" onclick={() => ((child = one), (asking = true))}>
              {t('Ask to delete the data of {child}', { child: one.name })}
            </Button>
          {/if}
        {/each}
      </div>
    </article>
  {/each}
  <Button onclick={() => session.logout()}>{t('Log out')}</Button>
</main>

<Dialog
  bind:open={asking}
  title="Ask to delete your child's data?"
  confirmLabel={t('Send the request')}
  kind="danger"
  busy={busy === 'deletion'}
  error={askError}
  onconfirm={askDeletion}
>
  <p class="mb-3 text-sm">
    {t('The office will review it. Transport for {child} ends when the data is deleted.', { child: child?.name })}
  </p>
  <Field label={t('Reason (optional)')} textarea bind:value={reason} maxlength="300" />
</Dialog>
