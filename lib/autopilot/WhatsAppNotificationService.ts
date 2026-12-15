import { readFirestoreDoc, writeFirestoreDoc } from '../firebaseStore';
import type {
  AutopilotOperationMode,
  ConfluenceGrade,
  CurrencyPair,
  UnifiedMtfValidationResult,
  WhatsAppAlertLogRecord,
} from '../types';

const FIRESTORE_COLLECTION = 'qri_mt5_autopilot';
const FIRESTORE_ALERTS_DOC = 'whatsapp_alerts';

export function normalizeWhatsAppNumber(raw: string): {
  digitsWaMe: string;
  e164: string;
  display: string;
} {
  const cleaned = String(raw || '').trim().replace(/[^\d+]/g, '');
  if (!cleaned) {
    return { digitsWaMe: '', e164: '', display: '' };
  }
  if (cleaned.startsWith('+')) {
    const digits = cleaned.slice(1).replace(/\D/g, '');
    if (!digits) return { digitsWaMe: '', e164: '', display: '' };
    return { digitsWaMe: digits, e164: `+${digits}`, display: `+${digits}` };
  }
  const digitsOnly = cleaned.replace(/\D/g, '');
  if (!digitsOnly) {
    return { digitsWaMe: '', e164: '', display: '' };
  }
  return {
    digitsWaMe: digitsOnly,
    e164: `+${digitsOnly}`,
    display: `+${digitsOnly}`,
  };
}

export class WhatsAppNotificationService {
  private static instance: WhatsAppNotificationService;
  private logs: WhatsAppAlertLogRecord[] = [];
  private reportAlertPreviews: Array<{
    reportId: string;
    symbol: string;
    direction: 'BUY' | 'SELL' | 'HOLD';
    grade: string;
    status: string;
    structuralStopLots: number;
    entryPrice: number;
    stopLoss: number;
    takeProfit: number;
    timestamp: number;
  }> = [];
  private sentSignalKeys = new Set<string>();
  private hydrated = false;

  private constructor() {}

  public static getInstance(): WhatsAppNotificationService {
    if (!WhatsAppNotificationService.instance) {
      WhatsAppNotificationService.instance = new WhatsAppNotificationService();
    }
    return WhatsAppNotificationService.instance;
  }

  public async hydrate(): Promise<WhatsAppAlertLogRecord[]> {
    if (this.hydrated) return this.logs;
    this.hydrated = true;
    try {
      const saved = await readFirestoreDoc<{ items: WhatsAppAlertLogRecord[] }>(
        FIRESTORE_COLLECTION,
        FIRESTORE_ALERTS_DOC
      );
      if (saved && Array.isArray(saved.items)) {
        this.logs = saved.items.slice(0, 60);
        this.logs.forEach((l) => this.sentSignalKeys.add(l.signalKey));
      }
    } catch {
      // ignore offline cache miss
    }
    return this.logs;
  }

  public getLogs(limit = 30): WhatsAppAlertLogRecord[] {
    return this.logs.slice(0, limit);
  }

  public registerImmutableReportPreview(preview: {
    reportId: string;
    symbol: string;
    direction: 'BUY' | 'SELL' | 'HOLD';
    grade: string;
    status: string;
    structuralStopLots: number;
    entryPrice: number;
    stopLoss: number;
    takeProfit: number;
    timestamp: number;
  }): { armed: boolean; queueCount: number } {
    this.reportAlertPreviews = [
      preview,
      ...this.reportAlertPreviews.filter((p) => p.reportId !== preview.reportId),
    ].slice(0, 40);
    return {
      armed: preview.status === 'ACCEPTED' && preview.direction !== 'HOLD',
      queueCount: this.reportAlertPreviews.length,
    };
  }

  public getImmutableReportPreviews(limit = 20) {
    return this.reportAlertPreviews.slice(0, limit);
  }

