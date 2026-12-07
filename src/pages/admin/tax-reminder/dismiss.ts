import type { APIRoute } from 'astro';
import { mutationError } from '../../../features/auth/session';
import { activeTaxFilingPeriod } from '../../../features/tax-reminder/periods';
import { markTaxPeriodFiled } from '../../../features/tax-reminder/store';
import { getDbBinding } from '../../../lib/cloudflare/env';
import { createDb } from '../../../lib/db/client';
import { routes } from '../../../lib/routes';

export const prerender = false;

export const GET: APIRoute = () => new Response(null, { status: 405 });

function safeAdminReturn(request: Request): string {
  const referer = request.headers.get('referer');
  if (!referer) return routes.admin;
  try {
    const target = new URL(referer);
    const self = new URL(request.url);
    if (target.origin !== self.origin) return routes.admin;
    if (target.pathname !== '/admin' && !target.pathname.startsWith('/admin/')) return routes.admin;
    if (target.pathname === routes.adminTaxReminderDismiss) return routes.admin;
    return `${target.pathname}${target.search}`;
  } catch {
    return routes.admin;
  }
}

/** Đánh dấu đã khai kỳ đang nhắc — banner ẩn đến kỳ sau. */
export const POST: APIRoute = async ({ request, locals, redirect }) => {
  const session = locals.adminSession;
  if (!session) return redirect(routes.adminLogin);
  if (session.role !== 'admin') return new Response('Không có quyền.', { status: 403 });

  const form = await request.formData();
  const blocked = mutationError(request, session, form);
  if (blocked) return new Response(blocked, { status: 403 });

  const back = safeAdminReturn(request);
  const active = activeTaxFilingPeriod();
  const submitted = typeof form.get('period') === 'string' ? String(form.get('period')).trim() : '';
  // Chỉ chấp nhận đúng kỳ đang mở — tránh ghi nhầm kỳ tương lai/cũ.
  if (submitted !== active.id) return redirect(back, 303);

  try {
    await markTaxPeriodFiled(createDb(getDbBinding()), active.id);
  } catch (error) {
    console.error(
      JSON.stringify({
        event: 'tax_reminder_dismiss_failed',
        name: error instanceof Error ? error.name : 'unknown',
      }),
    );
    return new Response('Không lưu được. Thử lại.', { status: 500 });
  }

  return redirect(back, 303);
};
