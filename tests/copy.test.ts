import { ApiError } from '../src/api/errors';
import { describeAuthError, describeError } from '../src/copy';

describe('error wording', () => {
  it('explains each failure in plain words and says what to do', () => {
    expect(describeError(new ApiError('network', 0, 'x'))).toMatch(/Check your connection/);
    expect(describeError(new ApiError('unauthorized', 401, 'x'))).toMatch(/sign in again/);
    expect(describeError(new ApiError('forbidden', 403, 'x'))).toMatch(/role doesn't allow/);
    expect(describeError(new ApiError('not-found', 404, 'x'))).toMatch(/may have been removed/);
    expect(describeError(new ApiError('rate-limited', 429, 'x', 4))).toBe("You're moving fast. Trying again in 4 s…");
    expect(describeError(new ApiError('unavailable', 503, 'x'))).toMatch(/busy/);
    expect(describeError(new ApiError('unexpected', 500, 'x'))).toMatch(/our side/);
  });

  it('shows the server message for rules the person can fix, as a sentence', () => {
    expect(describeError(new ApiError('bad-request', 400, 'name must be 1 to 120 characters'))).toBe('Name must be 1 to 120 characters.');
    expect(describeError(new ApiError('conflict', 409, 'already a member'))).toBe('Already a member.');
  });

  it('never leaks a raw error object', () => {
    expect(describeError(new Error('secret stack detail'))).not.toContain('secret');
  });

  it('maps sign-in failures', () => {
    expect(describeAuthError('invalid_credentials')).toMatch(/don't match/);
    expect(describeAuthError('weak_password')).toMatch(/at least 6/);
    expect(describeAuthError(undefined, 429)).toMatch(/Wait a minute/);
    expect(describeAuthError('something_new')).toMatch(/couldn't sign you in/);
  });
});