  public hasAlreadyDispatched(signalKey: string): boolean {
    return this.sentSignalKeys.has(signalKey);
  }

  public buildAlertMessage(params: {
    symbol: CurrencyPair;
    direction: 'BUY' | 'SELL';
    grade: ConfluenceGrade;
    operationMode: AutopilotOperationMode;
    entryPrice: number;
    stopLoss: number;
    takeProfit: number;
    riskReward: number;
    lots?: number;
    mtfValidation?: UnifiedMtfValidationResult;
    mt5StatusText?: string;
    isTest?: boolean;
  }): string {
    const modeLabel =
      params.operationMode === 'NOTIFICATION_AND_EXECUTION'
        ? 'EXECUTED + MT5 MIRRORED (0-Drift Lock)'
        : 'NOTIFICATION ONLY (Single-Point Trigger Alert)';
    const mtfSummary = params.mtfValidation
      ? `MTF Gate: ${params.mtfValidation.alignedCount}/${params.mtfValidation.totalTimeframes} (${params.mtfValidation.perTimeframe
          .map((f) => `${f.timeframe}:${f.bias[0]}`)
          .join(' ')})`
      : 'MTF Gate: VERIFIED';

    return [
      params.isTest ? '[QRI TRADER TEST ALERT]' : '[QRI TRADER 24/7 AUTOPILOT ALERT]',
      `${params.symbol} | ${params.direction} | GRADE ${params.grade}`,
      `Mode: ${modeLabel}`,
      mtfSummary,
      `Locked Entry: ${params.entryPrice} | SL: ${params.stopLoss} | TP: ${params.takeProfit}`,
      `R:R ${params.riskReward}:1${params.lots ? ` | Size: ${params.lots} lots` : ''}`,
      params.mt5StatusText ? `MT5 Bridge: ${params.mt5StatusText}` : null,
      `UTC: ${new Date().toISOString()}`,
    ]
      .filter(Boolean)
      .join('\n');
  }

