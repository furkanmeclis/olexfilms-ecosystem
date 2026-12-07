import type { Tone } from '@/features/admin/center-ui';
import type { IconName } from '@/ui/icons';

import type { TaskPriority, TaskStatus } from './lib';

/** Priority colors of the redesign: urgent red, high amber, normal blue, low grey. */
export const PRIORITY_TONE: Record<TaskPriority, Tone> = {
  urgent: 'problem',
  high: 'progress',
  normal: 'info',
  low: 'neutral',
};

/** Tile of a task card: overdue first, then the status. */
export function taskLook(status: TaskStatus, overdue: boolean): { icon: IconName; tone: Tone } {
  if (overdue) return { icon: 'alert', tone: 'problem' };
  if (status === 'in_progress') return { icon: 'clock', tone: 'info' };
  if (status === 'done') return { icon: 'check', tone: 'done' };
  if (status === 'cancelled') return { icon: 'close', tone: 'neutral' };
  return { icon: 'task', tone: 'neutral' };
}
