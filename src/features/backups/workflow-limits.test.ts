import { describe, expect, it } from 'vitest';
import {
  BACKUP_EXPORT_MAX_POLLS,
  friendlyBackupError,
  isSubrequestLimitError,
} from './workflow-limits';

describe('backup workflow subrequest budget', () => {
  it('giữ số lần poll export dưới ngưỡng Free (~50 external/instance)', () => {
    // start + polls + tải file + Drive token/upload ≤ ~45; chừa chỗ retention.
    expect(BACKUP_EXPORT_MAX_POLLS).toBeLessThanOrEqual(40);
    expect(1 + BACKUP_EXPORT_MAX_POLLS + 1 + 2).toBeLessThanOrEqual(50);
  });

  it('nhận diện và diễn giải lỗi subrequest', () => {
    const raw =
      'Too many subrequests by single Worker invocation. To configure this limit, refer to https://developers.cloudflare.com/workers/platform/limits';
    expect(isSubrequestLimitError(raw)).toBe(true);
    expect(friendlyBackupError(raw)).toContain('subrequest');
    expect(friendlyBackupError('Export D1 lỗi.')).toBe('Export D1 lỗi.');
  });
});