  public async sendAlert(params: {
    signalKey: string;
    recipientPhone?: string;
    webhookUrl?: string;
    provider?: 'AUTO' | 'META_CLOUD_API' | 'TWILIO_WHATSAPP' | 'CUSTOM_WEBHOOK';
    symbol: CurrencyPair;
    direction: 'BUY' | 'SELL';
    grade: ConfluenceGrade;
    operationMode: AutopilotOperationMode;
    entryPrice: number;
    stopLoss: number;
    takeProfit: number;
    riskReward: number;
    lots?: number;
    mtfValidation?: UnifiedMtfValidationResult;
    mt5StatusText?: string;
    isTest?: boolean;
    forceResend?: boolean;
  }): Promise<WhatsAppAlertLogRecord> {
    if (!params.forceResend && this.sentSignalKeys.has(params.signalKey)) {
      const existing = this.logs.find((l) => l.signalKey === params.signalKey);
      if (existing) return existing;
    }

    const norm = normalizeWhatsAppNumber(params.recipientPhone || '');
    if (!norm.digitsWaMe) {
      throw new Error('Recipient WhatsApp phone number is required. Configure it in Module 25 settings.');
    }
    const messageText = this.buildAlertMessage(params);
    const waMeDeepLink = `https://wa.me/${norm.digitsWaMe}?text=${encodeURIComponent(messageText)}`;

    let deliveryStatus: WhatsAppAlertLogRecord['deliveryStatus'] = 'QUEUED_NO_PROVIDER_CONFIGURED';
    let providerUsed = 'WA_ME_DEEPLINK_FALLBACK';
    let errorMsg: string | undefined;

    const preferred = params.provider || 'AUTO';
    const metaToken = process.env.WHATSAPP_CLOUD_TOKEN;
    const metaPhoneId = process.env.WHATSAPP_PHONE_NUMBER_ID;
    const twilioSid = process.env.TWILIO_ACCOUNT_SID;
    const twilioToken = process.env.TWILIO_AUTH_TOKEN;
    const twilioFrom = process.env.TWILIO_WHATSAPP_FROM;
    const customWebhook = params.webhookUrl?.trim() || process.env.WHATSAPP_WEBHOOK_URL?.trim();

    if ((preferred === 'AUTO' || preferred === 'META_CLOUD_API') && metaToken && metaPhoneId) {
      providerUsed = 'META_WHATSAPP_CLOUD_API';
      try {
        const res = await fetch(`https://graph.facebook.com/v20.0/${encodeURIComponent(metaPhoneId)}/messages`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${metaToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            to: norm.digitsWaMe,
            type: 'text',
            text: { body: messageText },
          }),
        });
        deliveryStatus = res.ok ? 'SENT_LIVE' : 'FAILED';
        if (!res.ok) errorMsg = `Meta Graph HTTP ${res.status}`;
      } catch (e: any) {
        deliveryStatus = 'FAILED';
        errorMsg = e?.message || 'Meta WhatsApp network failure';
      }
    } else if ((preferred === 'AUTO' || preferred === 'TWILIO_WHATSAPP') && twilioSid && twilioToken && twilioFrom) {
      providerUsed = 'TWILIO_WHATSAPP_API';
      try {
        const body = new URLSearchParams({
          To: `whatsapp:${norm.e164}`,
          From: twilioFrom.startsWith('whatsapp:') ? twilioFrom : `whatsapp:${twilioFrom}`,
          Body: messageText,
        });
        const auth = Buffer.from(`${twilioSid}:${twilioToken}`).toString('base64');
        const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${twilioSid}/Messages.json`, {
          method: 'POST',
          headers: {
            Authorization: `Basic ${auth}`,
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: body.toString(),
        });
        deliveryStatus = res.ok ? 'SENT_LIVE' : 'FAILED';
        if (!res.ok) errorMsg = `Twilio HTTP ${res.status}`;
      } catch (e: any) {
        deliveryStatus = 'FAILED';
        errorMsg = e?.message || 'Twilio WhatsApp network failure';
      }
    } else if ((preferred === 'AUTO' || preferred === 'CUSTOM_WEBHOOK') && customWebhook) {
      providerUsed = 'CUSTOM_WHATSAPP_WEBHOOK';
      try {
        const res = await fetch(customWebhook, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            phone: norm.e164,
            digits: norm.digitsWaMe,
            message: messageText,
            symbol: params.symbol,
            direction: params.direction,
            grade: params.grade,
            operationMode: params.operationMode,
            entryPrice: params.entryPrice,
            stopLoss: params.stopLoss,
            takeProfit: params.takeProfit,
            riskReward: params.riskReward,
          }),
        });
        deliveryStatus = res.ok ? 'SENT_LIVE' : 'FAILED';
        if (!res.ok) errorMsg = `Webhook HTTP ${res.status}`;
      } catch (e: any) {
        deliveryStatus = 'FAILED';
        errorMsg = e?.message || 'Webhook delivery failed';
      }
    }

    const record: WhatsAppAlertLogRecord = {
      id: `wa-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      signalKey: params.signalKey,
      recipientPhone: norm.e164,
      symbol: params.symbol,
      direction: params.direction,
      grade: params.grade,
      operationMode: params.operationMode,
      deliveryStatus,
      providerUsed,
      messagePreview: messageText,
      waMeDeepLink,
      timestamp: Date.now(),
      error: errorMsg,
    };

    if (!params.isTest) {
      this.sentSignalKeys.add(params.signalKey);
    }
    this.logs = [record, ...this.logs].slice(0, 60);
    await writeFirestoreDoc(FIRESTORE_COLLECTION, FIRESTORE_ALERTS_DOC, {
      items: this.logs,
    });
    return record;
  }
}

export const whatsappNotificationService = WhatsAppNotificationService.getInstance();
