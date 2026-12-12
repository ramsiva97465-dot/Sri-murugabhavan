import fs from 'node:fs';
import path from 'node:path';
import { AttendanceStatus, FunctionOrderStatus } from '@prisma/client';
import { env } from '../../config/env';
import { logger } from '../../config/logger';
import { UnprocessableEntityError } from '../../common/errors/app-error';
import { parseUtcDate } from '../../common/utils/date';
import { prisma } from '../../database/prisma';

function getConfiguredDateAndTime(): { dateIso: string; hhmm: string } {
  const now = new Date();
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: env.WHATSAPP_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now);

  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  const dateIso = `${get('year')}-${get('month')}-${get('day')}`;
  const hhmm = `${get('hour')}:${get('minute')}`;
  return { dateIso, hhmm };
}

function fmtInr(val: unknown): string {
  const num = Number(val ?? 0);
  if (Number.isNaN(num)) return '₹0.00';
  return `₹${num.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export interface WhatsAppRuntimeConfig {
  accessToken: string;
  phoneNumberId: string;
  recipientPhone: string;
  templateName: string;
  dailyTime: string;
}

const CONFIG_FILE_PATH = path.resolve(process.cwd(), 'whatsapp-config.json');

function loadSavedConfig(): Partial<WhatsAppRuntimeConfig> {
  try {
    if (!fs.existsSync(CONFIG_FILE_PATH)) return {};
    const raw = fs.readFileSync(CONFIG_FILE_PATH, 'utf8');
    return JSON.parse(raw) as Partial<WhatsAppRuntimeConfig>;
  } catch {
    return {};
  }
}

function normalizePhone(raw: string): string {
  const digits = raw.replace(/[^\d]/g, '');
  if (/^[6-9]\d{9}$/.test(digits)) {
    return `91${digits}`;
  }
  return digits;
}

export class WhatsAppService {
  getConfig(): WhatsAppRuntimeConfig {
    const saved = loadSavedConfig();
    const rawTime = (saved.dailyTime ?? env.WHATSAPP_DAILY_TIME ?? '22:05').trim();
    const dailyTime = /^\d{2}:\d{2}$/.test(rawTime) ? rawTime : env.WHATSAPP_DAILY_TIME;
    return {
      accessToken: (saved.accessToken ?? env.WHATSAPP_CLOUD_TOKEN ?? '').trim(),
      phoneNumberId: (saved.phoneNumberId ?? env.WHATSAPP_PHONE_NUMBER_ID ?? '').trim(),
      recipientPhone: normalizePhone(saved.recipientPhone ?? env.WHATSAPP_RECIPIENT_PHONE ?? ''),
      templateName: (saved.templateName ?? '').trim(),
      dailyTime,
    };
  }

  saveConfig(input: Partial<WhatsAppRuntimeConfig>): WhatsAppRuntimeConfig {
    const current = this.getConfig();
    const candidateTime = input.dailyTime !== undefined ? input.dailyTime.trim() : current.dailyTime;
    const dailyTime = /^\d{2}:\d{2}$/.test(candidateTime) ? candidateTime : current.dailyTime;
    const next: WhatsAppRuntimeConfig = {
      accessToken:
        input.accessToken !== undefined ? input.accessToken.trim() : current.accessToken,
      phoneNumberId:
        input.phoneNumberId !== undefined ? input.phoneNumberId.trim() : current.phoneNumberId,
      recipientPhone:
        input.recipientPhone !== undefined
          ? normalizePhone(input.recipientPhone)
          : current.recipientPhone,
      templateName:
        input.templateName !== undefined ? input.templateName.trim() : current.templateName,
      dailyTime,
    };
    fs.writeFileSync(CONFIG_FILE_PATH, JSON.stringify(next, null, 2), 'utf8');
    if (input.dailyTime && dailyTime !== current.dailyTime) {
      lastAutoSentDateIso = null;
    }
    return next;
  }

  isConfigured(): boolean {
    const cfg = this.getConfig();
    return Boolean(
      cfg.accessToken &&
        cfg.phoneNumberId &&
        cfg.recipientPhone &&
        !cfg.accessToken.startsWith('your_meta_') &&
        !cfg.phoneNumberId.startsWith('your_meta_'),
    );
  }

  getMaskedRecipient(): string | null {
    const raw = this.getConfig().recipientPhone;
    if (!raw) return null;
    if (raw.length <= 4) return raw;
    return `${'*'.repeat(raw.length - 4)}${raw.slice(-4)}`;
  }

  async verifyConnection(): Promise<{
    working: boolean;
    reason: string;
    displayPhoneNumber?: string;
    verifiedName?: string;
  }> {
    const cfg = this.getConfig();
    if (
      !cfg.accessToken ||
      !cfg.phoneNumberId ||
      !cfg.recipientPhone ||
      cfg.accessToken.startsWith('your_meta_') ||
      cfg.phoneNumberId.startsWith('your_meta_')
    ) {
      return {
        working: false,
        reason: 'Enter Access Token, Phone Number ID, and To Number',
      };
    }

    if (cfg.recipientPhone.length < 11) {
      return {
        working: false,
        reason: 'To Number must include country code (e.g. 919876543210)',
      };
    }

    try {
      const baseUrl = env.WHATSAPP_GRAPH_API_URL.replace(/\/+$/, '');
      const url = `${baseUrl}/${cfg.phoneNumberId}?fields=verified_name,display_phone_number`;
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${cfg.accessToken}` },
      });
      const json = (await res.json()) as {
        verified_name?: string;
        display_phone_number?: string;
        error?: { message?: string };
      };
      if (!res.ok) {
        return {
          working: false,
          reason: json.error?.message || `Meta API error (${res.status})`,
        };
      }

      const normTemplate = cfg.templateName.trim().toLowerCase();
      if (
        normTemplate === 'hello_world' &&
        json.display_phone_number &&
        !json.display_phone_number.startsWith('+1 555')
      ) {
        return {
          working: false,
          reason:
            '"hello_world" only works on Meta Public Test Numbers. Clear Template Name (for free-form text) or use your own approved template.',
        };
      }

      return {
        working: true,
        reason: `Verified (${json.display_phone_number || cfg.phoneNumberId})${normTemplate ? ` · Template: ${normTemplate}` : ''}`,
        displayPhoneNumber: json.display_phone_number,
        verifiedName: json.verified_name,
      };
    } catch (err) {
      return {
        working: false,
        reason: err instanceof Error ? err.message : 'Could not reach Meta Graph API',
      };
    }
  }

  async buildDailySummary(restaurantId: string, requestedDateIso?: string) {
    const { dateIso: todayInTz } = getConfiguredDateAndTime();
    const dateIso = requestedDateIso || todayInTz;
    const targetDate = parseUtcDate(dateIso, 'date');

    const next7Date = new Date(targetDate.getTime() + 7 * 86_400_000);

    const [restaurant, expenses, activeStaffCount, attendance, upcomingFunctions] =
      await Promise.all([
        prisma.restaurant.findUnique({
          where: { id: restaurantId },
          select: { name: true, tamilName: true },
        }),
        prisma.expense.findMany({
          where: { restaurantId, expenseDate: targetDate, scope: 'DAILY' },
          include: { category: { select: { name: true } } },
        }),
        prisma.staff.count({ where: { restaurantId, isActive: true } }),
        prisma.attendance.findMany({
          where: {
            staff: { restaurantId, isActive: true },
            attendanceDate: targetDate,
          },
          select: { status: true },
        }),
        prisma.functionOrder.findMany({
          where: {
            restaurantId,
            status: { not: FunctionOrderStatus.CANCELLED },
            eventDate: { gte: targetDate, lte: next7Date },
          },
          orderBy: { eventDate: 'asc' },
          take: 5,
        }),
      ]);

    const lines: string[] = [];
    const headerTitle = restaurant?.tamilName
      ? `*${restaurant.tamilName} | ${restaurant.name}*`
      : `*${restaurant?.name ?? 'Sri Murugabhavan'}*`;
    lines.push(headerTitle);
    lines.push(`📅 *Daily Summary — ${dateIso}*`);
    lines.push('');

    // 1. Expenses
    const expTotal = expenses.reduce((sum, e) => sum + Number(e.amount), 0);
    const catTotals = new Map<string, number>();
    for (const e of expenses) {
      catTotals.set(e.category.name, (catTotals.get(e.category.name) ?? 0) + Number(e.amount));
    }
    lines.push(`💸 *Expenses:* ${fmtInr(expTotal)} (${expenses.length} entries)`);
    for (const [cat, amt] of catTotals.entries()) {
      lines.push(`  - ${cat}: ${fmtInr(amt)}`);
    }
    lines.push('');

    // 3. Staff Attendance
    const present = attendance.filter((a) => a.status === AttendanceStatus.PRESENT).length;
    const halfDay = attendance.filter((a) => a.status === AttendanceStatus.HALF_DAY).length;
    const absent = attendance.filter((a) => a.status === AttendanceStatus.ABSENT).length;
    const pending = Math.max(0, activeStaffCount - attendance.length);
    lines.push(`👥 *Staff Attendance (${activeStaffCount} Active)*`);
    lines.push(
      `  - Present: ${present} | Half Day: ${halfDay} | Absent: ${absent}${pending > 0 ? ` | Pending: ${pending}` : ''}`,
    );
    lines.push('');

    // 3. Upcoming Functions
    if (upcomingFunctions.length > 0) {
      lines.push('');
      lines.push('🎉 *Upcoming Function Orders*');
      for (const f of upcomingFunctions) {
        const d = f.eventDate.toISOString().slice(0, 10);
        lines.push(
          `  - ${d}: ${f.customerName} (${f.guestCount} Members · ${f.eventType}) — Due: ${fmtInr(f.outstandingBalance)}`,
        );
      }
    }

    return {
      dateIso,
      text: lines.join('\n'),
      configured: this.isConfigured(),
      dailyTime: this.getConfig().dailyTime,
      recipientMasked: this.getMaskedRecipient(),
    };
  }

  async sendWhatsAppText(
    text: string,
    toPhone?: string,
    templateOverride?: string,
  ): Promise<{ messageId?: string; to: string; mode: 'template' | 'text' }> {
    const cfg = this.getConfig();
    const token = cfg.accessToken;
    const phoneNumberId = cfg.phoneNumberId;
    const recipient = normalizePhone(toPhone || cfg.recipientPhone || '');
    const templateName = (templateOverride ?? cfg.templateName).trim().toLowerCase();

    if (
      !token ||
      !phoneNumberId ||
      !recipient ||
      token.startsWith('your_meta_') ||
      phoneNumberId.startsWith('your_meta_')
    ) {
      throw new UnprocessableEntityError(
        'WhatsApp credentials (Access Token, Phone Number ID, To Number) are not configured',
        'WHATSAPP_NOT_CONFIGURED',
      );
    }

    const baseUrl = env.WHATSAPP_GRAPH_API_URL.replace(/\/+$/, '');
    const url = `${baseUrl}/${phoneNumberId}/messages`;

    const postMeta = async (payload: Record<string, unknown>) => {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as {
        messages?: Array<{ id?: string }>;
        error?: { message?: string; code?: number; error_data?: { details?: string } };
      };
      return { res, json };
    };

    if (!templateName) {
      const { res, json } = await postMeta({
        messaging_product: 'whatsapp',
        to: recipient,
        type: 'text',
        text: { body: text },
      });
      if (!res.ok) {
        throw new UnprocessableEntityError(
          json.error?.message || `Meta WhatsApp API error (${res.status})`,
          'WHATSAPP_SEND_FAILED',
        );
      }
      return {
        messageId: json.messages?.[0]?.id,
        to: recipient,
        mode: 'text',
      };
    }

    const cleanParam = (s: string) =>
      s
        .replace(/[\r\n\t]+/g, ' | ')
        .replace(/\s{2,}/g, ' ')
        .trim()
        .slice(0, 900) || 'N/A';

    const buildBodyParams = (count: number) => {
      const nonEmptyLines = text
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      const summarySingle = cleanParam(text);
      const params: Array<{ type: 'text'; text: string }> = [];
      for (let i = 0; i < count; i += 1) {
        const val =
          count === 1
            ? summarySingle
            : cleanParam(nonEmptyLines[i] ?? (i === count - 1 ? summarySingle : 'Sri Murugabhavan'));
        params.push({ type: 'text', text: val });
      }
      return params;
    };

    const languageCandidates = ['en_US', 'en', 'ta', 'en_GB', 'hi', 'te', 'ml', 'kn'];
    let lastError = 'Meta WhatsApp API error';
    for (const lang of languageCandidates) {
      const { res, json } = await postMeta({
        messaging_product: 'whatsapp',
        to: recipient,
        type: 'template',
        template: {
          name: templateName,
          language: { code: lang },
        },
      });
      if (res.ok) {
        return {
          messageId: json.messages?.[0]?.id,
          to: recipient,
          mode: 'template',
        };
      }

      const details = json.error?.error_data?.details ?? '';
      lastError = json.error?.message || `Meta WhatsApp API error (${res.status})`;

      if (json.error?.code === 132000 || lastError.toLowerCase().includes('number of parameters')) {
        const matchExpected = details.match(/expected\s+(\d+)/i);
        const paramCounts = matchExpected
          ? [Number(matchExpected[1])]
          : [1, 2, 3, 4, 5];
        for (const count of paramCounts) {
          if (!count || count < 1) continue;
          const retry = await postMeta({
            messaging_product: 'whatsapp',
            to: recipient,
            type: 'template',
            template: {
              name: templateName,
              language: { code: lang },
              components: [
                {
                  type: 'body',
                  parameters: buildBodyParams(count),
                },
              ],
            },
          });
          if (retry.res.ok) {
            return {
              messageId: retry.json.messages?.[0]?.id,
              to: recipient,
              mode: 'template',
            };
          }
          lastError = retry.json.error?.message || lastError;
        }
        break;
      }

      const isTranslationMismatch =
        json.error?.code === 132001 ||
        lastError.toLowerCase().includes('translation');
      if (!isTranslationMismatch) {
        break;
      }
    }

    throw new UnprocessableEntityError(lastError, 'WHATSAPP_SEND_FAILED');
  }
}

