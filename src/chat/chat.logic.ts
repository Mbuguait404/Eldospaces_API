import { ForbiddenException } from '@nestjs/common';

export const QUICK_QUESTION_PROMPTS = {
  availability: 'Hi, is this space still available?',
  viewing: 'Hi, I would like to schedule a physical viewing. When are you available?',
  inclusions: 'Hi, what utilities or service charges are included in the rent/price and deposit?',
  contact_request: 'Hi, could you share your direct phone/WhatsApp or viewing directions?',
} as const;

export type QuickQuestionKey = keyof typeof QUICK_QUESTION_PROMPTS;

export type ParticipantRole = 'seeker' | 'lister';

export const EMAIL_NUDGE_COOLDOWN_MS = 15 * 60 * 1000;

export function getParticipantRole(
  conversation: { seekerId: unknown; listerId: unknown },
  userId: string,
): ParticipantRole {
  if (String(conversation.seekerId) === userId) return 'seeker';
  if (String(conversation.listerId) === userId) return 'lister';
  throw new ForbiddenException('You are not a participant in this conversation');
}

export function previewText(body: string, maxLen = 160): string {
  const collapsed = body.replace(/\s+/g, ' ').trim();
  if (collapsed.length <= maxLen) return collapsed;
  return `${collapsed.slice(0, maxLen - 1)}…`;
}

export function shouldSendEmailNudge(
  lastNotifiedAt: Date | string | undefined,
  now = new Date(),
  cooldownMs = EMAIL_NUDGE_COOLDOWN_MS,
): boolean {
  if (!lastNotifiedAt) return true;
  const ts = lastNotifiedAt instanceof Date ? lastNotifiedAt.getTime() : new Date(lastNotifiedAt).getTime();
  if (Number.isNaN(ts)) return true;
  return now.getTime() - ts >= cooldownMs;
}
