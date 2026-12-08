import type { TFunction } from 'i18next';
import { ACTIVITY_ACTIONS } from '@/api/types';

/** Prefix of an action (`auth.login_failed` → `auth`). */
export function actionGroup(action: string): string {
  const dot = action.indexOf('.');
  return dot > 0 ? action.slice(0, dot) : 'other';
}

/** Order of the groups in the filter. */
export const ACTION_GROUPS = [
  'auth',
  'user',
  'admin',
  'project',
  'team',
  'task',
  'file',
  'ai',
  'access',
] as const;

const KNOWN = new Set<string>(ACTIVITY_ACTIONS);

/** Localised name of an action; an action the client does not know yet is shown as is. */
export function actionLabel(t: TFunction, action: string): string {
  return KNOWN.has(action) ? t(`admin:actions.${action}`) : action;
}

export function groupLabel(t: TFunction, group: string): string {
  return (ACTION_GROUPS as readonly string[]).includes(group)
    ? t(`admin:actionGroups.${group}`)
    : t('admin:actionGroups.other');
}

/** Actions from the server (plus anything selected) grouped by prefix, in a stable order. */
export function groupActions(actions: readonly string[]): { group: string; actions: string[] }[] {
  const byGroup = new Map<string, string[]>();
  for (const action of actions) {
    const group = actionGroup(action);
    byGroup.set(group, [...(byGroup.get(group) ?? []), action]);
  }
  const order = (g: string) => {
    const i = (ACTION_GROUPS as readonly string[]).indexOf(g);
    return i === -1 ? ACTION_GROUPS.length : i;
  };
  const rank = (a: string) => {
    const i = (ACTIVITY_ACTIONS as readonly string[]).indexOf(a);
    return i === -1 ? ACTIVITY_ACTIONS.length : i;
  };
  return [...byGroup.entries()]
    .sort(([a], [b]) => order(a) - order(b) || a.localeCompare(b))
    .map(([group, list]) => ({ group, actions: list.sort((a, b) => rank(a) - rank(b)) }));
}
