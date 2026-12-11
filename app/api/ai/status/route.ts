import { NextRequest, NextResponse } from 'next/server';
import { geminiBackendClient } from '@/lib/ai/GeminiBackendClient';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const liveProbe = searchParams.get('live') === '1' || searchParams.get('live') === 'true';

    let probeResult: {
      geminiPowered: boolean;
      model: string;
      interactionId?: string;
      latencyMs: number;
      status: string;
      error?: string;
    } | undefined;

    if (liveProbe) {
      const res = await geminiBackendClient.pingLiveHealth();
      probeResult = {
        geminiPowered: res.geminiPowered,
        model: res.model,
        interactionId: res.interactionId,
        latencyMs: res.latencyMs,
        status: res.data.status,
        error: res.error,
      };
    }

    const usageStatus = geminiBackendClient.getUsageStatus();
    return NextResponse.json({
      success: true,
      ...usageStatus,
      ...(probeResult ? { liveProbe: probeResult } : {}),
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to inspect Gemini backend status' },
      { status: 500 }
    );
  }
}
