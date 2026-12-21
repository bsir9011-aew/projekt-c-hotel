import { apiRequest } from './client'
import type { PartnerCode, PartnerService } from './partnerOffers'
import type { PartnerType, StayService } from './portalReservation'

export type PartnerSlot = {
  serviceId: string
  startsAt: string
}

export type PartnerSlotsResponse = {
  items: PartnerSlot[]
}

export type PartnerServicesResponse = {
  items: PartnerService[]
}

export function partnerCodeFromType(partnerType: PartnerType): PartnerCode {
  return partnerType === 'MASSAGE_A' ? 'A' : 'B'
}

export function partnerTypeFromCode(partner: PartnerCode): PartnerType {
  return partner === 'A' ? 'MASSAGE_A' : 'TRAINING_B'
}

export function getPartnerServices(
  partner: PartnerCode,
  signal?: AbortSignal,
): Promise<PartnerServicesResponse> {
  return apiRequest<PartnerServicesResponse>(
    `/partners/${encodeURIComponent(partner)}/services`,
    {
      method: 'GET',
      credentials: 'include',
      cache: 'no-store',
      signal,
    },
  )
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

export function addStayService(
  reservationId: string,
  partnerType: PartnerType,
  partnerServiceId: string,
): Promise<StayService> {
  return apiRequest<StayService>(
    `/reservations/${encodeURIComponent(reservationId)}/services`,
    {
      method: 'POST',
      credentials: 'include',
      cache: 'no-store',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ partnerType, partnerServiceId }),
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

export function cancelStayService(
  reservationId: string,
  serviceId: string,
): Promise<StayService> {
  return apiRequest<StayService>(
    `/reservations/${encodeURIComponent(reservationId)}/services/${encodeURIComponent(serviceId)}/cancel`,
    {
      method: 'POST',
      credentials: 'include',
      cache: 'no-store',
    },
  )
}

export function rescheduleStayService(
  reservationId: string,
  serviceId: string,
  scheduledAt: string,
): Promise<StayService> {
  return apiRequest<StayService>(
    `/reservations/${encodeURIComponent(reservationId)}/services/${encodeURIComponent(serviceId)}/reschedule`,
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
