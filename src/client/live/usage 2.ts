import type { OAuthSession } from '@atproto/oauth-client-browser';
import { type LiveStatus, MAX_ASK_HOURS } from '../../shared/live.ts';
import { errorMessage } from '../store.ts';
import { askForHours, LivePermissionError, liveStatus } from './api.ts';
import { hoursOf, resetDay, share } from './hours.ts';

// Your live editing hours, on its card in Settings: how many you've used this
// month, and asking for more. The text is in public/app/settings.html.
export async function mountUsage(card: HTMLElement, manage: HTMLElement, session: OAuthSession): Promise<void> {
  const $ = <T extends HTMLElement>(name: string) => card.querySelector<T>(`[data-live-${name}]`)!;
  const box = $('usage'), said = $('said'), ask = $('ask'), form = $<HTMLFormElement>('form');
  const hours = form.querySelector<HTMLInputElement>('input')!, note = form.querySelector('textarea')!;
  const send = form.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  const text = (name: string, values: Record<string, string> = {}) => (box.dataset[`text${name}`] ?? '').replace(/\{(\w+)\}/g, (_, key: string) => values[key] ?? '');

  const show = ({ month, seconds, hours: has, everyone, request, admin }: LiveStatus) => {
    const reset = resetDay(month);
    $('count').hidden = false;
    $('used').textContent = hoursOf(seconds);
    $('hours').textContent = has.toLocaleString();
    const bar = $<HTMLProgressElement>('bar');
    bar.hidden = false;
    bar.value = share(seconds, has);
    $('reset').textContent = text('Reset', { reset });
    const why = !has ? 'Off' : bar.value === 1 ? 'Used' : everyone ? 'Everyone' : '';
    const asked = request && text(request.declined ? 'Declined' : 'Asked', { hours: request.hours.toLocaleString(), day: new Date(request.askedAt).toLocaleDateString(undefined, { month: 'long', day: 'numeric' }) });
    said.textContent = [why && text(why, { reset }), asked].filter(Boolean).join(' ');
    ask.hidden = has >= MAX_ASK_HOURS;
    ask.textContent = text(!request ? 'Ask' : request.declined ? 'Again' : 'Change');
    hours.min = String(has + 1);
    hours.max = String(MAX_ASK_HOURS);
    hours.value = String(request?.hours ?? Math.min(MAX_ASK_HOURS, Math.max(6, has * 2)));
    manage.hidden = !admin;
    manage.querySelector('[data-live-waiting]')!.textContent = admin?.waiting ? ` (${admin.waiting} waiting)` : '';
  };
  const load = async () => {
    try { show(await liveStatus(session)); } catch (error) {
      said.textContent = text(error instanceof LivePermissionError ? 'Permission' : 'Failed');
    }
  };

  const open = (on: boolean) => { form.hidden = !on; ask.hidden = on; ask.setAttribute('aria-expanded', String(on)); };
  ask.addEventListener('click', () => { open(true); hours.focus(); hours.select(); });
  $('cancel').addEventListener('click', () => { open(false); ask.focus(); });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    send.disabled = true;
    void askForHours(session, Number(hours.value), note.value).then(async () => {
      open(false);
      note.value = '';
      await load();
    }).catch((error: unknown) => { said.textContent = errorMessage(error); }).finally(() => { send.disabled = false; });
  });
  await load();
}
