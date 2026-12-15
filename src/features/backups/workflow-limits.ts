/**
 * Ngân sách subrequest Workflow (CF): Free ≈ 50 external/instance; Paid mặc định 10_000.
 * Mỗi lần poll D1 Export/Import là 1 fetch → phải thưa hơn và ít lần hơn để khỏi vỡ hạn.
 */

/** Backup: chờ export D1 — 40 × 15s ≈ 10 phút, ~40 fetch (còn chỗ cho Drive/R2). */
export const BACKUP_EXPORT_MAX_POLLS = 40;
export const BACKUP_EXPORT_POLL_SLEEP = '15 seconds' as const;

/** Restore: chờ import D1 — 40 × 10s ≈ 6.5 phút. */
export const RESTORE_IMPORT_MAX_POLLS = 40;
export const RESTORE_IMPORT_POLL_SLEEP = '10 seconds' as const;

/** Chờ pre-restore backup xong. */
export const RESTORE_PRE_MAX_POLLS = 60;
export const RESTORE_PRE_POLL_SLEEP = '5 seconds' as const;

export function isSubrequestLimitError(message: string): boolean {
  return /too many subrequests/i.test(message);
}

export function friendlyBackupError(message: string): string {
  if (isSubrequestLimitError(message)) {
    return 'Backup vượt hạn subrequest của Worker (poll export quá dày). Đã giảm tần suất poll; thử chạy lại hoặc nâng Workers Paid / limits.subrequests.';
  }
  return message;
}
