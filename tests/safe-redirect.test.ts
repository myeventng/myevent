import { describe, expect, it } from 'vitest';
import { authUrl, safeRedirectPath } from '@/lib/safe-redirect';

describe('safeRedirectPath', () => {
  it('accepts same-origin paths, including the staff accept link with its token', () => {
    expect(safeRedirectPath('/events')).toBe('/events');
    expect(safeRedirectPath('/dashboard/events?tab=team#top')).toBe('/dashboard/events?tab=team#top');
    expect(safeRedirectPath('/staff/accept?token=abc-DEF_123')).toBe('/staff/accept?token=abc-DEF_123');
    expect(safeRedirectPath('  /dashboard  ')).toBe('/dashboard');
  });

  it('rejects absolute, protocol-relative and scheme URLs (open redirect)', () => {
    for (const bad of [
      'https://evil.com',
      'http://evil.com/x',
      '//evil.com',
      '///evil.com',
      'javascript:alert(1)',
      'data:text/html,hi',
      'evil.com',
      'events',
    ]) {
      expect(safeRedirectPath(bad), bad).toBeNull();
    }
  });

  it('rejects backslash and control-character tricks', () => {
    for (const bad of ['/\\evil.com', '/\\/evil.com', '/foo\\bar', '/ok\nhttp://evil.com', '/o\rk', '/\u0000x']) {
      expect(safeRedirectPath(bad), JSON.stringify(bad)).toBeNull();
    }
    // surrounding whitespace is trimmed, not rejected
    expect(safeRedirectPath('/ok\r\n')).toBe('/ok');
  });

  it('never redirects back into an auth screen (redirect loop)', () => {
    for (const bad of ['/auth/login', '/auth/register?x=1', '/auth/verify', '/auth']) {
      expect(safeRedirectPath(bad), bad).toBeNull();
    }
    // but the post-login router is fine
    expect(safeRedirectPath('/auth-redirect')).toBe('/auth-redirect');
  });

  it('handles empty, non-string and oversized input', () => {
    expect(safeRedirectPath(null)).toBeNull();
    expect(safeRedirectPath(undefined)).toBeNull();
    expect(safeRedirectPath('')).toBeNull();
    expect(safeRedirectPath('   ')).toBeNull();
    expect(safeRedirectPath(42 as unknown as string)).toBeNull();
    expect(safeRedirectPath('/' + 'a'.repeat(3000))).toBeNull();
  });
});

describe('authUrl', () => {
  it('carries a safe redirect and email through to the auth screen', () => {
    const url = authUrl('/auth/login', { redirectTo: '/staff/accept?token=t1', email: 'a@b.com' });
    const u = new URL(url, 'http://x');
    expect(u.pathname).toBe('/auth/login');
    expect(u.searchParams.get('redirectTo')).toBe('/staff/accept?token=t1');
    expect(u.searchParams.get('email')).toBe('a@b.com');
  });

  it('drops an unsafe redirect instead of forwarding it', () => {
    expect(authUrl('/auth/register', { redirectTo: 'https://evil.com' })).toBe('/auth/register');
    expect(authUrl('/auth/login')).toBe('/auth/login');
  });
});
