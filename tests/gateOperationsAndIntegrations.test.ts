import { describe, expect, it } from 'bun:test';
import {
  analyticsService,
  buildOccupancySummary,
  buildPrintableReceipt,
  calculateOvertimeBilling,
  infrastructureService,
  paymentGatewayAdapter,
  validate4DigitOtpFormat,
} from '../src/services';

describe('SPOTZA Gate Operations, Overtime Billing & Integrations', () => {
  it('validates strict 4-digit gate OTP format', () => {
    expect(validate4DigitOtpFormat('0042')).toBe(true);
    expect(validate4DigitOtpFormat('9876')).toBe(true);
    expect(validate4DigitOtpFormat(' 1234 ')).toBe(true);
    expect(validate4DigitOtpFormat('123')).toBe(false);
    expect(validate4DigitOtpFormat('12345')).toBe(false);
    expect(validate4DigitOtpFormat('12a4')).toBe(false);
    expect(validate4DigitOtpFormat('')).toBe(false);
  });

  it('applies exact 10-minute grace period and 1.10x hourly overtime billing', () => {
    const startEnd = '2027-01-15T12:00:00.000Z';

    // Exactly 10 minutes late -> still within grace period -> ₹0
    const atGraceBoundary = calculateOvertimeBilling({
      scheduledEndIso: startEnd,
      actualExitIso: '2027-01-15T12:10:45.000Z', // floor = 10 min
      hourlyBaseRate: 100,
    });
    expect(atGraceBoundary.totalOverstayMinutes).toBe(10);
    expect(atGraceBoundary.chargeableOvertimeMinutes).toBe(0);
    expect(atGraceBoundary.extraTimeCharge).toBe(0);

    // 11 minutes late -> 1 chargeable minute at 1.10x (100 * 1.10 / 60 = 1.83)
    const oneMinuteOver = calculateOvertimeBilling({
      scheduledEndIso: startEnd,
      actualExitIso: '2027-01-15T12:11:00.000Z',
      hourlyBaseRate: 100,
    });
    expect(oneMinuteOver.totalOverstayMinutes).toBe(11);
    expect(oneMinuteOver.chargeableOvertimeMinutes).toBe(1);
    expect(oneMinuteOver.extraTimeCharge).toBe(1.83);

    // 70 minutes late -> 60 chargeable minutes at 1.10x = 110.00
    const oneHourChargeable = calculateOvertimeBilling({
      scheduledEndIso: startEnd,
      actualExitIso: '2027-01-15T13:10:00.000Z',
      hourlyBaseRate: 100,
    });
    expect(oneHourChargeable.totalOverstayMinutes).toBe(70);
    expect(oneHourChargeable.chargeableOvertimeMinutes).toBe(60);
    expect(oneHourChargeable.extraTimeCharge).toBe(110);

    // Early departure or invalid timestamps -> ₹0
    const early = calculateOvertimeBilling({
      scheduledEndIso: startEnd,
      actualExitIso: '2027-01-15T11:45:00.000Z',
      hourlyBaseRate: 100,
    });
    expect(early.totalOverstayMinutes).toBe(0);
    expect(early.extraTimeCharge).toBe(0);

    const invalid = calculateOvertimeBilling({
      scheduledEndIso: 'not-a-date',
      actualExitIso: startEnd,
      hourlyBaseRate: 100,
    });
    expect(invalid.chargeableOvertimeMinutes).toBe(0);
    expect(invalid.extraTimeCharge).toBe(0);
  });

  it('computes live occupancy summary and printable receipt totals accurately', () => {
    const occupancy = buildOccupancySummary({
      totalCapacity: 20,
      bookings: [
        { bookingStatus: 'confirmed' },
        { bookingStatus: 'active' },
        { bookingStatus: 'active' },
        { bookingStatus: 'active' },
        { bookingStatus: 'completed' },
      ],
    });
    expect(occupancy.totalCapacity).toBe(20);
    expect(occupancy.confirmedUpcomingCount).toBe(1);
    expect(occupancy.activeInsideCount).toBe(3);
    expect(occupancy.completedCount).toBe(1);
    expect(occupancy.availableNow).toBe(17);
    expect(occupancy.occupancyPercent).toBe(15);

    const receipt = buildPrintableReceipt({
      bookingReference: 'SPT-2027-01',
      facilityTitle: 'Nehru Place Tower Plaza Parking',
      vehicleCategory: 'car',
      startDatetime: '2027-01-15T09:00:00.000Z',
      endDatetime: '2027-01-15T12:00:00.000Z',
      bookingStatus: 'completed',
      paymentStatus: 'captured',
      paymentMethod: 'upi',
      baseAmount: 180,
      evChargingAmount: 45,
      serviceFeeAmount: 14.4,
      taxAmount: 32.4,
      totalAmount: 271.8,
      extraTimeCharge: 22,
      currency: 'inr',
    });
    expect(receipt.receiptNumber).toBe('RCPT-SPT-2027-01');
    expect(receipt.currency).toBe('INR');
    expect(receipt.grandTotalAmount).toBe(293.8);
  });

  it('resolves unconfigured payment gateway safely to provider_pending', () => {
    const readiness = paymentGatewayAdapter.resolveReadiness(null);
    expect(readiness.provider).toBe('provider_pending');
    expect(readiness.canInitiateLiveCharge).toBe(false);

    const razorpayReady = paymentGatewayAdapter.resolveReadiness('razorpay');
    expect(razorpayReady.provider).toBe('razorpay');
    expect(razorpayReady.canInitiateLiveCharge).toBe(true);
  });

  it('reports honest unavailable/estimated analytics and unconnected_manual hardware when unconfigured', async () => {
    const analyticsResult = await analyticsService.getPlatformAnalytics();
    expect(analyticsResult.ok).toBe(true);
    if (analyticsResult.ok) {
      expect(analyticsResult.data.overallAccuracy).toBe('unavailable');
      expect(
        analyticsResult.data.kpis.some((k) => k.accuracy === 'unavailable' && k.value === null)
      ).toBe(true);
      expect(
        analyticsResult.data.corridors.some((c) => c.corridorName.includes('Nehru Place'))
      ).toBe(true);
    }

    const infraResult = await infrastructureService.getInfrastructureSnapshot();
    expect(infraResult.ok).toBe(true);
    if (infraResult.ok) {
      const anpr = infraResult.data.channels.find((c) => c.id === 'anpr_camera');
      const boom = infraResult.data.channels.find((c) => c.id === 'boom_barrier');
      const connect = infraResult.data.channels.find(
        (c) => c.id === 'spotza_connect_webhooks'
      );
      expect(anpr?.state).toBe('unconnected_manual');
      expect(boom?.state).toBe('unconnected_manual');
      expect(connect?.state).toBe('configured_ready');
      expect(infraResult.data.storageSummary.dataAccuracy).toBe('unavailable');
    }
  });
});
