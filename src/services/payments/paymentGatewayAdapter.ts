import type { DbGatewayProvider } from '../../types/database';
import {
  buildPendingCheckoutDescriptor,
  deriveBookingStateFromPayment,
  resolvePaymentGatewayMode,
  type PaymentGatewayResolution,
  type PendingCheckoutDescriptor,
} from './paymentLifecycle';
import { gateOperationsService, type ConfirmPayAtFacilityResult } from '../operations/gateOperationsService';
import type { ServiceResult } from '../supabase/serviceUtils';

export type CheckoutPaymentChannel = 'upi' | 'card' | 'netbanking' | 'cash';

export interface GatewayCheckoutSession {
  mode: 'pay_at_facility_confirmed' | 'online_gateway_ready' | 'online_provider_pending';
  channel: CheckoutPaymentChannel;
  checkoutDescriptor: PendingCheckoutDescriptor;
  payAtFacilityConfirmation?: ConfirmPayAtFacilityResult;
  gatewayResolution: PaymentGatewayResolution;
  userGuidance: string;
}

export interface PaymentGatewayPort {
  resolveReadiness(configuredProvider?: string | null): PaymentGatewayResolution;
  initiateBookingPayment(params: {
    bookingId: string;
    bookingReference: string;
    amount: number;
    currency?: string;
    channel: CheckoutPaymentChannel;
    configuredProvider?: string | null;
  }): Promise<ServiceResult<GatewayCheckoutSession>>;
}

export function resolveConfiguredCheckoutProvider(): DbGatewayProvider {
  const envProvider = (
    (import.meta as unknown as { env?: Record<string, string | undefined> }).env
      ?.VITE_SPOTZA_PAYMENT_PROVIDER ?? ''
  )
    .trim()
    .toLowerCase();

  if (envProvider === 'razorpay' || envProvider === 'stripe' || envProvider === 'custom_partner') {
    return envProvider;
  }
  return 'provider_pending';
}

export class SpotzaPaymentGatewayAdapter implements PaymentGatewayPort {
  resolveReadiness(configuredProvider?: string | null): PaymentGatewayResolution {
    return resolvePaymentGatewayMode(configuredProvider ?? resolveConfiguredCheckoutProvider());
  }

  async initiateBookingPayment(params: {
    bookingId: string;
    bookingReference: string;
    amount: number;
    currency?: string;
    channel: CheckoutPaymentChannel;
    configuredProvider?: string | null;
  }): Promise<ServiceResult<GatewayCheckoutSession>> {
    const provider = params.configuredProvider ?? resolveConfiguredCheckoutProvider();
    const descriptor = buildPendingCheckoutDescriptor({
      bookingId: params.bookingId,
      bookingReference: params.bookingReference,
      amount: params.amount,
      currency: params.currency ?? 'INR',
      configuredProvider: provider,
    });

    if (params.channel === 'cash') {
      const cashResult = await gateOperationsService.confirmPayAtFacility(params.bookingId);
      if (!cashResult.ok) {
        return {
          ok: false,
          source: cashResult.source,
          error: cashResult.error,
        };
      }
      return {
        ok: true,
        source: 'supabase',
        data: {
          mode: 'pay_at_facility_confirmed',
          channel: 'cash',
          checkoutDescriptor: {
            ...descriptor,
            bookingStatus: 'confirmed',
            paymentStatus: 'cash_pending',
            paymentSubStatus: 'cash_pending',
          },
          payAtFacilityConfirmation: cashResult.data,
          gatewayResolution: descriptor.gatewayResolution,
          userGuidance:
            'Pay-at-Facility reservation confirmed. Present your 4-digit Entry OTP at the facility gate and settle cash at exit.',
        },
      };
    }

    const gatewayResolution = descriptor.gatewayResolution;
    const derived = deriveBookingStateFromPayment('pending');

    return {
      ok: true,
      source: 'supabase',
      data: {
        mode: gatewayResolution.canInitiateLiveCharge
          ? 'online_gateway_ready'
          : 'online_provider_pending',
        channel: params.channel,
        checkoutDescriptor: {
          ...descriptor,
          bookingStatus: derived.bookingStatus,
          paymentStatus: 'pending',
          paymentSubStatus: derived.paymentSubStatus,
        },
        gatewayResolution,
        userGuidance: gatewayResolution.canInitiateLiveCharge
          ? `Online ${params.channel.toUpperCase()} checkout order ${descriptor.orderId} created. Awaiting verified webhook confirmation before issuing gate OTPs.`
          : 'Reservation hold created in awaiting_payment state. Online payment provider keys are not configured in this environment yet — you may switch to Pay at Facility from My Bookings.',
      },
    };
  }
}

export const paymentGatewayAdapter: PaymentGatewayPort =
  new SpotzaPaymentGatewayAdapter();