export const whatsappService = new WhatsAppService();

let lastAutoSentDateIso: string | null = null;

export function startDailyWhatsAppScheduler(): void {
  const checkAndSend = async () => {
    if (!whatsappService.isConfigured()) {
      return;
    }

    const { dateIso, hhmm } = getConfiguredDateAndTime();
    const scheduledTime = whatsappService.getConfig().dailyTime;
    if (hhmm < scheduledTime || lastAutoSentDateIso === dateIso) {
      return;
    }

    lastAutoSentDateIso = dateIso;

    try {
      const restaurants = await prisma.restaurant.findMany({ select: { id: true, name: true } });
      for (const r of restaurants) {
        const summary = await whatsappService.buildDailySummary(r.id, dateIso);
        const result = await whatsappService.sendWhatsAppText(summary.text);
        logger.info(
          { restaurantId: r.id, dateIso, messageId: result.messageId },
          'Daily WhatsApp summary sent automatically',
        );
      }
    } catch (err) {
      logger.error({ err, dateIso }, 'Failed to send scheduled daily WhatsApp summary');
    }
  };

  setInterval(() => {
    void checkAndSend();
  }, 60_000).unref();

  logger.info(
    { dailyTimeIst: env.WHATSAPP_DAILY_TIME, configured: whatsappService.isConfigured() },
    'WhatsApp daily summary scheduler initialized',
  );
}
