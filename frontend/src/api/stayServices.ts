import { apiRequest } from './client'
import type { PartnerCode } from './partnerOffers'
import type { PartnerType, StayService } from './portalReservation'

export type PartnerSlot = {
  serviceId: string
  startsAt: string
}

export type PartnerSlotsResponse = {
  items: PartnerSlot[]
}

export function partnerCodeFromType(partnerType: PartnerType): PartnerCode {
  return partnerType === 'MASSAGE_A' ? 'A' : 'B'
}

export function getPartnerSlots(
  partner: PartnerCode,
  date: string,
  serviceId?: string,
  signal?: AbortSignal,
): Promise<PartnerSlotsResponse> {
  const params = new URLSearchParams({ date })
  if (serviceId) {
    params.set('serviceId', serviceId)
  }

  return apiRequest<PartnerSlotsResponse>(
    `/partners/${encodeURIComponent(partner)}/slots?${params.toString()}`,
    {
      method: 'GET',
      credentials: 'include',
      cache: 'no-store',
      signal,
    },
  )
}

export function bookStayService(
  reservationId: string,
  serviceId: string,
  scheduledAt: string,
): Promise<StayService> {
  return apiRequest<StayService>(
    `/reservations/${encodeURIComponent(reservationId)}/services/${encodeURIComponent(serviceId)}/book`,
    {
      method: 'POST',
      credentials: 'include',
      cache: 'no-store',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ scheduledAt }),
    },
  )
}
