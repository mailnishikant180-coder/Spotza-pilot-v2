import type { EvChargerRow, PaymentWebhookEventRow } from '../../types/database';
import { okResult, resolveConfiguredClient, type ServiceResult } from '../supabase/serviceUtils';

export type HardwareConnectionState =
  | 'unconnected_manual'
  | 'configured_ready'
  | 'connected_live'
  | 'unavailable';

export interface HardwareChannelDescriptor {
  id: 'anpr_camera' | 'boom_barrier' | 'ev_ocpp' | 'spotza_connect_webhooks';
  title: string;
  description: string;
  state: HardwareConnectionState;
  stateLabel: string;
  detailNote: string;
}

export interface StorageInventorySummary {
  listingImagesCount: number;
  complaintEvidenceRefsCount: number;
  buckets: ReadonlyArray<{
    bucketId: string;
    visibility: 'public_read_owner_write' | 'private_signed_url_rls';
    purpose: string;
  }>;
  dataAccuracy: 'actual' | 'unavailable';
}

export interface InfrastructureSnapshot {
  channels: readonly HardwareChannelDescriptor[];
  evChargers: readonly EvChargerRow[];
  recentWebhooks: readonly PaymentWebhookEventRow[];
  storageSummary: StorageInventorySummary;
}

export interface InfrastructureIntegrationsPort {
  getInfrastructureSnapshot(
    listingIds?: readonly string[]
  ): Promise<ServiceResult<InfrastructureSnapshot>>;
}

function getDefaultHardwareChannels(evCount: number, ocppConnectedCount: number): HardwareChannelDescriptor[] {
  return [
    {
      id: 'anpr_camera',
      title: 'ANPR License Plate Camera Bridge',
      description:
        'Cross-checks approaching plates against confirmed bookings and flags mismatches on manual bypasses.',
      state: 'unconnected_manual',
      stateLabel: 'Unconnected (Manual Staff Plate Check Active)',
      detailNote:
        'Requires facility IP camera RTSP/edge relay token; fallback uses mandatory plate verification in Staff Manual Bypass.',
    },
    {
      id: 'boom_barrier',
      title: 'Smart Boom-Barrier Relay Controller',
      description:
        'Actuates entry/exit boom arms strictly after 4-digit OTP verification or audited Staff Manual Bypass.',
      state: 'unconnected_manual',
      stateLabel: 'Unconnected (Gate Attendant OTP Workflow Active)',
      detailNote:
        'Requires local RS-485/MQTT gate relay bridge; gate attendant verifies 4-digit Entry & Exit OTPs in software.',
    },
    {
      id: 'ev_ocpp',
      title: 'EV OCPP 1.6J / 2.0.1 Charger Bridge',
      description:
        'Synchronizes EV bay availability, power ratings, and kWh meter telemetry for paired parking bays.',
      state: ocppConnectedCount > 0 ? 'connected_live' : 'unconnected_manual',
      stateLabel:
        ocppConnectedCount > 0
          ? `${ocppConnectedCount}/${evCount} Chargers OCPP Connected`
          : evCount > 0
            ? `${evCount} Chargers Configured (Manual Bay Status)`
            : 'No EV Chargers Registered Yet',
      detailNote:
        'Live charger status persists in ev_chargers; OCPP WebSocket bridge remains unconnected until station CPO endpoint is paired.',
    },
    {
      id: 'spotza_connect_webhooks',
      title: 'SPOTZA Connect API & Signed Webhooks',
      description:
        'HMAC-SHA256 verified webhook stream and partner reservation reconciliation endpoints.',
      state: 'configured_ready',
      stateLabel: 'HMAC-SHA256 Endpoint Active',
      detailNote:
        'Express (/api/webhooks/payment/:provider) and Supabase Edge Function fail closed unless provider webhook secrets match.',
    },
  ];
}

export class SupabaseInfrastructureAdapter implements InfrastructureIntegrationsPort {
  async getInfrastructureSnapshot(
    listingIds?: readonly string[]
  ): Promise<ServiceResult<InfrastructureSnapshot>> {
    const storageBuckets = [
      {
        bucketId: 'parking-images',
        visibility: 'public_read_owner_write' as const,
        purpose: 'Verified facility entrance & bay photos displayed in marketplace discovery.',
      },
      {
        bucketId: 'complaint-evidence',
        visibility: 'private_signed_url_rls' as const,
        purpose: 'Private driver/operator dispute photos & gate bypass receipts protected by RLS.',
      },
    ];

    const resolved = resolveConfiguredClient<InfrastructureSnapshot>();
    if (!resolved.ready) {
      return okResult({
        channels: getDefaultHardwareChannels(0, 0),
        evChargers: [],
        recentWebhooks: [],
        storageSummary: {
          listingImagesCount: 0,
          complaintEvidenceRefsCount: 0,
          buckets: storageBuckets,
          dataAccuracy: 'unavailable',
        },
      });
    }

    let chargersQuery = resolved.client
      .from('ev_chargers')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(100);
    if (listingIds && listingIds.length > 0) {
      chargersQuery = chargersQuery.in('listing_id', [...listingIds]);
    }

    const [chargersRes, webhooksRes, imagesRes, complaintsRes] = await Promise.all([
      chargersQuery,
      resolved.client
        .from('payment_webhook_events')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(30),
      resolved.client
        .from('parking_images')
        .select('id', { count: 'exact', head: true }),
      resolved.client
        .from('facility_complaints')
        .select('id, evidence_paths'),
    ]);

    const evChargers = chargersRes.data ?? [];
    const ocppConnected = evChargers.filter(
      (c) => c.hardware_integration_status === 'ocpp_connected'
    ).length;

    const evidenceRefsCount = (complaintsRes.data ?? []).reduce(
      (sum, row) => sum + (Array.isArray(row.evidence_paths) ? row.evidence_paths.length : 0),
      0
    );

    return okResult({
      channels: getDefaultHardwareChannels(evChargers.length, ocppConnected),
      evChargers,
      recentWebhooks: webhooksRes.data ?? [],
      storageSummary: {
        listingImagesCount: imagesRes.count ?? 0,
        complaintEvidenceRefsCount: evidenceRefsCount,
        buckets: storageBuckets,
        dataAccuracy: imagesRes.error ? 'unavailable' : 'actual',
      },
    });
  }
}

export const infrastructureService: InfrastructureIntegrationsPort =
  new SupabaseInfrastructureAdapter();
