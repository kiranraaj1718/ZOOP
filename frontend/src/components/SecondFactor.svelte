<script>
  import { t } from '../i18n/index.svelte.js';
  import qrcode from 'qrcode-generator';
  import Button from './Button.svelte';
  import Card from './Card.svelte';
  import Field from './Field.svelte';
  import Notice from './Notice.svelte';
  import { api } from '../services/api.js';
  import { createAction } from '../stores/action.svelte.js';
  import { createResource } from '../stores/resource.svelte.js';
  import { formatDateTime } from '../utils/format.js';

  /**
   * Second factor with an authenticator app (harden-security-and-recovery). The QR code is drawn here from the
   * otpauth address: the secret never goes to another service. Recovery codes are shown once; "onenabled" runs
   * after the person confirms they kept them.
   */
  let { onenabled = () => {} } = $props();
  const status = createResource(api.mfaStatus);
  $effect(() => {
    status.reload();
  });

  let password = $state('');
  let code = $state('');
  let setup = $state(null);
  let recoveryCodes = $state(null);
  let mode = $state(null); // null, 'renew', 'disable'
  const qrOf = (text) => {
    const qr = qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    return qr.createSvgTag({ cellSize: 5, margin: 2, scalable: true });
  };

  const start = createAction(async () => {
    setup = await api.mfaSetup({ password });
    password = '';
  });
  const confirm = createAction(async () => {
    const result = await api.mfaConfirm({ code });
    recoveryCodes = result.recoveryCodes;
    setup = null;
    code = '';
    await status.reload();
  });
  const change = createAction(async () => {
    if (mode === 'renew') recoveryCodes = (await api.mfaRecoveryCodes({ password, code })).recoveryCodes;
    if (mode === 'disable') await api.mfaDisable({ password, code });
    password = '';
    code = '';
    mode = null;
    await status.reload();
  });
  const submit = (action) => (event) => {
    event.preventDefault();
    action.run();
  };
</script>

<Card title={t('Second factor (authenticator app)')}>
  {#if status.data}
    {@const data = status.data}
    {#if recoveryCodes}
      <Notice tone="good">
        {t(
          'Keep these recovery codes somewhere safe, apart from your phone, for example printed in a locked drawer. Each one works once if you lose your phone. They are shown only now.',
        )}
      </Notice>
      <ul class="mt-3 grid grid-cols-2 gap-2 font-mono text-sm sm:grid-cols-5" aria-label={t('Recovery codes')}>
        {#each recoveryCodes as item (item)}<li class="rounded border border-line px-2 py-1 text-center">{item}</li>{/each}
      </ul>
      <div class="mt-3">
        <Button
          kind="primary"
          onclick={() => {
            recoveryCodes = null;
            onenabled();
          }}
        >
          {t('I have kept them')}
        </Button>
      </div>
    {:else if data.enabled}
      <p class="text-sm">
        {t('On since {at}.', { at: formatDateTime(data.enabledAt) })}
        {data.recoveryCodesLeft === 1
          ? t('1 recovery code left.')
          : t('{count} recovery codes left.', { count: data.recoveryCodesLeft })}
      </p>
      {#if data.recoveryCodesLeft <= 3}
        <Notice tone="bad">{t('Few recovery codes are left. Make new ones.')}</Notice>
      {/if}
      {#if mode}
        <form class="mt-3 space-y-3" onsubmit={submit(change)}>
          {#if change.error}<Notice tone="bad">{change.error.message}</Notice>{/if}
          <Field label={t('Password')} type="password" autocomplete="current-password" required bind:value={password} />
          <Field
            label={t('Code from the app')}
            inputmode="numeric"
            autocomplete="one-time-code"
            pattern={'[0-9]{6}'}
            maxlength="6"
            required
            bind:value={code}
          />
          <div class="flex flex-wrap gap-2">
            <Button type="submit" kind={mode === 'disable' ? 'danger' : 'primary'} busy={change.busy}>
              {mode === 'disable' ? 'Turn off' : 'Make new recovery codes'}
            </Button>
            <Button onclick={() => (mode = null)}>{t('Cancel')}</Button>
          </div>
        </form>
      {:else}
        <div class="mt-3 flex flex-wrap gap-2">
          <Button onclick={() => (mode = 'renew')}>{t('Make new recovery codes')}</Button>
          {#if !data.required}<Button kind="danger" onclick={() => (mode = 'disable')}>{t('Turn off')}</Button>{/if}
        </div>
        {#if data.required}<p class="mt-2 text-sm text-muted">{t('Your role must use a second factor.')}</p>{/if}
      {/if}
    {:else if setup}
      <ol class="list-decimal space-y-3 pl-5 text-sm">
        <li>
          {t(
            'Open an authenticator app on your phone (for example Google Authenticator or Microsoft Authenticator) and scan this code.',
          )}
          <!-- eslint-disable-next-line svelte/no-at-html-tags -- drawn here from the otpauth address, no user text -->
          <div class="mt-2 w-44" role="img" aria-label={t('QR code for the authenticator app')}>{@html qrOf(setup.uri)}</div>
          <p class="mt-1 text-muted">
            {t('Cannot scan? Type this key into the app:')} <span class="font-mono">{setup.secret}</span>
          </p>
        </li>
        <li>
          <form class="space-y-3" onsubmit={submit(confirm)}>
            {#if confirm.error}<Notice tone="bad">{confirm.error.message}</Notice>{/if}
            <Field
              label={t('Code shown in the app')}
              inputmode="numeric"
              autocomplete="one-time-code"
              pattern={'[0-9]{6}'}
              maxlength="6"
              required
              bind:value={code}
            />
            <Button type="submit" kind="primary" busy={confirm.busy}>{t('Turn on')}</Button>
          </form>
        </li>
      </ol>
    {:else}
      <p class="text-sm">
        {data.required
          ? 'Your role must use a second factor. Set it up now: you need your password and a phone with an authenticator app.'
          : 'A code from your phone in addition to your password. Recommended for office accounts.'}
      </p>
      <form class="mt-3 space-y-3" onsubmit={submit(start)}>
        {#if start.error}<Notice tone="bad">{start.error.message}</Notice>{/if}
        <Field label={t('Password')} type="password" autocomplete="current-password" required bind:value={password} />
        <Button type="submit" kind="primary" busy={start.busy}>{t('Set up')}</Button>
      </form>
    {/if}
  {:else if status.error}
    <Notice tone="bad">{status.error.message}</Notice>
  {/if}
</Card>
