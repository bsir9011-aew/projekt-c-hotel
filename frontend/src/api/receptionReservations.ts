import { apiRequest } from './client'
import type { GuestDetails, ReservationConfirmation } from './booking'
import type { StayService } from './portalReservation'

export type ReservationStatus = ReservationConfirmation['status']

export type ReservationSource =
  | 'PORTAL'
  | 'RECEPTION'
  | 'PARTNER_D'

export type VoucherStatus =
  | 'NONE'
  | 'PENDING_VERIFICATION'
  | 'VERIFIED'
  | 'INVALID'
  | 'SETTLED'
  | 'SETTLEMENT_RETRY'

export type ReservationListItem = {
  id: string
  number: string
  guestName: string
  roomNumber: string
  roomTypeCode: string
  checkIn: string
  checkOut: string
  status: ReservationStatus
  source: ReservationSource
  voucherStatus: VoucherStatus
}

export type ReservationFilters = {
  q?: string
  from?: string
  to?: string
  status?: ReservationStatus | ''
  source?: ReservationSource | ''
  page?: number
  pageSize?: number
}

export type ReservationsResponse = {
  items: ReservationListItem[]
  total: number
  page: number
  pageSize: number
}

export function getReceptionReservations(
  filters: ReservationFilters = {},
  signal?: AbortSignal,
): Promise<ReservationsResponse> {
  const params = new URLSearchParams()

  for (const [key, value] of Object.entries(filters)) {
    if (value !== '' && value !== undefined) {
      params.set(key, String(value))
    }
  }

  const query = params.toString()

  return apiRequest<ReservationsResponse>(
    `/reservations${query ? `?${query}` : ''}`,
    {
      method: 'GET',
      credentials: 'include',
      cache: 'no-store',
      signal,
    },
  )
}

export type ReceptionReservation = ReservationConfirmation & {
  id: string
  source: ReservationSource
  voucherStatus: VoucherStatus
  voucherCode: string | null
  notes: string | null
  guest: GuestDetails | null
  services: StayService[]
}

export function getReceptionReservation(
  id: string,
  signal?: AbortSignal,
): Promise<ReceptionReservation> {
  return apiRequest<ReceptionReservation>(
    `/reservations/${encodeURIComponent(id)}`,
    {
      method: 'GET',
      credentials: 'include',
      cache: 'no-store',
      signal,
    },
  )
}

export type CreateReceptionReservationRequest =
  import('./booking').CreateBookingRequest & {
    roomId?: string
  }

export function createReceptionReservation(
  request: CreateReceptionReservationRequest,
): Promise<ReceptionReservation> {
  return apiRequest<ReceptionReservation>(
    '/reservations',
    {
      method: 'POST',
      credentials: 'include',
      cache: 'no-store',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(request),
    },
  )
}

export type UpdateReceptionReservationRequest = {
  checkIn?: string
  checkOut?: string
  guestsCount?: number
  roomTypeCode?: string
  roomId?: string
  notes?: string
}

export function updateReceptionReservation(
  id: string,
  request: UpdateReceptionReservationRequest,
): Promise<ReceptionReservation> {
  return apiRequest<ReceptionReservation>(
    `/reservations/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      credentials: 'include',
      cache: 'no-store',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(request),
    },
  )
}

export function cancelReceptionReservation(
  id: string,
): Promise<ReceptionReservation> {
  return apiRequest<ReceptionReservation>(
    `/reservations/${encodeURIComponent(id)}/cancel`,
    {
      method: 'POST',
      credentials: 'include',
      cache: 'no-store',
    },
  )
}

export type CheckInReservationRequest = {
  conditional?: boolean
}

export function checkInReceptionReservation(
  id: string,
  request: CheckInReservationRequest = {},
): Promise<ReceptionReservation> {
  return apiRequest<ReceptionReservation>(
    `/reservations/${encodeURIComponent(id)}/check-in`,
    {
      method: 'POST',
      credentials: 'include',
      cache: 'no-store',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        conditional: Boolean(request.conditional),
      }),
    },
  )
}

export function checkOutReceptionReservation(
  id: string,
): Promise<ReceptionReservation> {
  return apiRequest<ReceptionReservation>(
    `/reservations/${encodeURIComponent(id)}/check-out`,
    {
      method: 'POST',
      credentials: 'include',
      cache: 'no-store',
    },
  )
}

