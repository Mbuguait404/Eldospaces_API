import { ForbiddenException } from '@nestjs/common';
import {
  EMAIL_NUDGE_COOLDOWN_MS,
  QUICK_QUESTION_PROMPTS,
  getParticipantRole,
  previewText,
  shouldSendEmailNudge,
} from './chat.logic';

describe('chat logic', () => {
  it('identifies seeker and lister participants and rejects strangers', () => {
    const conv = { seekerId: 'user-seeker-1', listerId: 'user-lister-2' };
    expect(getParticipantRole(conv, 'user-seeker-1')).toBe('seeker');
    expect(getParticipantRole(conv, 'user-lister-2')).toBe('lister');
    expect(() => getParticipantRole(conv, 'user-stranger-3')).toThrow(ForbiddenException);
  });

  it('normalizes whitespace and truncates message previews', () => {
    expect(previewText('  Hello\n\n  there  ')).toBe('Hello there');
    const long = 'a'.repeat(180);
    const out = previewText(long, 20);
    expect(out.length).toBe(20);
    expect(out.endsWith('…')).toBe(true);
  });

  it('enforces email nudge cooldown window', () => {
    const now = new Date('2026-12-10T12:00:00Z');
    expect(shouldSendEmailNudge(undefined, now)).toBe(true);
    expect(shouldSendEmailNudge(new Date(now.getTime() - 60_000), now)).toBe(false);
    expect(shouldSendEmailNudge(new Date(now.getTime() - EMAIL_NUDGE_COOLDOWN_MS), now)).toBe(true);
  });

  it('provides Mamikos-style quick question prompts', () => {
    expect(QUICK_QUESTION_PROMPTS.availability).toContain('available');
    expect(QUICK_QUESTION_PROMPTS.viewing).toContain('viewing');
    expect(QUICK_QUESTION_PROMPTS.inclusions).toContain('deposit');
    expect(QUICK_QUESTION_PROMPTS.contact_request).toContain('WhatsApp');
  });
});
